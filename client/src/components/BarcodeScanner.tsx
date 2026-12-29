import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from '@zxing/library';
import {
  Camera,
  CameraOff,
  FlipHorizontal2,
  ImageUp,
  Pause,
  Play,
  ShieldAlert,
  Zap,
  ZapOff,
} from 'lucide-react';

interface BarcodeScannerProps {
  active: boolean;
  onScan: (rawText: string, formatName: string) => void;
  cooldownMs?: number;
  flash?: 'success' | 'late' | 'duplicate' | 'error' | null;
}

const SUPPORTED_FORMATS = [
  BarcodeFormat.QR_CODE,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
];

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string; format: string }>>;
}

function getNativeDetector(): NativeBarcodeDetector | null {
  const Ctor = (window as unknown as {
    BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector;
  }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({
      // Omit codabar/itf to avoid false partial reads like "CCC" on blurred 1D bars.
      formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'],
    });
  } catch {
    return null;
  }
}

function isLocalOrHttps(): boolean {
  if (typeof window === 'undefined') return true;
  return (
    window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  );
}

function tryDecodeCanvas(
  reader: MultiFormatReader,
  canvas: HTMLCanvasElement,
  useGlobalHistogram: boolean
): { text: string; format: string } | null {
  try {
    const source = new HTMLCanvasElementLuminanceSource(canvas);
    const binarizer = useGlobalHistogram ? new GlobalHistogramBinarizer(source) : new HybridBinarizer(source);
    const result = reader.decodeWithState(new BinaryBitmap(binarizer));
    const text = result.getText().trim();
    if (!text) return null;
    return { text, format: BarcodeFormat[result.getBarcodeFormat()] || 'UNKNOWN' };
  } catch {
    return null;
  } finally {
    reader.reset();
  }
}

export function BarcodeScanner({ active, onScan, cooldownMs = 3000, flash }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cooldownRef = useRef<Map<string, number>>(new Map());
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [paused, setPaused] = useState(false);
  const [mirrored, setMirrored] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    trackRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const videos = list.filter((d) => d.kind === 'videoinput');
      setDevices(videos);
      if (videos.length > 0 && !selectedDeviceId) {
        const rear = videos.find((d) => /back|rear|environment/i.test(d.label));
        setSelectedDeviceId((rear ?? videos[0]).deviceId);
      }
    } catch {
      // Ignore enumerate failure before permission prompt.
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    if (!active || paused) {
      stopStream();
      return;
    }

    if (!isLocalOrHttps()) {
      setError(
        'Camera access requires HTTPS or localhost. Open this page via https:// or http://localhost:4000.'
      );
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support webcam scanning (MediaDevices API unavailable).');
      return;
    }

    let cancelled = false;
    let timerId: number | undefined;
    let busy = false;
    setError(null);
    setStarting(true);

    const videoEl = videoRef.current;
    if (!videoEl) {
      setStarting(false);
      return;
    }

    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS);
    hints.set(DecodeHintType.TRY_HARDER, true);

    const reader = new MultiFormatReader();
    reader.setHints(hints);
    const nativeDetector = getNativeDetector();
    const cropCanvas = document.createElement('canvas');
    const fullCanvas = document.createElement('canvas');

    const emitHit = (text: string, fmt: string) => {
      const now = Date.now();
      const last = cooldownRef.current.get(text) ?? 0;
      if (now - last < cooldownMs) return;
      cooldownRef.current.set(text, now);
      onScanRef.current(text, fmt);
    };

    const scanFrame = async () => {
      if (cancelled || busy || videoEl.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;
      if (!vw || !vh) return;
      busy = true;

      try {
        // 1. Try native hardware-accelerated BarcodeDetector first when available.
        if (nativeDetector) {
          try {
            const hits = await nativeDetector.detect(videoEl);
            if (hits.length > 0 && hits[0].rawValue.trim()) {
              emitHit(hits[0].rawValue.trim(), hits[0].format.toUpperCase());
              return;
            }
          } catch {
            // Fall through to ZXing passes.
          }
        }

        // 2. Center viewfinder crop (unfiltered first to preserve sub-pixel bar edges, then mild contrast).
        const cw = Math.round(vw * 0.72);
        const ch = Math.round(vh * 0.48);
        const sx = Math.round((vw - cw) / 2);
        const sy = Math.round((vh - ch) / 2);
        cropCanvas.width = cw;
        cropCanvas.height = ch;
        const cCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
        if (cCtx) {
          cCtx.filter = 'none';
          cCtx.drawImage(videoEl, sx, sy, cw, ch, 0, 0, cw, ch);
          const rawCropHit = tryDecodeCanvas(reader, cropCanvas, true);
          if (rawCropHit) {
            emitHit(rawCropHit.text, rawCropHit.format);
            return;
          }

          cCtx.filter = 'grayscale(1) contrast(1.4)';
          cCtx.drawImage(videoEl, sx, sy, cw, ch, 0, 0, cw, ch);
          const cropHit = tryDecodeCanvas(reader, cropCanvas, true);
          if (cropHit) {
            emitHit(cropHit.text, cropHit.format);
            return;
          }

          // 3. Flipped crop handles webcams that deliver horizontally mirrored frames.
          cCtx.save();
          cCtx.clearRect(0, 0, cw, ch);
          cCtx.translate(cw, 0);
          cCtx.scale(-1, 1);
          cCtx.drawImage(videoEl, sx, sy, cw, ch, 0, 0, cw, ch);
          cCtx.restore();
          const flipHit = tryDecodeCanvas(reader, cropCanvas, true);
          if (flipHit) {
            emitHit(flipHit.text, flipHit.format);
            return;
          }

          // 3b. Tight 2x upscaled crop for cards held farther back at a fixed-focus webcam's sharp range.
          const tw = Math.round(vw * 0.48);
          const th = Math.round(vh * 0.30);
          const tx = Math.round((vw - tw) / 2);
          const ty = Math.round((vh - th) / 2);
          cropCanvas.width = tw * 2;
          cropCanvas.height = th * 2;
          cCtx.filter = 'none';
          cCtx.imageSmoothingEnabled = true;
          cCtx.drawImage(videoEl, tx, ty, tw, th, 0, 0, tw * 2, th * 2);
          const tightHit = tryDecodeCanvas(reader, cropCanvas, true);
          if (tightHit) {
            emitHit(tightHit.text, tightHit.format);
            return;
          }
        }

        // 4. Full frame HybridBinarizer (best for QR codes anywhere in the frame).
        const scale = Math.min(1, 960 / vw);
        fullCanvas.width = Math.round(vw * scale);
        fullCanvas.height = Math.round(vh * scale);
        const fCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
        if (fCtx) {
          fCtx.drawImage(videoEl, 0, 0, fullCanvas.width, fullCanvas.height);
          const fullHit = tryDecodeCanvas(reader, fullCanvas, false);
          if (fullHit) {
            emitHit(fullHit.text, fullHit.format);
          }
        }
      } finally {
        busy = false;
      }
    };

    const constraints: MediaStreamConstraints = {
      audio: false,
      video: selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    };

    navigator.mediaDevices
      .getUserMedia(constraints)
      .then(async (stream) => {
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        videoEl.srcObject = stream;
        await videoEl.play();
        setStarting(false);

        const track = stream.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean;
            focusMode?: string[];
          };
          setTorchSupported(Boolean(caps.torch));
          if (caps.focusMode?.includes('continuous')) {
            track
              .applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              })
              .catch(() => {});
          }
        }
        await refreshDevices();
        timerId = window.setInterval(() => void scanFrame(), 120);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStarting(false);
        const name = (err as { name?: string })?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('Camera permission denied. Allow webcam access in your browser site settings and retry.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setError('No camera detected on this device. Connect a webcam or use the manual entry box below.');
        } else if (name === 'NotReadableError' || name === 'TrackStartError') {
          setError('Camera is already in use by another app or tab. Close it and click Resume.');
        } else {
          setError(`Unable to start camera: ${(err as Error)?.message || 'Unknown error'}`);
        }
      });

    return () => {
      cancelled = true;
      if (timerId) window.clearInterval(timerId);
      stopStream();
    };
  }, [active, paused, selectedDeviceId, cooldownMs, stopStream, refreshDevices]);

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handlePhotoScan = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoNote(null);

    try {
      const bitmap = await createImageBitmap(file);
      const nativeDetector = getNativeDetector();
      if (nativeDetector) {
        try {
          const hits = await nativeDetector.detect(bitmap);
          if (hits.length > 0 && hits[0].rawValue.trim()) {
            onScanRef.current(hits[0].rawValue.trim(), hits[0].format.toUpperCase());
            return;
          }
        } catch {
          // Fall through to ZXing passes.
        }
      }

      const hints = new Map();
      hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS);
      hints.set(DecodeHintType.TRY_HARDER, true);
      const reader = new MultiFormatReader();
      reader.setHints(hints);

      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const direct = tryDecodeCanvas(reader, canvas, false) ?? tryDecodeCanvas(reader, canvas, true);
      if (direct) {
        onScanRef.current(direct.text, direct.format);
        return;
      }

      ctx.filter = 'grayscale(1) contrast(1.9)';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const boosted = tryDecodeCanvas(reader, canvas, true) ?? tryDecodeCanvas(reader, canvas, false);
      if (boosted) {
        onScanRef.current(boosted.text, boosted.format);
        return;
      }

      setPhotoNote('No readable barcode or QR found in that photo. Crop tightly around the code and avoid glare.');
    } catch {
      setPhotoNote('Could not read that image file.');
    }
  };

  const borderClass =
    flash === 'success'
      ? 'ring-4 ring-emerald-500'
      : flash === 'late'
        ? 'ring-4 ring-amber-500'
        : flash === 'duplicate'
          ? 'ring-4 ring-sky-400'
          : flash === 'error'
            ? 'ring-4 ring-rose-500'
            : 'ring-1 ring-slate-700';

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-2xl bg-black transition-all duration-150 ${borderClass}`}>
        <video
          ref={videoRef}
          className={`aspect-video w-full object-cover ${mirrored ? '-scale-x-100' : ''}`}
          muted
          playsInline
        />

        {active && !paused && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative h-48 w-72 rounded-xl border-2 border-indigo-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)] sm:w-80">
              <div className="animate-scanline absolute inset-x-2 top-2 h-0.5 bg-indigo-400 shadow-[0_0_12px_rgba(129,140,248,0.9)]" />
              <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900/85 px-3 py-0.5 text-xs text-slate-200">
                Align 1D Barcode or QR Code
              </span>
            </div>
          </div>
        )}

        {(starting || paused || !active || error) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center">
            {error ? (
              <>
                <ShieldAlert className="mb-3 h-10 w-10 text-rose-400" />
                <p className="max-w-md text-sm font-medium text-rose-200">{error}</p>
              </>
            ) : !active ? (
              <>
                <Camera className="mb-3 h-10 w-10 text-slate-500" />
                <p className="text-sm text-slate-300">Select a class session to start scanning.</p>
              </>
            ) : paused ? (
              <>
                <CameraOff className="mb-3 h-10 w-10 text-amber-400" />
                <p className="text-sm text-slate-300">Scanner paused.</p>
              </>
            ) : (
              <p className="text-sm text-slate-300">Starting webcam…</p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Camera className="h-4 w-4 shrink-0 text-slate-400" />
          <select
            aria-label="Select camera"
            value={selectedDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            className="w-full max-w-xs truncate rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
          >
            {devices.length === 0 ? (
              <option value="">Default camera</option>
            ) : (
              devices.map((d, i) => (
                <option key={d.deviceId || i} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            disabled={!active}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-50"
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            {paused ? 'Resume' : 'Pause'}
          </button>

          <button
            type="button"
            onClick={() => setMirrored((m) => !m)}
            aria-pressed={mirrored}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium ${
              mirrored
                ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                : 'border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800'
            }`}
          >
            <FlipHorizontal2 className="h-4 w-4" />
            Mirror
          </button>

          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-pressed={torchOn}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium ${
                torchOn
                  ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800'
              }`}
            >
              {torchOn ? <ZapOff className="h-4 w-4" /> : <Zap className="h-4 w-4" />}
              Torch
            </button>
          )}

          <label
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-500/15 px-3 py-1.5 text-sm font-medium text-indigo-200 hover:bg-indigo-500/25 ${
              !active ? 'pointer-events-none opacity-50' : ''
            }`}
          >
            <ImageUp className="h-4 w-4" />
            Scan Photo
            <input type="file" accept="image/*" capture="environment" onChange={handlePhotoScan} className="hidden" disabled={!active} />
          </label>
        </div>
      </div>

      {photoNote && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {photoNote}
        </p>
      )}

      <p className="text-xs text-slate-400">
        Fixed-focus webcam? Hold the card farther back (35–50 cm) where it looks sharp, tilt slightly off the glare, or use <strong className="text-slate-200">Scan Photo</strong>.
      </p>
    </div>
  );
}
