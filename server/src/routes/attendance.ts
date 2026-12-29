import { Router } from 'express';
import { and, desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDb } from '../db/index.js';
import { attendanceLogs, courses, sessions, students } from '../db/schema.js';
import {
  computeAttendanceStatus,
  extractScanPayload,
  isUniqueConstraintError,
} from '../lib/attendance.js';
import { toCsv } from '../lib/csv.js';
import { getNonceTtlSeconds, verifySessionNonce, verifyStudentQrToken } from '../lib/tokens.js';

const scanSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
  code: z.string().trim().min(1).max(300),
  sessionNonce: z.string().trim().optional(),
});

const overrideSchema = z.object({
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']),
  auditNote: z.string().trim().min(3, 'Audit note must be at least 3 characters').max(300),
});

const manualMarkSchema = z.object({
  sessionId: z.coerce.number().int().positive(),
  studentId: z.coerce.number().int().positive(),
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']),
  auditNote: z.string().trim().min(3, 'Audit note must be at least 3 characters').max(300),
});

export function createAttendanceRouter(db: AppDb): Router {
  const router = Router();

  router.post('/scan', async (req, res) => {
    const parsed = scanSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid scan request', details: parsed.error.flatten() });
    }

    const { sessionId, code: rawCode, sessionNonce } = parsed.data;
    const [session] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (!session) {
      return res.status(404).json({ state: 'UNKNOWN_SESSION', error: 'Selected session not found.' });
    }

    const { code, embeddedNonce } = extractScanPayload(rawCode);
    const candidateNonce = embeddedNonce ?? sessionNonce;

    if (session.requireNonce) {
      if (!candidateNonce || !verifySessionNonce(session.id, candidateNonce, getNonceTtlSeconds())) {
        return res.status(403).json({
          state: 'INVALID_NONCE',
          error: 'Session anti-proxy QR nonce is missing or expired. Refresh the session QR and retry.',
        });
      }
    }

    const [student] = await db
      .select()
      .from(students)
      .where(or(eq(students.barcodeValue, code), eq(students.qrToken, code)));

    if (!student) {
      return res.status(404).json({
        state: 'UNKNOWN_CODE',
        error: `No student matched code "${code}".`,
        code,
      });
    }

    const method: 'BARCODE' | 'QR' = student.qrToken === code ? 'QR' : 'BARCODE';

    // Double-check HMAC integrity for signed QR tokens.
    if (method === 'QR' && code.startsWith('stu.') && !verifyStudentQrToken(code)) {
      return res.status(403).json({
        state: 'INVALID_SIGNATURE',
        error: 'QR token signature verification failed.',
      });
    }

    if (!student.active) {
      return res.status(403).json({
        state: 'INACTIVE_STUDENT',
        error: `${student.name} (${student.rollNo}) is currently inactive.`,
        student: { id: student.id, rollNo: student.rollNo, name: student.name, department: student.department },
      });
    }

    const [existing] = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.sessionId, session.id), eq(attendanceLogs.studentId, student.id)));

    if (existing) {
      return res.status(409).json({
        state: 'ALREADY_MARKED',
        error: `${student.name} was already marked ${existing.status}.`,
        student: { id: student.id, rollNo: student.rollNo, name: student.name, department: student.department },
        existing,
      });
    }

    const markedAt = new Date().toISOString();
    const status = computeAttendanceStatus(session.startsAt, session.graceMinutes);

    try {
      const [record] = await db
        .insert(attendanceLogs)
        .values({
          sessionId: session.id,
          studentId: student.id,
          markedAt,
          method,
          status,
        })
        .returning();

      return res.status(201).json({
        state: 'MARKED',
        student: {
          id: student.id,
          rollNo: student.rollNo,
          name: student.name,
          department: student.department,
          semester: student.semester,
        },
        record,
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        const [raceExisting] = await db
          .select()
          .from(attendanceLogs)
          .where(and(eq(attendanceLogs.sessionId, session.id), eq(attendanceLogs.studentId, student.id)));
        return res.status(409).json({
          state: 'ALREADY_MARKED',
          error: `${student.name} was already marked ${raceExisting?.status ?? ''}.`,
          student: { id: student.id, rollNo: student.rollNo, name: student.name, department: student.department },
          existing: raceExisting,
        });
      }
      throw err;
    }
  });

  router.post('/manual', async (req, res) => {
    const parsed = manualMarkSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid manual entry' });
    }
    const { sessionId, studentId, status, auditNote } = parsed.data;
    const [existing] = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.sessionId, sessionId), eq(attendanceLogs.studentId, studentId)));

    const markedAt = new Date().toISOString();
    if (existing) {
      const [updated] = await db
        .update(attendanceLogs)
        .set({ status, method: 'MANUAL', auditNote, markedAt })
        .where(eq(attendanceLogs.id, existing.id))
        .returning();
      return res.json(updated);
    }

    try {
      const [created] = await db
        .insert(attendanceLogs)
        .values({ sessionId, studentId, status, method: 'MANUAL', auditNote, markedAt })
        .returning();
      return res.status(201).json(created);
    } catch {
      return res.status(404).json({ error: 'Session or student not found.' });
    }
  });

  router.patch('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid attendance log id' });
    const parsed = overrideSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid override' });
    }

    const [updated] = await db
      .update(attendanceLogs)
      .set({
        status: parsed.data.status,
        method: 'MANUAL',
        auditNote: parsed.data.auditNote,
        markedAt: new Date().toISOString(),
      })
      .where(eq(attendanceLogs.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Attendance record not found' });
    return res.json(updated);
  });

  router.get('/summary', async (_req, res) => {
    const activeCount = (await db.select({ active: students.active }).from(students)).filter(
      (s) => s.active
    ).length;

    const allSessions = await db
      .select({
        id: sessions.id,
        courseId: sessions.courseId,
        courseCode: courses.code,
        courseName: courses.name,
        sessionDate: sessions.sessionDate,
      })
      .from(sessions)
      .innerJoin(courses, eq(sessions.courseId, courses.id));

    const logs = await db
      .select({ sessionId: attendanceLogs.sessionId, status: attendanceLogs.status })
      .from(attendanceLogs);

    const logsBySession = new Map<number, { attended: number; late: number }>();
    for (const l of logs) {
      const entry = logsBySession.get(l.sessionId) ?? { attended: 0, late: 0 };
      if (l.status === 'PRESENT' || l.status === 'LATE') entry.attended++;
      if (l.status === 'LATE') entry.late++;
      logsBySession.set(l.sessionId, entry);
    }

    const byDateMap = new Map<string, { date: string; sessions: number; attended: number; possible: number }>();
    const byCourseMap = new Map<
      number,
      { courseId: number; courseCode: string; courseName: string; sessions: number; attended: number; late: number; possible: number }
    >();

    for (const s of allSessions) {
      const stats = logsBySession.get(s.id) ?? { attended: 0, late: 0 };
      const d = byDateMap.get(s.sessionDate) ?? { date: s.sessionDate, sessions: 0, attended: 0, possible: 0 };
      d.sessions++;
      d.attended += stats.attended;
      d.possible += activeCount;
      byDateMap.set(s.sessionDate, d);

      const c = byCourseMap.get(s.courseId) ?? {
        courseId: s.courseId,
        courseCode: s.courseCode,
        courseName: s.courseName,
        sessions: 0,
        attended: 0,
        late: 0,
        possible: 0,
      };
      c.sessions++;
      c.attended += stats.attended;
      c.late += stats.late;
      c.possible += activeCount;
      byCourseMap.set(s.courseId, c);
    }

    const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

    res.json({
      activeStudents: activeCount,
      byDate: [...byDateMap.values()]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((d) => ({ ...d, percentage: pct(d.attended, d.possible) })),
      byCourse: [...byCourseMap.values()]
        .sort((a, b) => a.courseCode.localeCompare(b.courseCode))
        .map((c) => ({ ...c, percentage: pct(c.attended, c.possible) })),
    });
  });

  router.get('/export.csv', async (req, res) => {
    const sessionId = req.query.sessionId ? Number(req.query.sessionId) : null;
    const courseId = req.query.courseId ? Number(req.query.courseId) : null;
    const dateFilter = String(req.query.date ?? '').trim();

    const rows = await db
      .select({
        sessionId: sessions.id,
        courseId: sessions.courseId,
        sessionDate: sessions.sessionDate,
        period: sessions.period,
        courseCode: courses.code,
        courseName: courses.name,
        rollNo: students.rollNo,
        studentName: students.name,
        department: students.department,
        semester: students.semester,
        status: attendanceLogs.status,
        method: attendanceLogs.method,
        markedAt: attendanceLogs.markedAt,
        auditNote: attendanceLogs.auditNote,
      })
      .from(attendanceLogs)
      .innerJoin(sessions, eq(attendanceLogs.sessionId, sessions.id))
      .innerJoin(courses, eq(sessions.courseId, courses.id))
      .innerJoin(students, eq(attendanceLogs.studentId, students.id))
      .orderBy(desc(sessions.sessionDate), desc(attendanceLogs.markedAt));

    const filtered = rows
      .filter((r) => !sessionId || r.sessionId === sessionId)
      .filter((r) => !courseId || r.courseId === courseId)
      .filter((r) => !dateFilter || r.sessionDate === dateFilter);

    const csv = toCsv(
      ['Date', 'Period', 'Course Code', 'Course Name', 'Roll No', 'Student Name', 'Department', 'Semester', 'Status', 'Method', 'Marked At', 'Audit Note'],
      filtered.map((r) => [
        r.sessionDate,
        r.period,
        r.courseCode,
        r.courseName,
        r.rollNo,
        r.studentName,
        r.department,
        r.semester,
        r.status,
        r.method,
        r.markedAt,
        r.auditNote ?? '',
      ])
    );

    const filename = sessionId ? `attendance-session-${sessionId}.csv` : 'attendance-export.csv';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  return router;
}
