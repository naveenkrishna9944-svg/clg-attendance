import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../app.js';
import { createDb, runMigrations } from '../db/index.js';
import { generateSessionNonce } from '../lib/tokens.js';
import { csvEscape, parseCsv } from '../lib/csv.js';

let server: Server;
let baseUrl: string;
let closeDb: () => void;

async function jsonFetch(urlPath: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  process.env.QR_SECRET = 'test-secret-key-for-attendance-tests';
  process.env.SESSION_NONCE_TTL_SECONDS = '30';
  const { db, client } = await createDb('file::memory:');
  closeDb = () => client.close();
  await runMigrations(db);

  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
});

describe('Attendance API integration tests', () => {
  let courseId: number;
  let sessionId: number;
  let lateSessionId: number;
  let nonceSessionId: number;
  let studentA: { id: number; barcodeValue: string; qrToken: string };
  let studentB: { id: number; barcodeValue: string; qrToken: string };

  it('creates course, sessions, and students via API and CSV import', async () => {
    const cRes = await jsonFetch('/api/courses', {
      method: 'POST',
      body: JSON.stringify({ code: 'CS101', name: 'Intro CS', department: 'CSE', semester: 1 }),
    });
    assert.equal(cRes.status, 201);
    courseId = cRes.body.id;

    const s1 = await jsonFetch('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        sessionDate: '2026-12-29',
        period: 'P1',
        startsAt: new Date(Date.now() - 2 * 60_000).toISOString(),
        graceMinutes: 15,
        requireNonce: false,
      }),
    });
    assert.equal(s1.status, 201);
    sessionId = s1.body.id;

    const sLate = await jsonFetch('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        sessionDate: '2026-12-29',
        period: 'P2',
        startsAt: new Date(Date.now() - 45 * 60_000).toISOString(),
        graceMinutes: 10,
        requireNonce: false,
      }),
    });
    lateSessionId = sLate.body.id;

    const sNonce = await jsonFetch('/api/sessions', {
      method: 'POST',
      body: JSON.stringify({
        courseId,
        sessionDate: '2026-12-29',
        period: 'P3',
        graceMinutes: 10,
        requireNonce: true,
      }),
    });
    nonceSessionId = sNonce.body.id;

    const stA = await jsonFetch('/api/students', {
      method: 'POST',
      body: JSON.stringify({
        rollNo: 'R001',
        name: 'Alice',
        department: 'CSE',
        semester: 1,
        barcodeValue: '8901000000012',
      }),
    });
    assert.equal(stA.status, 201);
    assert.ok(stA.body.qrToken.startsWith('stu.'));
    studentA = stA.body;

    const stB = await jsonFetch('/api/students', {
      method: 'POST',
      body: JSON.stringify({
        rollNo: 'R002',
        name: 'Bob',
        department: 'CSE',
        semester: 1,
        barcodeValue: 'R002-CARD',
      }),
    });
    assert.equal(stB.status, 201);
    studentB = stB.body;

    const imp = await jsonFetch('/api/students/import', {
      method: 'POST',
      body: JSON.stringify({
        csv: 'roll_no,name,department,semester,barcode_value\nR003,"Charlie, Jr",ECE,2,BC003\nR001,Dup,CSE,1,DUP1',
      }),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.body.imported, 1);
    assert.equal(imp.body.skipped, 1);
  });

  it('marks attendance via 1D barcode and prevents duplicates', async () => {
    const first = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId, code: studentA.barcodeValue }),
    });
    assert.equal(first.status, 201);
    assert.equal(first.body.state, 'MARKED');
    assert.equal(first.body.record.method, 'BARCODE');
    assert.equal(first.body.record.status, 'PRESENT');

    // Re-scanning barcode OR scanning the same student's QR token must return ALREADY_MARKED
    const dup = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId, code: studentA.qrToken }),
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.state, 'ALREADY_MARKED');
    assert.ok(dup.body.existing.markedAt);
  });

  it('marks attendance via signed QR token and flags LATE after grace window', async () => {
    const qrScan = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId, code: studentB.qrToken }),
    });
    assert.equal(qrScan.status, 201);
    assert.equal(qrScan.body.record.method, 'QR');
    assert.equal(qrScan.body.record.status, 'PRESENT');

    const lateScan = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId: lateSessionId, code: studentA.barcodeValue }),
    });
    assert.equal(lateScan.status, 201);
    assert.equal(lateScan.body.record.status, 'LATE');
  });

  it('rejects unknown and inactive student codes', async () => {
    const unknown = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId, code: 'NO-SUCH-CODE' }),
    });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.state, 'UNKNOWN_CODE');

    const inactive = await jsonFetch('/api/students', {
      method: 'POST',
      body: JSON.stringify({
        rollNo: 'R099',
        name: 'Inactive Student',
        department: 'CSE',
        semester: 1,
        active: false,
      }),
    });
    const blocked = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId, code: inactive.body.barcodeValue }),
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.state, 'INACTIVE_STUDENT');
  });

  it('enforces rotating anti-proxy session nonce TTL', async () => {
    const missing = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({ sessionId: nonceSessionId, code: studentA.qrToken }),
    });
    assert.equal(missing.status, 403);
    assert.equal(missing.body.state, 'INVALID_NONCE');

    const expired = generateSessionNonce(nonceSessionId, 30, Date.now() - 120_000);
    const rej = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: nonceSessionId,
        code: `${studentA.qrToken}|${expired.nonce}`,
      }),
    });
    assert.equal(rej.status, 403);
    assert.equal(rej.body.state, 'INVALID_NONCE');

    const live = await jsonFetch(`/api/sessions/${nonceSessionId}/qr-nonce`);
    assert.equal(live.status, 200);
    const ok = await jsonFetch('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify({
        sessionId: nonceSessionId,
        code: studentA.qrToken,
        sessionNonce: live.body.nonce,
      }),
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.state, 'MARKED');
  });

  it('requires audit note on manual override and neutralizes CSV formulas', async () => {
    const att = await jsonFetch(`/api/sessions/${sessionId}/attendance`);
    assert.equal(att.status, 200);
    const logId = att.body.records[0].id;

    const bad = await jsonFetch(`/api/attendance/${logId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'EXCUSED', auditNote: 'x' }),
    });
    assert.equal(bad.status, 400);

    const good = await jsonFetch(`/api/attendance/${logId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'EXCUSED', auditNote: 'Medical certificate verified' }),
    });
    assert.equal(good.status, 200);
    assert.equal(good.body.method, 'MANUAL');

    const csvRes = await fetch(`${baseUrl}/api/attendance/export.csv?sessionId=${sessionId}`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('Medical certificate verified'));
    assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.deepEqual(parseCsv('a,"b,c"\r\n1,"d""e"'), [
      ['a', 'b,c'],
      ['1', 'd"e'],
    ]);
  });

  it('serves built frontend SPA routes and JSON 404 for unknown API paths', async () => {
    const api404 = await jsonFetch('/api/does-not-exist');
    assert.equal(api404.status, 404);
    assert.equal(api404.body.error, 'API route not found');

    const spaRes = await fetch(`${baseUrl}/scan`, { headers: { Accept: 'text/html' } });
    assert.equal(spaRes.status, 200);
    assert.match(spaRes.headers.get('content-type') || '', /text\/html/);
    const html = await spaRes.text();
    assert.ok(html.includes('id="root"'));
  });
});
