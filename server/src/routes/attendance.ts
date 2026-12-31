import { Router } from 'express';
import { and, desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDb } from '../db/index.js';
import { dailyAttendance, students } from '../db/schema.js';
import { extractScanPayload, isUniqueConstraintError } from '../lib/attendance.js';
import { toCsv } from '../lib/csv.js';
import { verifyStudentQrToken } from '../lib/tokens.js';

const scanSchema = z.object({ code: z.string().trim().min(1).max(300) });
const overrideSchema = z.object({
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'ON_DUTY', 'EXCUSED']),
  auditNote: z.string().trim().min(3).max(300),
});
const manualSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  studentId: z.coerce.number().int().positive(),
  status: z.enum(['PRESENT', 'LATE', 'ABSENT', 'ON_DUTY', 'EXCUSED']),
  auditNote: z.string().trim().min(3).max(300),
});

function localDate(now = new Date()) {
  const offset = now.getTimezoneOffset() * 60_000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

function attendanceStatus(now = new Date()) {
  const start = new Date(now);
  start.setHours(9, 0, 0, 0);
  const end = new Date(now);
  end.setHours(16, 30, 0, 0);
  if (now > end) return null;
  return now <= start ? 'PRESENT' : 'LATE';
}

export function createAttendanceRouter(db: AppDb): Router {
  const router = Router();

  router.post('/scan', async (req, res) => {
    const parsed = scanSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid scan request' });
    const date = localDate();
    const status = attendanceStatus();
    if (!status) return res.status(403).json({ state: 'UNKNOWN_CODE', error: 'The attendance window is closed (9:00 AM–4:30 PM).' });

    const { code } = extractScanPayload(parsed.data.code);
    const [student] = await db.select().from(students).where(or(eq(students.barcodeValue, code), eq(students.qrToken, code)));
    if (!student) return res.status(404).json({ state: 'UNKNOWN_CODE', error: `No student matched code "${code}".`, code });
    const method: 'BARCODE' | 'QR' = student.qrToken === code ? 'QR' : 'BARCODE';
    if (method === 'QR' && code.startsWith('stu.') && !verifyStudentQrToken(code)) {
      return res.status(403).json({ state: 'INVALID_SIGNATURE', error: 'QR token signature verification failed.' });
    }
    if (!student.active) return res.status(403).json({ state: 'INACTIVE_STUDENT', error: `${student.name} is inactive.` });

    const [existing] = await db.select().from(dailyAttendance)
      .where(and(eq(dailyAttendance.attendanceDate, date), eq(dailyAttendance.studentId, student.id)));
    if (existing) return res.status(409).json({
      state: 'ALREADY_MARKED',
      error: `${student.name} was already marked ${existing.status}.`,
      student: { id: student.id, rollNo: student.rollNo, name: student.name, department: student.department },
      existing,
    });

    try {
      const [record] = await db.insert(dailyAttendance).values({
        attendanceDate: date,
        studentId: student.id,
        markedAt: new Date().toISOString(),
        method,
        status,
      }).returning();
      return res.status(201).json({
        state: 'MARKED',
        student: { id: student.id, rollNo: student.rollNo, name: student.name, department: student.department, semester: student.semester },
        record,
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) return res.status(409).json({ state: 'ALREADY_MARKED', error: `${student.name} was already marked today.` });
      throw err;
    }
  });

  router.post('/manual', async (req, res) => {
    const parsed = manualSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid manual entry' });
    const { date, studentId, status, auditNote } = parsed.data;
    const [existing] = await db.select().from(dailyAttendance)
      .where(and(eq(dailyAttendance.attendanceDate, date), eq(dailyAttendance.studentId, studentId)));
    const markedAt = new Date().toISOString();
    if (existing) {
      const [updated] = await db.update(dailyAttendance).set({ status, method: 'MANUAL', auditNote, markedAt })
        .where(eq(dailyAttendance.id, existing.id)).returning();
      return res.json(updated);
    }
    try {
      const [created] = await db.insert(dailyAttendance).values({ attendanceDate: date, studentId, status, method: 'MANUAL', auditNote, markedAt }).returning();
      return res.status(201).json(created);
    } catch {
      return res.status(404).json({ error: 'Student not found.' });
    }
  });

  router.patch('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid attendance id' });
    const parsed = overrideSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid override' });
    const [updated] = await db.update(dailyAttendance).set({
      status: parsed.data.status,
      method: 'MANUAL',
      auditNote: parsed.data.auditNote,
      markedAt: new Date().toISOString(),
    }).where(eq(dailyAttendance.id, id)).returning();
    if (!updated) return res.status(404).json({ error: 'Attendance record not found' });
    return res.json(updated);
  });

  router.get('/day/:date', async (req, res) => {
    const date = req.params.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Invalid date' });
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').trim().toUpperCase();
    const activeStudents = await db.select().from(students).where(eq(students.active, true));
    const logs = await db.select({
      id: dailyAttendance.id,
      studentId: dailyAttendance.studentId,
      rollNo: students.rollNo,
      studentName: students.name,
      department: students.department,
      semester: students.semester,
      markedAt: dailyAttendance.markedAt,
      method: dailyAttendance.method,
      status: dailyAttendance.status,
      auditNote: dailyAttendance.auditNote,
    }).from(dailyAttendance).innerJoin(students, eq(dailyAttendance.studentId, students.id))
      .where(eq(dailyAttendance.attendanceDate, date)).orderBy(desc(dailyAttendance.markedAt));

    const byStudent = new Map(logs.map((r) => [r.studentId, r]));
    const records = activeStudents.map((s) => byStudent.get(s.id) ?? {
      id: 0, studentId: s.id, rollNo: s.rollNo, studentName: s.name, department: s.department,
      semester: s.semester, markedAt: '', method: 'MANUAL' as const, status: 'ABSENT' as const, auditNote: null,
    });
    const summary = {
      present: records.filter((r) => r.status === 'PRESENT').length,
      late: records.filter((r) => r.status === 'LATE').length,
      onDuty: records.filter((r) => r.status === 'ON_DUTY').length,
      excused: records.filter((r) => r.status === 'EXCUSED').length,
      absent: records.filter((r) => r.status === 'ABSENT').length,
      totalActiveStudents: activeStudents.length,
    };
    const filtered = records
      .filter((r) => !statusFilter || statusFilter === 'ALL' || r.status === statusFilter)
      .filter((r) => !q || r.rollNo.toLowerCase().includes(q) || r.studentName.toLowerCase().includes(q) || r.department.toLowerCase().includes(q));
    return res.json({ date, summary, records: filtered });
  });

  router.get('/summary', async (_req, res) => {
    const activeCount = (await db.select({ active: students.active }).from(students)).filter((s) => s.active).length;
    const logs = await db.select({ date: dailyAttendance.attendanceDate, status: dailyAttendance.status }).from(dailyAttendance);
    const map = new Map<string, { date: string; present: number; late: number; absent: number; onDuty: number; excused: number; possible: number }>();
    for (const log of logs) {
      const d = map.get(log.date) ?? { date: log.date, present: 0, late: 0, absent: 0, onDuty: 0, excused: 0, possible: activeCount };
      if (log.status === 'PRESENT') d.present++;
      else if (log.status === 'LATE') d.late++;
      else if (log.status === 'ABSENT') d.absent++;
      else if (log.status === 'ON_DUTY') d.onDuty++;
      else d.excused++;
      map.set(log.date, d);
    }
    const byDate = [...map.values()].sort((a, b) => b.date.localeCompare(a.date)).map((d) => ({
      ...d,
      absent: d.absent + Math.max(0, activeCount - d.present - d.late - d.absent - d.onDuty - d.excused),
    }));
    res.json({ activeStudents: activeCount, byDate });
  });

  router.get('/export.csv', async (req, res) => {
    const date = String(req.query.date ?? localDate()).trim();
    const rows = await db.select({
      rollNo: students.rollNo, studentName: students.name, department: students.department, semester: students.semester,
      status: dailyAttendance.status, method: dailyAttendance.method, markedAt: dailyAttendance.markedAt, auditNote: dailyAttendance.auditNote,
    }).from(dailyAttendance).innerJoin(students, eq(dailyAttendance.studentId, students.id))
      .where(eq(dailyAttendance.attendanceDate, date)).orderBy(desc(dailyAttendance.markedAt));
    const csv = toCsv(['Date', 'Roll No', 'Student Name', 'Department', 'Semester', 'Status', 'Method', 'Marked At', 'Audit Note'],
      rows.map((r) => [date, r.rollNo, r.studentName, r.department, r.semester, r.status, r.method, r.markedAt, r.auditNote ?? '']));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="attendance-${date}.csv"`);
    res.send(csv);
  });

  return router;
}
