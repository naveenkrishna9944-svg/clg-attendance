import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceSummaryResponse,
  CsvImportResult,
  ScanResponse,
  DailyAttendanceResponse,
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

  // Daily attendance
  getDayAttendance: (date: string, params?: { q?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.q) sp.set('q', params.q);
    if (params?.status && params.status !== 'ALL') sp.set('status', params.status);
    const qs = sp.toString();
    return request<DailyAttendanceResponse>(`/api/attendance/day/${date}${qs ? `?${qs}` : ''}`);
  },

  // Attendance
  scan: async (body: { code: string }): Promise<{ status: number; data: ScanResponse }> => {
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
  manualMark: (body: { date: string; studentId: number; status: AttendanceStatus; auditNote: string }) =>
    request<AttendanceRecord>('/api/attendance/manual', { method: 'POST', body: JSON.stringify(body) }),
  getSummary: () => request<AttendanceSummaryResponse>('/api/attendance/summary'),
  exportCsvUrl: (params?: { date?: string }) => {
    const sp = new URLSearchParams();
    if (params?.date) sp.set('date', params.date);
    const qs = sp.toString();
    return `/api/attendance/export.csv${qs ? `?${qs}` : ''}`;
  },
};
