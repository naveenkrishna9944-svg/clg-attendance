import { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { Download, Printer, RefreshCw, X } from 'lucide-react';
import type { Student } from '../types';
import { api } from '../api';

interface QrCardModalProps {
  student: Student;
  onClose: () => void;
  onUpdated: (student: Student) => void;
}

export function QrCardModal({ student, onClose, onUpdated }: QrCardModalProps) {
  const barcodeRef = useRef<SVGSVGElement | null>(null);
  const [rotating, setRotating] = useState(false);

  useEffect(() => {
    if (!barcodeRef.current) return;
    try {
      JsBarcode(barcodeRef.current, student.barcodeValue, {
        format: 'CODE128',
        width: 2,
        height: 54,
        displayValue: true,
        fontSize: 13,
        margin: 8,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      // Invalid barcode characters fall back gracefully to text display.
    }
  }, [student.barcodeValue]);

  const handleRegenerate = async () => {
    setRotating(true);
    try {
      const updated = await api.regenerateQr(student.id);
      onUpdated(updated);
    } finally {
      setRotating(false);
    }
  };

  const qrUrl = `/api/students/${student.id}/qr?t=${encodeURIComponent(student.qrToken)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <div className="no-print mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Student ID Credentials</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="print-only-card rounded-xl bg-white p-5 text-center text-slate-900">
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
            CampusScan Student ID
          </p>
          <h3 className="mt-1 text-xl font-bold">{student.name}</h3>
          <p className="text-sm text-slate-600">
            {student.rollNo} · {student.department} · Sem {student.semester}
          </p>

          <div className="mt-4 flex justify-center">
            <img src={qrUrl} alt={`QR code for ${student.name}`} className="h-44 w-44 rounded border border-slate-200" />
          </div>
          <p className="mt-1 font-mono text-[10px] text-slate-500 break-all">{student.qrToken}</p>

          <div className="mt-4 flex justify-center border-t border-slate-200 pt-3">
            <svg ref={barcodeRef} aria-label={`Barcode ${student.barcodeValue}`} />
          </div>
        </div>

        <div className="no-print mt-4 flex flex-wrap gap-2">
          <a
            href={`/api/students/${student.id}/qr?format=png&download=1`}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            <Download className="h-4 w-4" />
            PNG
          </a>
          <a
            href={`/api/students/${student.id}/qr?format=svg&download=1`}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700"
          >
            <Download className="h-4 w-4" />
            SVG
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={rotating}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-600/60 bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${rotating ? 'animate-spin' : ''}`} />
            Regenerate Signed QR Token (invalidates old card)
          </button>
        </div>
      </div>
    </div>
  );
}
