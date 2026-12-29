let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === 'suspended') void audioCtx.resume();
  return audioCtx;
}

function tone(freq: number, durationMs: number, delayMs = 0, type: OscillatorType = 'sine', gain = 0.08) {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const start = ctx.currentTime + delayMs / 1000;
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
  osc.connect(amp).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationMs / 1000 + 0.02);
}

export function playFeedback(kind: 'success' | 'late' | 'duplicate' | 'error') {
  if (kind === 'success') {
    tone(880, 90, 0);
    tone(1175, 130, 90);
  } else if (kind === 'late') {
    tone(660, 120, 0);
    tone(554, 160, 130);
  } else if (kind === 'duplicate') {
    tone(440, 100, 0, 'triangle');
    tone(440, 120, 140, 'triangle');
  } else {
    tone(220, 260, 0, 'sawtooth', 0.06);
  }
}
