export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
export type ScanMethod = 'BARCODE' | 'QR' | 'MANUAL';

export interface Student {
  id: number;
  rollNo: string;
  name: string;
  department: string;
  semester: number;
  barcodeValue: string;
  qrToken: string;
  active: boolean;
  createdAt: string;
}

export interface Course {
  id: number;
  code: string;
  name: string;
  department: string;
  semester: number;
  createdAt: string;
}

export interface SessionSummary {
  id: number;
  courseId: number;
  courseCode: string;
  courseName: string;
  department?: string;
  sessionDate: string;
  period: string;
  startsAt: string;
  graceMinutes: number;
  requireNonce: boolean;
  createdAt: string;
  counts?: { present: number; late: number; excused: number; absent: number };
  markedCount?: number;
}

export interface AttendanceRecord {
  id: number;
  sessionId: number;
  studentId: number;
  rollNo: string;
  studentName: string;
  department: string;
  semester: number;
  markedAt: string;
  method: ScanMethod;
  status: AttendanceStatus;
  auditNote: string | null;
}

export interface SessionAttendanceResponse {
  session: SessionSummary;
  summary: {
    present: number;
    late: number;
    excused: number;
    absent: number;
    totalActiveStudents: number;
  };
  records: AttendanceRecord[];
}

export interface ScanResponse {
  state: 'MARKED' | 'ALREADY_MARKED' | 'UNKNOWN_CODE' | 'INACTIVE_STUDENT' | 'INVALID_NONCE' | 'INVALID_SIGNATURE' | 'UNKNOWN_SESSION';
  error?: string;
  code?: string;
  student?: Pick<Student, 'id' | 'rollNo' | 'name' | 'department'> & { semester?: number };
  record?: {
    id: number;
    markedAt: string;
    method: ScanMethod;
    status: AttendanceStatus;
  };
  existing?: {
    id: number;
    markedAt: string;
    method: ScanMethod;
    status: AttendanceStatus;
  };
}

export interface SessionNonceResponse {
  sessionId: number;
  nonce: string;
  expiresAt: string;
  ttlSeconds: number;
  qrSvg: string;
}

export interface AttendanceSummaryResponse {
  activeStudents: number;
  byDate: Array<{ date: string; sessions: number; attended: number; possible: number; percentage: number }>;
  byCourse: Array<{ courseId: number; courseCode: string; courseName: string; sessions: number; attended: number; late: number; possible: number; percentage: number }>;
}

export interface CsvImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; reason: string }>;
}
