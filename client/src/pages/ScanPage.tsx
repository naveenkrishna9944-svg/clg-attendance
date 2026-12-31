import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Keyboard, XCircle } from 'lucide-react';
import { api, DEFAULT_BARCODE_PREFIX, expandDeptBarcode } from '../api';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { playFeedback } from '../lib/feedback';
import type { ScanResponse } from '../types';

export function ScanPage() {
  const [manualCode, setManualCode] = useState('');
  const [lastResult, setLastResult] = useState<{ kind: 'success' | 'late' | 'duplicate' | 'error'; data: ScanResponse; code: string } | null>(null);
  const [flash, setFlash] = useState<'success' | 'late' | 'duplicate' | 'error' | null>(null);
  const [counts, setCounts] = useState({ present: 0, late: 0, onDuty: 0, absent: 0, total: 0 });
  const timer = useRef<number | null>(null);
  const today = (() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  })();

  const refresh = useCallback(async () => {
    try {
      const data = await api.getDayAttendance(today);
      setCounts({ present: data.summary.present, late: data.summary.late, onDuty: data.summary.onDuty, absent: data.summary.absent, total: data.summary.totalActiveStudents });
    } catch { /* transient polling error */ }
  }, [today]);

  useEffect(() => { void refresh(); const id = window.setInterval(() => void refresh(), 5000); return () => window.clearInterval(id); }, [refresh]);

  const submitCode = useCallback(async (rawText: string, formatName: string) => {
    const code = rawText.trim();
    if (!code) return;
    try {
      const { data } = await api.scan({ code });
      let kind: 'success' | 'late' | 'duplicate' | 'error' = 'error';
      if (data.state === 'MARKED') kind = data.record?.status === 'LATE' ? 'late' : 'success';
      else if (data.state === 'ALREADY_MARKED') kind = 'duplicate';
      playFeedback(kind); setFlash(kind);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setFlash(null), 900);
      setLastResult({ kind, data, code }); await refresh();
    } catch (err) {
      playFeedback('error'); setLastResult({ kind: 'error', code, data: { state: 'UNKNOWN_CODE', error: (err as Error).message } });
    }
  }, [refresh]);

  const handleManual = async (e: FormEvent) => {
    e.preventDefault(); if (!manualCode.trim()) return;
    await submitCode(expandDeptBarcode(manualCode), 'MANUAL/HID'); setManualCode('');
  };

  const resultBg = lastResult?.kind === 'success' ? 'border-emerald-500/60 bg-emerald-500/15' :
    lastResult?.kind === 'late' ? 'border-amber-500/60 bg-amber-500/15' :
    lastResult?.kind === 'duplicate' ? 'border-sky-500/60 bg-sky-500/15' : 'border-rose-500/60 bg-rose-500/15';

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Daily Attendance Kiosk</h2><p className="text-xs text-slate-400">One attendance per student per day · 9:00 AM–4:30 PM</p></div>
          <div className="flex flex-wrap gap-2 text-sm">
            <span className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-emerald-300">{counts.present} Present</span>
            <span className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-amber-300">{counts.late} Late</span>
            <span className="rounded-lg bg-sky-500/15 px-3 py-1.5 text-sky-300">{counts.onDuty} On Duty</span>
            <span className="rounded-lg bg-rose-500/15 px-3 py-1.5 text-rose-300">{counts.absent} Absent</span>
            <span className="text-slate-400">/ {counts.total} Active</span>
          </div>
        </div>
      </section>
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><BarcodeScanner active onScan={submitCode} cooldownMs={3000} flash={flash} /></div>
      <form onSubmit={handleManual} className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-3">
        <Keyboard className="h-5 w-5 text-slate-400" /><span className="rounded bg-slate-800 px-2 py-1 font-mono text-xs text-indigo-300">{DEFAULT_BARCODE_PREFIX}</span>
        <input value={manualCode} onChange={(e) => setManualCode(e.target.value)} placeholder="Type last 3 digits or full barcode / QR token…" className="flex-1 bg-transparent px-2 py-1.5 text-sm focus:outline-none" />
        <button type="submit" disabled={!manualCode.trim()} className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">Submit</button>
      </form>
      {lastResult && <div className={`flex gap-3 rounded-2xl border p-4 ${resultBg}`}>
        {lastResult.kind === 'success' ? <CheckCircle2 /> : lastResult.kind === 'late' ? <Clock /> : lastResult.kind === 'duplicate' ? <AlertCircle /> : <XCircle />}
        <div><p className="font-bold">{lastResult.data.state === 'MARKED' ? `${lastResult.data.record?.status} — ${lastResult.data.student?.name}` : lastResult.data.state.replace(/_/g, ' ')}</p>
        <p className="text-sm opacity-90">{lastResult.data.error ?? (lastResult.data.student ? `${lastResult.data.student.rollNo} · ${lastResult.data.student.department}` : '')}</p></div>
      </div>}
    </div>
  );
}
