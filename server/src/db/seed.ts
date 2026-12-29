import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { createDb, runMigrations } from './index.js';
import { attendanceLogs, courses, sessions, students } from './schema.js';
import { generateStudentQrToken } from '../lib/tokens.js';

const { db, client } = await createDb();

try {
  await runMigrations(db);
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const seedStudents = [
    { rollNo: 'CS2026-001', name: 'Aarav Sharma', department: 'CSE', semester: 4, barcodeValue: '8901001000011' },
    { rollNo: 'CS2026-002', name: 'Diya Patel', department: 'CSE', semester: 4, barcodeValue: '8901001000028' },
    { rollNo: 'CS2026-003', name: 'Rohan Nair', department: 'CSE', semester: 4, barcodeValue: 'CS2026003' },
    { rollNo: 'EC2026-004', name: 'Meera Iyer', department: 'ECE', semester: 4, barcodeValue: 'EC2026004' },
    { rollNo: 'EC2026-005', name: 'Kabir Verma', department: 'ECE', semester: 4, barcodeValue: '8901001000059' },
    { rollNo: 'ME2026-006', name: 'Ananya Rao', department: 'MECH', semester: 6, barcodeValue: 'ME2026006' },
    { rollNo: 'CS2026-007', name: 'Vikram Singh', department: 'CSE', semester: 4, barcodeValue: 'CS2026007', active: false },
    { rollNo: 'IT2026-008', name: 'Sneha Kulkarni', department: 'IT', semester: 4, barcodeValue: 'IT2026008' },
  ];

  for (const s of seedStudents) {
    await db
      .insert(students)
      .values({
        rollNo: s.rollNo,
        name: s.name,
        department: s.department,
        semester: s.semester,
        barcodeValue: s.barcodeValue,
        qrToken: generateStudentQrToken(),
        active: s.active ?? true,
        createdAt: now,
      })
      .onConflictDoNothing({ target: students.rollNo });
  }

  const seedCourses = [
    { code: 'CS401', name: 'Data Structures & Algorithms', department: 'CSE', semester: 4 },
    { code: 'CS402', name: 'Database Management Systems', department: 'CSE', semester: 4 },
    { code: 'EC405', name: 'Digital Signal Processing', department: 'ECE', semester: 4 },
  ];

  for (const c of seedCourses) {
    await db
      .insert(courses)
      .values({ ...c, createdAt: now })
      .onConflictDoNothing({ target: courses.code });
  }

  const allCourses = await db.select().from(courses);
  const allStudents = await db.select().from(students);
  const existingSessions = await db.select().from(sessions);

  if (existingSessions.length === 0 && allCourses.length >= 2) {
    const start1 = new Date(Date.now() - 2 * 60_000).toISOString();
    const start2 = new Date(Date.now() - 60 * 60_000).toISOString();

    const [s1] = await db
      .insert(sessions)
      .values({
        courseId: allCourses[0].id,
        sessionDate: today,
        period: 'P1 (09:00)',
        startsAt: start1,
        graceMinutes: 15,
        requireNonce: false,
        createdAt: now,
      })
      .returning();

    const [s2] = await db
      .insert(sessions)
      .values({
        courseId: allCourses[1].id,
        sessionDate: today,
        period: 'P2 (10:00)',
        startsAt: start2,
        graceMinutes: 10,
        requireNonce: true,
        createdAt: now,
      })
      .returning();

    const active = allStudents.filter((st) => st.active);
    if (s1 && active.length >= 3) {
      await db
        .insert(attendanceLogs)
        .values([
          {
            sessionId: s1.id,
            studentId: active[0].id,
            markedAt: new Date(Date.now() - 90_000).toISOString(),
            method: 'BARCODE',
            status: 'PRESENT',
          },
          {
            sessionId: s1.id,
            studentId: active[1].id,
            markedAt: new Date(Date.now() - 45_000).toISOString(),
            method: 'QR',
            status: 'PRESENT',
          },
        ])
        .onConflictDoNothing();
    }

    if (s2 && active.length >= 4) {
      await db
        .insert(attendanceLogs)
        .values([
          {
            sessionId: s2.id,
            studentId: active[0].id,
            markedAt: new Date(Date.now() - 55 * 60_000).toISOString(),
            method: 'QR',
            status: 'PRESENT',
          },
          {
            sessionId: s2.id,
            studentId: active[2].id,
            markedAt: new Date(Date.now() - 35 * 60_000).toISOString(),
            method: 'BARCODE',
            status: 'LATE',
          },
        ])
        .onConflictDoNothing();
    }
  }

  const cs1 = await db.select().from(students).where(eq(students.rollNo, 'CS2026-001'));
  console.log(`Seed complete. Students: ${allStudents.length}, Courses: ${allCourses.length}`);
  if (cs1[0]) {
    console.log(`Sample barcode: ${cs1[0].barcodeValue}`);
    console.log(`Sample QR token: ${cs1[0].qrToken}`);
  }
} finally {
  client.close();
}
