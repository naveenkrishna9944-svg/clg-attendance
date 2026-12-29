import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LayoutDashboard, ScanLine, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { Course, SessionSummary } from '../types';

export function CoursesPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [courseForm, setCourseForm] = useState({ code: '', name: '', department: 'CSE', semester: 4 });
  const [sessionForm, setSessionForm] = useState({
    courseId: '' as number | '',
    sessionDate: new Date().toISOString().slice(0, 10),
    period: 'P1 (09:00)',
    graceMinutes: 10,
    requireNonce: false,
  });

  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([api.listCourses(), api.listSessions()]);
      setCourses(c);
      setSessions(s);
      if (c.length > 0) setSessionForm((f) => ({ ...f, courseId: f.courseId || c[0].id }));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddCourse = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createCourse(courseForm);
      setCourseForm({ code: '', name: '', department: 'CSE', semester: 4 });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionForm.courseId) return;
    setError(null);
    try {
      await api.createSession({
        courseId: Number(sessionForm.courseId),
        sessionDate: sessionForm.sessionDate,
        period: sessionForm.period,
        graceMinutes: sessionForm.graceMinutes,
        requireNonce: sessionForm.requireNonce,
      });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleNonce = async (s: SessionSummary) => {
    try {
      await api.updateSession(s.id, { requireNonce: !s.requireNonce });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
          <h2 className="text-base font-semibold">Courses</h2>
          <form onSubmit={handleAddCourse} className="grid gap-2.5 sm:grid-cols-2">
            <input
              value={courseForm.code}
              onChange={(e) => setCourseForm((f) => ({ ...f, code: e.target.value }))}
              placeholder="Code (e.g. CS403)"
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              value={courseForm.department}
              onChange={(e) => setCourseForm((f) => ({ ...f, department: e.target.value }))}
              placeholder="Department"
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              value={courseForm.name}
              onChange={(e) => setCourseForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Course name"
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm sm:col-span-2"
            />
            <input
              type="number"
              min={1}
              max={12}
              value={courseForm.semester}
              onChange={(e) => setCourseForm((f) => ({ ...f, semester: Number(e.target.value) }))}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Add Course
            </button>
          </form>

          <ul className="divide-y divide-slate-800/80 text-sm">
            {courses.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2.5">
                <div>
                  <span className="font-mono text-xs text-indigo-300">{c.code}</span>{' '}
                  <span className="font-medium text-slate-100">{c.name}</span>
                  <p className="text-xs text-slate-500">
                    {c.department} · Semester {c.semester}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm(`Delete course ${c.code} and its sessions?`)) return;
                    await api.deleteCourse(c.id);
                    await load();
                  }}
                  aria-label={`Delete ${c.code}`}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-4">
          <h2 className="text-base font-semibold">Create Class Session</h2>
          <form onSubmit={handleAddSession} className="grid gap-2.5 sm:grid-cols-2">
            <select
              value={sessionForm.courseId}
              onChange={(e) => setSessionForm((f) => ({ ...f, courseId: Number(e.target.value) }))}
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm sm:col-span-2"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={sessionForm.sessionDate}
              onChange={(e) => setSessionForm((f) => ({ ...f, sessionDate: e.target.value }))}
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              value={sessionForm.period}
              onChange={(e) => setSessionForm((f) => ({ ...f, period: e.target.value }))}
              placeholder="Period (e.g. P2 (10:00))"
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <div>
              <label className="mb-1 block text-xs text-slate-400">Grace Window (minutes)</label>
              <input
                type="number"
                min={0}
                max={180}
                value={sessionForm.graceMinutes}
                onChange={(e) => setSessionForm((f) => ({ ...f, graceMinutes: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={sessionForm.requireNonce}
                onChange={(e) => setSessionForm((f) => ({ ...f, requireNonce: e.target.checked }))}
                className="accent-indigo-500"
              />
              Require anti-proxy QR nonce
            </label>
            <button
              type="submit"
              disabled={courses.length === 0}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 sm:col-span-2 disabled:opacity-50"
            >
              Create Session (starts now)
            </button>
          </form>
        </section>
      </div>

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <h2 className="mb-3 text-base font-semibold">Class Sessions</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-3">Date / Period</th>
                <th className="py-2 pr-3">Course</th>
                <th className="py-2 pr-3">Grace</th>
                <th className="py-2 pr-3">Anti-Proxy</th>
                <th className="py-2 pr-3">Marked</th>
                <th className="py-2 text-right">Open</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {sessions.map((s) => (
                <tr key={s.id} className="hover:bg-slate-800/40">
                  <td className="py-2.5 pr-3 text-xs">
                    <div className="font-medium text-slate-100">{s.sessionDate}</div>
                    <div className="text-slate-400">{s.period}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="font-mono text-xs text-indigo-300">{s.courseCode}</span>{' '}
                    <span className="text-slate-200">{s.courseName}</span>
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-slate-400">{s.graceMinutes}m</td>
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => toggleNonce(s)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${
                        s.requireNonce
                          ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-200'
                          : 'border-slate-700 bg-slate-800 text-slate-400'
                      }`}
                    >
                      <ShieldCheck className="h-3 w-3" />
                      {s.requireNonce ? 'On' : 'Off'}
                    </button>
                  </td>
                  <td className="py-2.5 pr-3 text-xs">
                    <span className="text-emerald-300">{s.counts?.present ?? 0}P</span>{' '}
                    <span className="text-amber-300">{s.counts?.late ?? 0}L</span>
                  </td>
                  <td className="py-2.5 text-right whitespace-nowrap">
                    <Link
                      to={`/scan?session=${s.id}`}
                      className="mr-1.5 inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      <ScanLine className="h-3.5 w-3.5" />
                      Scan
                    </Link>
                    <Link
                      to={`/dashboard?session=${s.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                    >
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
