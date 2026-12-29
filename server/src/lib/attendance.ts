export function computeAttendanceStatus(
  startsAtIso: string,
  graceMinutes: number,
  nowMs = Date.now()
): 'PRESENT' | 'LATE' {
  const startMs = Date.parse(startsAtIso);
  if (Number.isNaN(startMs)) return 'PRESENT';
  return nowMs <= startMs + graceMinutes * 60_000 ? 'PRESENT' : 'LATE';
}

/** Supports both plain codes and "<qr_token>|<session_nonce>" anti-proxy payloads. */
export function extractScanPayload(raw: string): { code: string; embeddedNonce?: string } {
  const trimmed = raw.trim();
  const sep = trimmed.indexOf('|');
  if (sep === -1) return { code: trimmed };
  const code = trimmed.slice(0, sep).trim();
  const embeddedNonce = trimmed.slice(sep + 1).trim();
  return { code, embeddedNonce: embeddedNonce || undefined };
}

export function isUniqueConstraintError(err: unknown): boolean {
  const msg = String(
    (err as { message?: string; cause?: { message?: string } })?.cause?.message ||
      (err as { message?: string })?.message ||
      ''
  );
  return msg.includes('UNIQUE constraint failed');
}
