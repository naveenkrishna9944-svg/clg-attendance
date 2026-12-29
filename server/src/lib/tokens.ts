import crypto from 'node:crypto';

// shortcut: falls back to a dev secret when QR_SECRET is unset; require QR_SECRET in production deployments.
const DEFAULT_SECRET = 'dev-only-attendance-qr-secret-change-me';

export function getQrSecret(): string {
  return process.env.QR_SECRET || DEFAULT_SECRET;
}

export function getNonceTtlSeconds(): number {
  const parsed = Number(process.env.SESSION_NONCE_TTL_SECONDS || 30);
  return Number.isFinite(parsed) && parsed >= 5 ? Math.floor(parsed) : 30;
}

function hmacHex(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex').slice(0, 16);
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function generateStudentQrToken(secret = getQrSecret()): string {
  const id = crypto.randomUUID().replace(/-/g, '');
  const sig = hmacHex(`stu.${id}`, secret);
  return `stu.${id}.${sig}`;
}

export function verifyStudentQrToken(token: string, secret = getQrSecret()): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'stu' || !parts[1] || !parts[2]) return false;
  const expected = hmacHex(`stu.${parts[1]}`, secret);
  return safeEqualHex(parts[2], expected);
}

export function generateSessionNonce(
  sessionId: number,
  ttlSeconds = getNonceTtlSeconds(),
  nowMs = Date.now(),
  secret = getQrSecret()
): { nonce: string; expiresAt: string; ttlSeconds: number } {
  const bucket = Math.floor(nowMs / 1000 / ttlSeconds);
  const body = `ses.${sessionId}.${bucket}`;
  const sig = hmacHex(body, secret);
  const expiresAtMs = (bucket + 1) * ttlSeconds * 1000;
  return {
    nonce: `${body}.${sig}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    ttlSeconds,
  };
}

export function verifySessionNonce(
  sessionId: number,
  nonce: string,
  ttlSeconds = getNonceTtlSeconds(),
  nowMs = Date.now(),
  secret = getQrSecret()
): boolean {
  const parts = nonce.split('.');
  if (parts.length !== 4 || parts[0] !== 'ses') return false;
  if (Number(parts[1]) !== sessionId) return false;
  const bucket = Number(parts[2]);
  if (!Number.isInteger(bucket)) return false;

  const currentBucket = Math.floor(nowMs / 1000 / ttlSeconds);
  // Allow current and previous bucket so scans right at a rotation tick still pass.
  if (bucket !== currentBucket && bucket !== currentBucket - 1) return false;

  const expected = hmacHex(`ses.${sessionId}.${bucket}`, secret);
  return safeEqualHex(parts[3], expected);
}
