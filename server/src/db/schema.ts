import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// To swap to PostgreSQL: replace sqliteTable/integer/text imports with drizzle-orm/pg-core
// equivalents (pgTable/serial/integer/text/boolean) and switch the client in db/index.ts.

export const students = sqliteTable('students', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  rollNo: text('roll_no').notNull().unique(),
  name: text('name').notNull(),
  department: text('department').notNull(),
  semester: integer('semester').notNull(),
  barcodeValue: text('barcode_value').notNull().unique(),
  qrToken: text('qr_token').notNull().unique(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const courses = sqliteTable('courses', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  department: text('department').notNull(),
  semester: integer('semester').notNull(),
  createdAt: text('created_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  courseId: integer('course_id')
    .notNull()
    .references(() => courses.id, { onDelete: 'cascade' }),
  sessionDate: text('session_date').notNull(),
  period: text('period').notNull(),
  startsAt: text('starts_at').notNull(),
  graceMinutes: integer('grace_minutes').notNull().default(10),
  requireNonce: integer('require_nonce', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull(),
});

export const attendanceLogs = sqliteTable(
  'attendance_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: integer('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    markedAt: text('marked_at').notNull(),
    method: text('method', { enum: ['BARCODE', 'QR', 'MANUAL'] }).notNull(),
    status: text('status', { enum: ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] }).notNull(),
    auditNote: text('audit_note'),
  },
  (table) => [uniqueIndex('attendance_session_student_idx').on(table.sessionId, table.studentId)]
);

export const dailyAttendance = sqliteTable(
  'daily_attendance',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    attendanceDate: text('attendance_date').notNull(),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    markedAt: text('marked_at').notNull(),
    method: text('method', { enum: ['BARCODE', 'QR', 'MANUAL'] }).notNull(),
    status: text('status', {
      enum: ['PRESENT', 'LATE', 'ABSENT', 'ON_DUTY', 'EXCUSED'],
    }).notNull(),
    auditNote: text('audit_note'),
  },
  (table) => [uniqueIndex('daily_attendance_date_student_idx').on(table.attendanceDate, table.studentId)]
);

export type Student = typeof students.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type AttendanceLog = typeof attendanceLogs.$inferSelect;
export type DailyAttendance = typeof dailyAttendance.$inferSelect;
