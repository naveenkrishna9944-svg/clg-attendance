import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Edit3, Plus, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../api';
import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceSummaryResponse,
  SessionAttendanceResponse,
  SessionSummary,
  Student,
} from '../types';

const STATUS_BADGE: Record<AttendanceStatus, string> = {
  PRESENT: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  LATE: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  ABSENT: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  EXCUSED: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
};

export function DashboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<number | ''>(() => {
    const raw = Number(searchParams.get('session'));
    return Number.isInteger(raw) && raw > 0 ? raw : '';
  });
  const [detail, setDetail] = useState<SessionAttendanceResponse | null>(null);
  const [summary, setSummary] = useState<AttendanceSummaryResponse | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Override modal state
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<AttendanceStatus>('PRESENT');
  const [auditNote, setAuditNote] = useState('');

  // Manual mark modal state
  const [showManual, setShowManual] = useState(false);
  const [manualStudentId, setManualStudentId] = useState<number | ''>('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('PRESENT');
  const [manualNote, setManualNote] = useState('');

  const loadTop = useCallback(async () => {
    try {
      const [sList, stList, sum] = await Promise.all([
        api.listSessions(),
        api.listStudents(),
        api.getSummary(),
      ]);
      setSessions(sList);
      setStudents(stList);
      setSummary(sum);
      if (!selectedSessionId && sList.length > 0) {
        setSelectedSessionId(sList[0].id);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [selectedSessionId]);

  const loadDetail = useCallback(async () => {
    if (!selectedSessionId) return;
    try {
      const data = await api.getSessionAttendance(selectedSessionId, {
        q: search.trim() || undefined,
        status: statusFilter,
      });
      setDetail(data);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [selectedSessionId, search, statusFilter]);

  useEffect(() => {
    void loadTop();
  }, [loadTop]);

  useEffect(() => {
    if (!selectedSessionId) return;
    setSearchParams({ session: String(selectedSessionId) }, { replace: true });
    void loadDetail();
  }, [selectedSessionId, search, statusFilter, setSearchParams, loadDetail]);

  useEffect(() => {
    if (!autoRefresh || !selectedSessionId) return;
    const id = window.setInterval(() => {
      void loadDetail();
      void api.getSummary().then(setSummary).catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoRefresh, selectedSessionId, loadDetail]);

  const handleOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await api.overrideAttendance(editing.id, { status: overrideStatus, auditNote });
      setEditing(null);
      setAuditNote('');
      await Promise.all([loadDetail(), loadTop()]);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleManualMark = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSessionId || !manualStudentId) return;
    setError(null);
    try {
      await api.manualMark({
        sessionId: selectedSessionId,
        studentId: Number(manualStudentId),
        status: manualStatus,
        auditNote: manualNote,
      });
      setShowManual(false);
      setManualNote('');
      await Promise.all([loadDetail(), loadTop()]);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const sessionPct =
    detail && detail.summary.totalActiveStudents > 0
      ? Math.round(
          ((detail.summary.present + detail.summary.late) / detail.summary.totalActiveStudents) * 1000
        ) / 10
      : 0;

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-300 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Daily & Course Summary */}
      {summary && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-200">Daily Attendance Summary</h2>
            {summary.byDate.length === 0 ? (
              <p className="text-xs text-slate-500">No sessions recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.byDate.slice(0, 5).map((d) => (
                  <div key={d.date}>
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-200">
                        {d.date} <span className="text-slate-500">({d.sessions} session{d.sessions === 1 ? '' : 's'})</span>
                      </span>
                      <span className="font-semibold text-indigo-300">
                        {d.percentage}% ({d.attended}/{d.possible})
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800">
                      <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, d.percentage)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-200">Course Attendance Percentage</h2>
            {summary.byCourse.length === 0 ? (
              <p className="text-xs text-slate-500">No courses recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.byCourse.map((c) => (
                  <div key={c.courseId}>
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-200">
                        {c.courseCode} — {c.courseName}
                      </span>
                      <span className="font-semibold text-emerald-300">
                        {c.percentage}% ({c.attended}/{c.possible})
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800">
                      <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, c.percentage)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Session Live Table */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[260px] flex-1">
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value ? Number(e.target.value) : '')}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            >
              {sessions.length === 0 && <option value="">No sessions yet</option>}
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.courseCode} — {s.courseName} ({s.sessionDate} · {s.period})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-indigo-500"
              />
              Live (5s)
            </label>
            <button
              type="button"
              onClick={() => void loadDetail()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm hover:bg-slate-700"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setShowManual(true);
                if (students.length > 0 && !manualStudentId) setManualStudentId(students[0].id);
              }}
              disabled={!selectedSessionId}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Manual Mark
            </button>
            <a
              href={api.exportCsvUrl(selectedSessionId ? { sessionId: selectedSessionId } : undefined)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-sm hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </a>
          </div>
        </div>

        {detail && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <p className="text-xs text-slate-400">Attendance Rate</p>
              <p className="text-xl font-bold text-indigo-300">{sessionPct}%</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <p className="text-xs text-slate-400">Present</p>
              <p className="text-xl font-bold text-emerald-300">{detail.summary.present}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <p className="text-xs text-slate-400">Late</p>
              <p className="text-xl font-bold text-amber-300">{detail.summary.late}</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <p className="text-xs text-slate-400">Excused / Absent</p>
              <p className="text-xl font-bold text-slate-200">
                {detail.summary.excused} / {detail.summary.absent}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
              <p className="text-xs text-slate-400">Active Roster</p>
              <p className="text-xl font-bold text-slate-200">{detail.summary.totalActiveStudents}</p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search roll no, name, or department…"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          >
            <option value="ALL">All Statuses</option>
            <option value="PRESENT">Present</option>
            <option value="LATE">Late</option>
            <option value="ABSENT">Absent</option>
            <option value="EXCUSED">Excused</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2.5 pr-3">Roll No</th>
                <th className="py-2.5 pr-3">Student</th>
                <th className="py-2.5 pr-3">Dept</th>
                <th className="py-2.5 pr-3">Method</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 pr-3">Timestamp</th>
                <th className="py-2.5 pr-3">Audit Note</th>
                <th className="py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {!detail || detail.records.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No attendance logs match this filter.
                  </td>
                </tr>
              ) : (
                detail.records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 font-mono text-xs">{r.rollNo}</td>
                    <td className="py-2.5 pr-3 font-medium text-slate-100">{r.studentName}</td>
                    <td className="py-2.5 pr-3 text-slate-400">{r.department}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-slate-300">{r.method}</td>
                    <td className="py-2.5 pr-3">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[r.status]}`}>
                        {r.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-400">
                      {new Date(r.markedAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-400 max-w-[200px] truncate">
                      {r.auditNote || '—'}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(r);
                          setOverrideStatus(r.status);
                          setAuditNote(r.auditNote ?? '');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Override
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Override Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleOverride} className="w-full max-w-md space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h3 className="text-base font-semibold">
              Manual Override — {editing.studentName} ({editing.rollNo})
            </h3>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Status</label>
              <select
                value={overrideStatus}
                onChange={(e) => setOverrideStatus(e.target.value as AttendanceStatus)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="PRESENT">PRESENT</option>
                <option value="LATE">LATE</option>
                <option value="EXCUSED">EXCUSED</option>
                <option value="ABSENT">ABSENT</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Audit Note (required)</label>
              <textarea
                required
                minLength={3}
                value={auditNote}
                onChange={(e) => setAuditNote(e.target.value)}
                rows={3}
                placeholder="Reason for manual status change…"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Save Override
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Mark Modal */}
      {showManual && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleManualMark} className="w-full max-w-md space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h3 className="text-base font-semibold">Manual Attendance Entry</h3>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Student</label>
              <select
                value={manualStudentId}
                onChange={(e) => setManualStudentId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.rollNo} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Status</label>
              <select
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="PRESENT">PRESENT</option>
                <option value="LATE">LATE</option>
                <option value="EXCUSED">EXCUSED</option>
                <option value="ABSENT">ABSENT</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Audit Note (required)</label>
              <textarea
                required
                minLength={3}
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                rows={3}
                placeholder="e.g. Damaged ID card, verified in person"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManual(false)}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Save Entry
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
