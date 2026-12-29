import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { AppDb } from '../db/index.js';
import { attendanceLogs, courses, sessions, students } from '../db/schema.js';
import { generateSessionNonce, getNonceTtlSeconds } from '../lib/tokens.js';

const createSessionSchema = z.object({
  courseId: z.coerce.number().int().positive(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  period: z.string().trim().min(1).max(40),
  startsAt: z.string().datetime({ offset: true }).optional(),
  graceMinutes: z.coerce.number().int().min(0).max(180).default(10),
  requireNonce: z.boolean().default(false),
});

const updateSessionSchema = z.object({
  graceMinutes: z.coerce.number().int().min(0).max(180).optional(),
  requireNonce: z.boolean().optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
});

export function createSessionsRouter(db: AppDb): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const dateFilter = String(req.query.date ?? '').trim();
    const courseIdFilter = req.query.courseId ? Number(req.query.courseId) : null;

    const allSessions = await db
      .select({
        id: sessions.id,
        courseId: sessions.courseId,
        courseCode: courses.code,
        courseName: courses.name,
        department: courses.department,
        sessionDate: sessions.sessionDate,
        period: sessions.period,
        startsAt: sessions.startsAt,
        graceMinutes: sessions.graceMinutes,
        requireNonce: sessions.requireNonce,
        createdAt: sessions.createdAt,
      })
      .from(sessions)
      .innerJoin(courses, eq(sessions.courseId, courses.id))
      .orderBy(desc(sessions.sessionDate), desc(sessions.id));

    const logs = await db
      .select({ sessionId: attendanceLogs.sessionId, status: attendanceLogs.status })
      .from(attendanceLogs);

    const counts = new Map<number, { present: number; late: number; excused: number; absent: number }>();
    for (const log of logs) {
      const c = counts.get(log.sessionId) ?? { present: 0, late: 0, excused: 0, absent: 0 };
      if (log.status === 'PRESENT') c.present++;
      else if (log.status === 'LATE') c.late++;
      else if (log.status === 'EXCUSED') c.excused++;
      else c.absent++;
      counts.set(log.sessionId, c);
    }

    const filtered = allSessions
      .filter((s) => (!dateFilter || s.sessionDate === dateFilter))
      .filter((s) => (!courseIdFilter || s.courseId === courseIdFilter))
      .map((s) => {
        const c = counts.get(s.id) ?? { present: 0, late: 0, excused: 0, absent: 0 };
        return { ...s, counts: c, markedCount: c.present + c.late };
      });

    res.json(filtered);
  });

  router.get('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid session id' });

    const [row] = await db
      .select({
        id: sessions.id,
        courseId: sessions.courseId,
        courseCode: courses.code,
        courseName: courses.name,
        department: courses.department,
        sessionDate: sessions.sessionDate,
        period: sessions.period,
        startsAt: sessions.startsAt,
        graceMinutes: sessions.graceMinutes,
        requireNonce: sessions.requireNonce,
        createdAt: sessions.createdAt,
      })
      .from(sessions)
      .innerJoin(courses, eq(sessions.courseId, courses.id))
      .where(eq(sessions.id, id));

    if (!row) return res.status(404).json({ error: 'Session not found' });
    return res.json(row);
  });

  router.post('/', async (req, res) => {
    const parsed = createSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid session data', details: parsed.error.flatten() });
    }
    const [course] = await db.select().from(courses).where(eq(courses.id, parsed.data.courseId));
    if (!course) return res.status(404).json({ error: 'Course not found' });

    const [created] = await db
      .insert(sessions)
      .values({
        courseId: parsed.data.courseId,
        sessionDate: parsed.data.sessionDate,
        period: parsed.data.period,
        startsAt: parsed.data.startsAt ?? new Date().toISOString(),
        graceMinutes: parsed.data.graceMinutes,
        requireNonce: parsed.data.requireNonce,
        createdAt: new Date().toISOString(),
      })
      .returning();

    return res.status(201).json({ ...created, courseCode: course.code, courseName: course.name });
  });

  router.patch('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid session id' });
    const parsed = updateSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid update data', details: parsed.error.flatten() });
    }
    const [updated] = await db
      .update(sessions)
      .set(parsed.data)
      .where(eq(sessions.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Session not found' });
    return res.json(updated);
  });

  router.delete('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid session id' });
    const [deleted] = await db.delete(sessions).where(eq(sessions.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Session not found' });
    return res.json({ ok: true, id: deleted.id });
  });

  router.get('/:id/qr-nonce', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid session id' });
    const [session] = await db.select().from(sessions).where(eq(sessions.id, id));
    if (!session) return res.status(404).json({ error: 'Session not found' });

    const { nonce, expiresAt, ttlSeconds } = generateSessionNonce(id, getNonceTtlSeconds());
    const qrSvg = await QRCode.toString(nonce, { type: 'svg', margin: 1, width: 220 });
    return res.json({ sessionId: id, nonce, expiresAt, ttlSeconds, qrSvg });
  });

  router.get('/:id/attendance', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid session id' });
    const [session] = await db
      .select({
        id: sessions.id,
        courseId: sessions.courseId,
        courseCode: courses.code,
        courseName: courses.name,
        sessionDate: sessions.sessionDate,
        period: sessions.period,
        startsAt: sessions.startsAt,
        graceMinutes: sessions.graceMinutes,
        requireNonce: sessions.requireNonce,
      })
      .from(sessions)
      .innerJoin(courses, eq(sessions.courseId, courses.id))
      .where(eq(sessions.id, id));

    if (!session) return res.status(404).json({ error: 'Session not found' });

    const q = String(req.query.q ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? '').trim().toUpperCase();

    const rows = await db
      .select({
        id: attendanceLogs.id,
        sessionId: attendanceLogs.sessionId,
        studentId: attendanceLogs.studentId,
        rollNo: students.rollNo,
        studentName: students.name,
        department: students.department,
        semester: students.semester,
        markedAt: attendanceLogs.markedAt,
        method: attendanceLogs.method,
        status: attendanceLogs.status,
        auditNote: attendanceLogs.auditNote,
      })
      .from(attendanceLogs)
      .innerJoin(students, eq(attendanceLogs.studentId, students.id))
      .where(eq(attendanceLogs.sessionId, id))
      .orderBy(desc(attendanceLogs.markedAt));

    const totalActiveStudents = (await db.select({ active: students.active }).from(students)).filter(
      (s) => s.active
    ).length;

    const summary = {
      present: rows.filter((r) => r.status === 'PRESENT').length,
      late: rows.filter((r) => r.status === 'LATE').length,
      excused: rows.filter((r) => r.status === 'EXCUSED').length,
      absent: rows.filter((r) => r.status === 'ABSENT').length,
      totalActiveStudents,
    };

    const filtered = rows
      .filter((r) => !statusFilter || statusFilter === 'ALL' || r.status === statusFilter)
      .filter(
        (r) =>
          !q ||
          r.rollNo.toLowerCase().includes(q) ||
          r.studentName.toLowerCase().includes(q) ||
          r.department.toLowerCase().includes(q)
      );

    return res.json({ session, summary, records: filtered });
  });

  return router;
}
