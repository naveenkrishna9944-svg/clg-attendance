import { Router } from 'express';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDb } from '../db/index.js';
import { courses } from '../db/schema.js';
import { isUniqueConstraintError } from '../lib/attendance.js';

const createCourseSchema = z.object({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
  department: z.string().trim().min(1).max(40),
  semester: z.coerce.number().int().min(1).max(12),
});

export function createCoursesRouter(db: AppDb): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const rows = await db.select().from(courses).orderBy(asc(courses.code));
    res.json(rows);
  });

  router.post('/', async (req, res) => {
    const parsed = createCourseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid course data', details: parsed.error.flatten() });
    }
    try {
      const [created] = await db
        .insert(courses)
        .values({ ...parsed.data, code: parsed.data.code.toUpperCase(), createdAt: new Date().toISOString() })
        .returning();
      return res.status(201).json(created);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return res.status(409).json({ error: 'A course with that code already exists.' });
      }
      throw err;
    }
  });

  router.delete('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid course id' });
    const [deleted] = await db.delete(courses).where(eq(courses.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Course not found' });
    return res.json({ ok: true, id: deleted.id });
  });

  return router;
}
