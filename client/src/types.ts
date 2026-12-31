export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'ON_DUTY' | 'EXCUSED';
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

export interface AttendanceRecord {
  id: number;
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

export interface DailyAttendanceResponse {
  date: string;
  summary: {
    present: number;
    late: number;
    onDuty: number;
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

export interface AttendanceSummaryResponse {
  activeStudents: number;
  byDate: Array<{ date: string; present: number; late: number; absent: number; onDuty: number; excused: number; possible: number }>;
}

export interface CsvImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; reason: string }>;
}
