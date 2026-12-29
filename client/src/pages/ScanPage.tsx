import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Keyboard,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { api, DEFAULT_BARCODE_PREFIX, expandDeptBarcode } from '../api';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { playFeedback } from '../lib/feedback';
import type { Course, ScanResponse, SessionNonceResponse, SessionSummary } from '../types';

interface FeedItem {
  id: string;
  time: string;
  format: string;
  code: string;
  response: ScanResponse;
}

export function ScanPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessionId, setSessionId] = useState<number | ''>(() => {
    const raw = Number(searchParams.get('session'));
    return Number.isInteger(raw) && raw > 0 ? raw : '';
  });
  const [dateFilter, setDateFilter] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [manualCode, setManualCode] = useState('');
  const [lastResult, setLastResult] = useState<{ kind: 'success' | 'late' | 'duplicate' | 'error'; data: ScanResponse; code: string } | null>(null);
  const [flash, setFlash] = useState<'success' | 'late' | 'duplicate' | 'error' | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [nonceInfo, setNonceInfo] = useState<SessionNonceResponse | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [counts, setCounts] = useState({ present: 0, late: 0, totalActive: 0 });
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [quickCourseId, setQuickCourseId] = useState<number | ''>('');
  const [quickPeriod, setQuickPeriod] = useState('P1 (09:00)');
  const [quickGrace, setQuickGrace] = useState(10);
  const [quickRequireNonce, setQuickRequireNonce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const flashTimer = useRef<number | null>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [sList, cList] = await Promise.all([api.listSessions(), api.listCourses()]);
      setSessions(sList);
      setCourses(cList);
      if (cList.length > 0) setQuickCourseId((prev) => prev || cList[0].id);
      if (!sessionId && sList.length > 0) {
        setSessionId(sList[0].id);
      }
    } catch (err) {
      setPageError((err as Error).message);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === sessionId) ?? null,
    [sessions, sessionId]
  );

  const filteredSessions = useMemo(() => {
    if (!dateFilter) return sessions;
    const onDate = sessions.filter((s) => s.sessionDate === dateFilter);
    return onDate.length > 0 ? onDate : sessions;
  }, [sessions, dateFilter]);

  const refreshCounts = useCallback(async (id: number) => {
    try {
      const res = await api.getSessionAttendance(id);
      setCounts({
        present: res.summary.present,
        late: res.summary.late,
        totalActive: res.summary.totalActiveStudents,
      });
    } catch {
      // Ignore transient polling error.
    }
  }, []);

  useEffect(() => {
    if (!sessionId) return;
    setSearchParams({ session: String(sessionId) }, { replace: true });
    void refreshCounts(sessionId);
  }, [sessionId, setSearchParams, refreshCounts]);

  // Fetch & rotate session anti-proxy QR nonce when required.
  useEffect(() => {
    if (!activeSession?.requireNonce) {
      setNonceInfo(null);
      setSecondsLeft(0);
      return;
    }

    let cancelled = false;
    let pollId: number | undefined;

    const loadNonce = async () => {
      try {
        const info = await api.getSessionNonce(activeSession.id);
        if (cancelled) return;
        setNonceInfo(info);
        const msLeft = Math.max(1000, Date.parse(info.expiresAt) - Date.now());
        setSecondsLeft(Math.ceil(msLeft / 1000));
        pollId = window.setTimeout(loadNonce, msLeft + 150);
      } catch {
        if (!cancelled) pollId = window.setTimeout(loadNonce, 3000);
      }
    };

    void loadNonce();
    const tick = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => {
      cancelled = true;
      if (pollId) window.clearTimeout(pollId);
      window.clearInterval(tick);
    };
  }, [activeSession?.id, activeSession?.requireNonce]);

  const triggerFlash = (kind: 'success' | 'late' | 'duplicate' | 'error') => {
    setFlash(kind);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 900);
  };

  const submitCode = useCallback(
    async (rawText: string, formatName: string) => {
      if (!sessionId) return;
      const code = rawText.trim();
      if (!code) return;

      try {
        const { data } = await api.scan({
          sessionId,
          code,
          sessionNonce: activeSession?.requireNonce ? nonceInfo?.nonce : undefined,
        });

        let kind: 'success' | 'late' | 'duplicate' | 'error' = 'error';
        if (data.state === 'MARKED') {
          kind = data.record?.status === 'LATE' ? 'late' : 'success';
          void refreshCounts(sessionId);
        } else if (data.state === 'ALREADY_MARKED') {
          kind = 'duplicate';
        }

        playFeedback(kind);
        triggerFlash(kind);
        setLastResult({ kind, data, code });
        setFeed((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            time: new Date().toLocaleTimeString(),
            format: formatName,
            code,
            response: data,
          },
          ...prev.slice(0, 14),
        ]);
      } catch (err) {
        playFeedback('error');
        triggerFlash('error');
        setLastResult({
          kind: 'error',
          code,
          data: { state: 'UNKNOWN_CODE', error: (err as Error).message },
        });
      }
    },
    [sessionId, activeSession?.requireNonce, nonceInfo?.nonce, refreshCounts]
  );

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim() || !sessionId) return;
    setBusy(true);
    try {
      await submitCode(expandDeptBarcode(manualCode), 'MANUAL/HID');
      setManualCode('');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!quickCourseId) return;
    setBusy(true);
    try {
      const created = await api.createSession({
        courseId: Number(quickCourseId),
        sessionDate: dateFilter || new Date().toISOString().slice(0, 10),
        period: quickPeriod,
        graceMinutes: quickGrace,
        requireNonce: quickRequireNonce,
      });
      setSessions((prev) => [created, ...prev]);
      setSessionId(created.id);
      setShowQuickCreate(false);
    } catch (err) {
      setPageError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const resultBg =
    lastResult?.kind === 'success'
      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
      : lastResult?.kind === 'late'
        ? 'border-amber-500/60 bg-amber-500/15 text-amber-100'
        : lastResult?.kind === 'duplicate'
          ? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
          : 'border-rose-500/60 bg-rose-500/15 text-rose-100';

  return (
    <div className="space-y-6">
      {pageError && (
        <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {pageError}
        </div>
      )}

      {/* Session Selector Bar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">Date</label>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="min-w-[240px] flex-1">
            <label className="mb-1 block text-xs font-medium text-slate-400">Active Class Session</label>
            <select
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value ? Number(e.target.value) : '')}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">-- Select a session --</option>
              {filteredSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.courseCode} — {s.courseName} ({s.sessionDate} · {s.period})
                  {s.requireNonce ? ' [Anti-Proxy QR]' : ''}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowQuickCreate((v) => !v)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700"
          >
            {showQuickCreate ? 'Close' : '+ New Session'}
          </button>

          {activeSession && (
            <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-1.5 text-sm">
              <span className="text-emerald-400 font-semibold">{counts.present} Present</span>
              <span className="text-amber-400 font-semibold">{counts.late} Late</span>
              <span className="text-slate-400">/ {counts.totalActive} Active</span>
            </div>
          )}
        </div>

        {showQuickCreate && (
          <form onSubmit={handleQuickCreate} className="mt-4 grid gap-3 border-t border-slate-800 pt-4 sm:grid-cols-5">
            <select
              value={quickCourseId}
              onChange={(e) => setQuickCourseId(Number(e.target.value))}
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
              value={quickPeriod}
              onChange={(e) => setQuickPeriod(e.target.value)}
              placeholder="Period (e.g. P3)"
              required
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={0}
              max={180}
              value={quickGrace}
              onChange={(e) => setQuickGrace(Number(e.target.value))}
              placeholder="Grace min"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy || courses.length === 0}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Create &amp; Start
            </button>
            <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-5">
              <input
                type="checkbox"
                checked={quickRequireNonce}
                onChange={(e) => setQuickRequireNonce(e.target.checked)}
                className="accent-indigo-500"
              />
              Enable anti-proxy rotating session QR nonce (validates TTL on backend)
            </label>
          </form>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: Webcam Scanner + Manual/HID input */}
        <div className="space-y-4 lg:col-span-2">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <BarcodeScanner active={Boolean(sessionId)} onScan={submitCode} cooldownMs={3000} flash={flash} />
          </div>

          <form onSubmit={handleManualSubmit} className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-3">
            <Keyboard className="ml-1 h-5 w-5 shrink-0 text-slate-400" />
            <span className="shrink-0 rounded bg-slate-800 px-2 py-1 font-mono text-xs text-indigo-300">
              {DEFAULT_BARCODE_PREFIX}
            </span>
            <input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Type last 3 digits (e.g. 055) or full barcode / QR token…"
              disabled={!sessionId}
              className="flex-1 bg-transparent px-2 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!sessionId || busy || !manualCode.trim()}
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Submit
            </button>
          </form>

          {lastResult && (
            <div className={`flex items-start gap-3 rounded-2xl border p-4 ${resultBg}`}>
              {lastResult.kind === 'success' && <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" />}
              {lastResult.kind === 'late' && <Clock className="mt-0.5 h-6 w-6 shrink-0" />}
              {lastResult.kind === 'duplicate' && <AlertCircle className="mt-0.5 h-6 w-6 shrink-0" />}
              {lastResult.kind === 'error' && <XCircle className="mt-0.5 h-6 w-6 shrink-0" />}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold">
                    {lastResult.data.state === 'MARKED'
                      ? `${lastResult.data.record?.status} — ${lastResult.data.student?.name}`
                      : lastResult.data.state === 'ALREADY_MARKED'
                        ? `ALREADY MARKED — ${lastResult.data.student?.name}`
                        : lastResult.data.state.replace(/_/g, ' ')}
                  </span>
                  {lastResult.data.record?.method && (
                    <span className="rounded bg-black/25 px-2 py-0.5 text-xs font-mono">
                      {lastResult.data.record.method}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-sm opacity-90">
                  {lastResult.data.state === 'MARKED'
                    ? `${lastResult.data.student?.rollNo} · ${lastResult.data.student?.department} · ${new Date(
                        lastResult.data.record!.markedAt
                      ).toLocaleTimeString()}`
                    : lastResult.data.state === 'ALREADY_MARKED' && lastResult.data.existing
                      ? `Previously recorded as ${lastResult.data.existing.status} via ${lastResult.data.existing.method} at ${new Date(
                          lastResult.data.existing.markedAt
                        ).toLocaleTimeString()}.`
                      : lastResult.data.error}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Right: Anti-Proxy Session QR + Recent Feed */}
        <div className="space-y-4">
          {activeSession?.requireNonce && nonceInfo && (
            <div className="rounded-2xl border border-indigo-500/40 bg-slate-900 p-4 text-center">
              <div className="mb-2 flex items-center justify-center gap-1.5 text-sm font-semibold text-indigo-300">
                <ShieldCheck className="h-4 w-4" />
                Anti-Proxy Rotating Session QR
              </div>
              <div
                className="mx-auto inline-block rounded-xl bg-white p-2"
                dangerouslySetInnerHTML={{ __html: nonceInfo.qrSvg }}
              />
              <p className="mt-2 font-mono text-[10px] text-slate-400 break-all">{nonceInfo.nonce}</p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-indigo-500 transition-all duration-1000"
                  style={{ width: `${Math.min(100, (secondsLeft / nonceInfo.ttlSeconds) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-slate-400">Rotates in {secondsLeft}s</p>
            </div>
          )}

          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-200">
                <UserCheck className="h-4 w-4 text-indigo-400" />
                Recent Scans
              </h2>
              <span className="text-xs text-slate-500">3s cooldown/code</span>
            </div>
            {feed.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                Scan a student ID barcode or QR badge to see live entries here.
              </p>
            ) : (
              <ul className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {feed.map((item) => {
                  const statusColor =
                    item.response.state === 'MARKED'
                      ? item.response.record?.status === 'LATE'
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                      : item.response.state === 'ALREADY_MARKED'
                        ? 'text-sky-300'
                        : 'text-rose-300';
                  return (
                    <li
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-100 truncate">
                          {item.response.student?.name ?? item.code}
                        </span>
                        <span className={`font-semibold shrink-0 ${statusColor}`}>
                          {item.response.state === 'MARKED'
                            ? item.response.record?.status
                            : item.response.state === 'ALREADY_MARKED'
                              ? 'DUP'
                              : 'ERR'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-slate-500">
                        <span className="font-mono">{item.response.record?.method ?? item.format}</span>
                        <span>{item.time}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
