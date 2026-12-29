import { Router } from 'express';
import { eq, asc } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { AppDb } from '../db/index.js';
import { students } from '../db/schema.js';
import { generateStudentQrToken } from '../lib/tokens.js';
import { parseCsv } from '../lib/csv.js';
import { isUniqueConstraintError } from '../lib/attendance.js';

const createStudentSchema = z.object({
  rollNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  department: z.string().trim().min(1).max(40),
  semester: z.coerce.number().int().min(1).max(12),
  barcodeValue: z.string().trim().max(80).optional(),
  active: z.boolean().optional(),
});

const updateStudentSchema = z.object({
  rollNo: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  department: z.string().trim().min(1).max(40).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  barcodeValue: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
});

const importCsvSchema = z.object({
  csv: z.string().min(1),
});

export function createStudentsRouter(db: AppDb): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const department = String(req.query.department ?? '').trim().toLowerCase();
    const activeParam = req.query.active;

    let rows = await db.select().from(students).orderBy(asc(students.rollNo));
    if (q) {
      rows = rows.filter(
        (s) =>
          s.rollNo.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.barcodeValue.toLowerCase().includes(q)
      );
    }
    if (department) {
      rows = rows.filter((s) => s.department.toLowerCase() === department);
    }
    if (activeParam === 'true' || activeParam === 'false') {
      const want = activeParam === 'true';
      rows = rows.filter((s) => s.active === want);
    }
    res.json(rows);
  });

  router.post('/', async (req, res) => {
    const parsed = createStudentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid student data', details: parsed.error.flatten() });
    }
    const { rollNo, name, department, semester, active } = parsed.data;
    const barcodeValue = parsed.data.barcodeValue || rollNo;
    try {
      const [created] = await db
        .insert(students)
        .values({
          rollNo,
          name,
          department,
          semester,
          barcodeValue,
          qrToken: generateStudentQrToken(),
          active: active ?? true,
          createdAt: new Date().toISOString(),
        })
        .returning();
      return res.status(201).json(created);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return res.status(409).json({ error: 'A student with that roll number or barcode already exists.' });
      }
      throw err;
    }
  });

  router.post('/import', async (req, res) => {
    const parsed = importCsvSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'CSV text is required' });
    }

    const rows = parseCsv(parsed.data.csv);
    if (rows.length < 2) {
      return res.status(400).json({ error: 'CSV must include a header row and at least one data row.' });
    }

    const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
    const idx = {
      rollNo: headers.findIndex((h) => h === 'roll_no' || h === 'rollno'),
      name: headers.indexOf('name'),
      department: headers.indexOf('department'),
      semester: headers.indexOf('semester'),
      barcodeValue: headers.findIndex((h) => h === 'barcode_value' || h === 'barcode'),
    };

    if (idx.rollNo < 0 || idx.name < 0 || idx.department < 0 || idx.semester < 0) {
      return res.status(400).json({
        error: 'CSV headers must include roll_no, name, department, semester (barcode_value is optional).',
      });
    }

    let imported = 0;
    const errors: Array<{ row: number; reason: string }> = [];
    const now = new Date().toISOString();

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const check = createStudentSchema.safeParse({
        rollNo: r[idx.rollNo] ?? '',
        name: r[idx.name] ?? '',
        department: r[idx.department] ?? '',
        semester: r[idx.semester] ?? '',
        barcodeValue: idx.barcodeValue >= 0 ? r[idx.barcodeValue] : undefined,
      });

      if (!check.success) {
        errors.push({ row: i + 1, reason: 'Invalid or missing required fields' });
        continue;
      }

      try {
        await db.insert(students).values({
          rollNo: check.data.rollNo,
          name: check.data.name,
          department: check.data.department,
          semester: check.data.semester,
          barcodeValue: check.data.barcodeValue || check.data.rollNo,
          qrToken: generateStudentQrToken(),
          active: true,
          createdAt: now,
        });
        imported++;
      } catch (err) {
        errors.push({
          row: i + 1,
          reason: isUniqueConstraintError(err)
            ? `Duplicate roll_no or barcode (${check.data.rollNo})`
            : 'Database insert error',
        });
      }
    }

    return res.json({ imported, skipped: errors.length, errors });
  });

  router.put('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid student id' });
    const parsed = updateStudentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid update data', details: parsed.error.flatten() });
    }
    try {
      const [updated] = await db
        .update(students)
        .set(parsed.data)
        .where(eq(students.id, id))
        .returning();
      if (!updated) return res.status(404).json({ error: 'Student not found' });
      return res.json(updated);
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        return res.status(409).json({ error: 'Roll number or barcode already belongs to another student.' });
      }
      throw err;
    }
  });

  router.post('/:id/regenerate-qr', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid student id' });
    const [updated] = await db
      .update(students)
      .set({ qrToken: generateStudentQrToken() })
      .where(eq(students.id, id))
      .returning();
    if (!updated) return res.status(404).json({ error: 'Student not found' });
    return res.json(updated);
  });

  router.delete('/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid student id' });
    const [deleted] = await db.delete(students).where(eq(students.id, id)).returning();
    if (!deleted) return res.status(404).json({ error: 'Student not found' });
    return res.json({ ok: true, id: deleted.id });
  });

  router.get('/:id/qr', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid student id' });
    const [student] = await db.select().from(students).where(eq(students.id, id));
    if (!student) return res.status(404).json({ error: 'Student not found' });

    const format = req.query.format === 'png' ? 'png' : 'svg';
    const download = req.query.download === '1';

    if (download) {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${student.rollNo.replace(/[^a-zA-Z0-9_-]/g, '_')}-qr.${format}"`
      );
    }

    if (format === 'png') {
      const buf = await QRCode.toBuffer(student.qrToken, { width: 320, margin: 2 });
      res.type('image/png').send(buf);
    } else {
      const svg = await QRCode.toString(student.qrToken, { type: 'svg', margin: 2, width: 280 });
      res.type('image/svg+xml').send(svg);
    }
  });

  return router;
}
