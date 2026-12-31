import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Plus, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../api';
import type { AttendanceRecord, AttendanceStatus, AttendanceSummaryResponse, DailyAttendanceResponse, Student } from '../types';

const BADGES: Record<AttendanceStatus, string> = {
  PRESENT: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  LATE: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  ABSENT: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  ON_DUTY: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  EXCUSED: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
};

export function DashboardPage() {
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [detail, setDetail] = useState<DailyAttendanceResponse | null>(null);
  const [summary, setSummary] = useState<AttendanceSummaryResponse | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AttendanceRecord | null>(null);
  const [overrideStatus, setOverrideStatus] = useState<AttendanceStatus>('PRESENT');
  const [auditNote, setAuditNote] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manualStudentId, setManualStudentId] = useState<number | ''>('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('PRESENT');
  const [manualNote, setManualNote] = useState('');

  const load = useCallback(async () => {
    try {
      const [day, sum, st] = await Promise.all([
        api.getDayAttendance(date, { q: search.trim() || undefined, status: statusFilter }),
        api.getSummary(), api.listStudents(),
      ]);
      setDetail(day); setSummary(sum); setStudents(st);
    } catch (err) { setError((err as Error).message); }
  }, [date, search, statusFilter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(id);
  }, [load]);

  const handleOverride = async (e: FormEvent) => {
    e.preventDefault(); if (!editing) return;
    try { await api.overrideAttendance(editing.id, { status: overrideStatus, auditNote }); setEditing(null); setAuditNote(''); await load(); }
    catch (err) { setError((err as Error).message); }
  };
  const handleManual = async (e: FormEvent) => {
    e.preventDefault(); if (!manualStudentId) return;
    try { await api.manualMark({ date, studentId: Number(manualStudentId), status: manualStatus, auditNote: manualNote }); setShowManual(false); setManualNote(''); await load(); }
    catch (err) { setError((err as Error).message); }
  };

  return <div className="space-y-6">
    {error && <div className="flex justify-between rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"><span>{error}</span><button onClick={() => setError(null)}><X className="h-4 w-4" /></button></div>}
    {summary && <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <h2 className="mb-3 text-sm font-semibold">Recent Daily Summary</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {summary.byDate.slice(0, 5).map((d) => <div key={d.date} className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
          <p className="font-semibold text-slate-200">{d.date}</p>
          <p className="mt-1 text-emerald-300">Present {d.present}</p><p className="text-amber-300">Late {d.late}</p>
          <p className="text-sky-300">On Duty {d.onDuty}</p><p className="text-rose-300">Absent {d.absent}</p>
          <p className="text-violet-300">Excused {d.excused}</p>
        </div>)}
      </div>
    </section>}
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><label className="text-xs text-slate-400">Date</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" /></div>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-sm"><RefreshCw className="h-4 w-4" />Refresh</button>
          <button onClick={() => { setShowManual(true); if (students[0] && !manualStudentId) setManualStudentId(students[0].id); }} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm"><Plus className="h-4 w-4" />Manual Mark</button>
          <a href={api.exportCsvUrl({ date })} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-sm"><Download className="h-4 w-4" />Export</a>
        </div>
      </div>
      {detail && <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[['Present', detail.summary.present, 'text-emerald-300'], ['Late', detail.summary.late, 'text-amber-300'], ['Absent', detail.summary.absent, 'text-rose-300'], ['On Duty', detail.summary.onDuty, 'text-sky-300'], ['Active', detail.summary.totalActiveStudents, 'text-slate-200']].map(([n,v,c]) => <div key={String(n)} className="rounded-xl border border-slate-800 bg-slate-950 p-3"><p className="text-xs text-slate-400">{n}</p><p className={`text-xl font-bold ${c}`}>{v}</p></div>)}
      </div>}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student…" className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm" /></div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
          <option value="ALL">All Statuses</option><option>PRESENT</option><option>LATE</option><option>ABSENT</option><option>ON_DUTY</option><option>EXCUSED</option>
        </select>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-slate-800 text-xs uppercase text-slate-400"><tr><th className="py-2">Roll No</th><th>Student</th><th>Dept</th><th>Method</th><th>Status</th><th>Timestamp</th><th>Audit</th><th className="text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-800">
        {detail?.records.map((r) => <tr key={r.studentId}>
          <td className="py-2.5">{r.rollNo}</td><td>{r.studentName}</td><td>{r.department}</td><td>{r.id ? r.method : '—'}</td>
          <td><span className={`rounded border px-2 py-0.5 text-xs ${BADGES[r.status]}`}>{r.status.replace('_', ' ')}</span></td>
          <td>{r.markedAt ? new Date(r.markedAt).toLocaleTimeString() : '—'}</td><td>{r.auditNote ?? '—'}</td>
          <td className="text-right">{r.id > 0 && <button onClick={() => { setEditing(r); setOverrideStatus(r.status); }} className="inline-flex items-center gap-1 text-indigo-300"><Edit3 className="h-4 w-4" />Edit</button>}</td>
        </tr>)}
      </tbody></table></div>
    </section>
    {editing && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"><form onSubmit={handleOverride} className="w-full max-w-md space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5"><h3 className="font-semibold">Override Attendance</h3><select value={overrideStatus} onChange={(e) => setOverrideStatus(e.target.value as AttendanceStatus)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2">{['PRESENT','LATE','ABSENT','ON_DUTY','EXCUSED'].map(s => <option key={s}>{s}</option>)}</select><input value={auditNote} onChange={(e) => setAuditNote(e.target.value)} required minLength={3} placeholder="Audit note (minimum 3 characters)" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" /><div className="flex justify-end gap-2"><button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-700 px-3 py-2">Cancel</button><button type="submit" className="rounded-lg bg-indigo-600 px-3 py-2">Save</button></div></form></div>}
    {showManual && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"><form onSubmit={handleManual} className="w-full max-w-md space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5"><h3 className="font-semibold">Manual Mark — {date}</h3><select value={manualStudentId} onChange={(e) => setManualStudentId(Number(e.target.value))} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2">{students.map(s => <option key={s.id} value={s.id}>{s.rollNo} — {s.name}</option>)}</select><select value={manualStatus} onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2">{['PRESENT','LATE','ABSENT','ON_DUTY','EXCUSED'].map(s => <option key={s}>{s}</option>)}</select><input value={manualNote} onChange={(e) => setManualNote(e.target.value)} required minLength={3} placeholder="Audit note" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2" /><div className="flex justify-end gap-2"><button type="button" onClick={() => setShowManual(false)} className="rounded-lg border border-slate-700 px-3 py-2">Cancel</button><button type="submit" className="rounded-lg bg-indigo-600 px-3 py-2">Save</button></div></form></div>}
  </div>;
}
