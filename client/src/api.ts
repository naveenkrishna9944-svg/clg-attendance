import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceSummaryResponse,
  Course,
  CsvImportResult,
  ScanResponse,
  SessionAttendanceResponse,
  SessionNonceResponse,
  SessionSummary,
  Student,
} from './types';

const BASE = '';

export const DEFAULT_BARCODE_PREFIX = '224UIT';

/** Expands a 1–3 digit student suffix (e.g. "55" or "055") into "224UIT055". */
export function expandDeptBarcode(raw: string, prefix = DEFAULT_BARCODE_PREFIX): string {
  const trimmed = raw.trim();
  return /^\d{1,3}$/.test(trimmed) ? `${prefix}${trimmed.padStart(3, '0')}` : trimmed;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Students
  listStudents: (params?: { q?: string; department?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.department) sp.set('department', params.department);
    const qs = sp.toString();
    return request<Student[]>(`/api/students${qs ? `?${qs}` : ''}`);
  },
  createStudent: (body: { rollNo: string; name: string; department: string; semester: number; barcodeValue?: string; active?: boolean }) =>
    request<Student>('/api/students', { method: 'POST', body: JSON.stringify(body) }),
  updateStudent: (id: number, body: Partial<Pick<Student, 'rollNo' | 'name' | 'department' | 'semester' | 'barcodeValue' | 'active'>>) =>
    request<Student>(`/api/students/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  regenerateQr: (id: number) =>
    request<Student>(`/api/students/${id}/regenerate-qr`, { method: 'POST' }),
  deleteStudent: (id: number) =>
    request<{ ok: boolean }>(`/api/students/${id}`, { method: 'DELETE' }),
  importStudentsCsv: (csv: string) =>
    request<CsvImportResult>('/api/students/import', { method: 'POST', body: JSON.stringify({ csv }) }),

  // Courses
  listCourses: () => request<Course[]>('/api/courses'),
  createCourse: (body: { code: string; name: string; department: string; semester: number }) =>
    request<Course>('/api/courses', { method: 'POST', body: JSON.stringify(body) }),
  deleteCourse: (id: number) =>
    request<{ ok: boolean }>(`/api/courses/${id}`, { method: 'DELETE' }),

  // Sessions
  listSessions: (params?: { date?: string; courseId?: number }) => {
    const sp = new URLSearchParams();
    if (params?.date) sp.set('date', params.date);
    if (params?.courseId) sp.set('courseId', String(params.courseId));
    const qs = sp.toString();
    return request<SessionSummary[]>(`/api/sessions${qs ? `?${qs}` : ''}`);
  },
  createSession: (body: {
    courseId: number;
    sessionDate: string;
    period: string;
    startsAt?: string;
    graceMinutes: number;
    requireNonce: boolean;
  }) => request<SessionSummary>('/api/sessions', { method: 'POST', body: JSON.stringify(body) }),
  updateSession: (id: number, body: { graceMinutes?: number; requireNonce?: boolean }) =>
    request<SessionSummary>(`/api/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteSession: (id: number) =>
    request<{ ok: boolean }>(`/api/sessions/${id}`, { method: 'DELETE' }),
  getSessionNonce: (id: number) => request<SessionNonceResponse>(`/api/sessions/${id}/qr-nonce`),
  getSessionAttendance: (id: number, params?: { q?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    const qs = sp.toString();
    return request<SessionAttendanceResponse>(`/api/sessions/${id}/attendance${qs ? `?${qs}` : ''}`);
  },

  // Attendance
  scan: async (body: { sessionId: number; code: string; sessionNonce?: string }): Promise<{ status: number; data: ScanResponse }> => {
    const res = await fetch('/api/attendance/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as ScanResponse;
    return { status: res.status, data };
  },
  overrideAttendance: (id: number, body: { status: AttendanceStatus; auditNote: string }) =>
    request<AttendanceRecord>(`/api/attendance/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  manualMark: (body: { sessionId: number; studentId: number; status: AttendanceStatus; auditNote: string }) =>
    request<AttendanceRecord>('/api/attendance/manual', { method: 'POST', body: JSON.stringify(body) }),
  getSummary: () => request<AttendanceSummaryResponse>('/api/attendance/summary'),
  exportCsvUrl: (params?: { sessionId?: number; courseId?: number; date?: string }) => {
    const sp = new URLSearchParams();
    if (params?.sessionId) sp.set('sessionId', String(params.sessionId));
    if (params?.courseId) sp.set('courseId', String(params.courseId));
    if (params?.date) sp.set('date', params.date);
    const qs = sp.toString();
    return `/api/attendance/export.csv${qs ? `?${qs}` : ''}`;
  },
};
