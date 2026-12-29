# CampusScan — College Student Attendance System

Full-stack attendance system supporting real-time webcam scanning of **1D ID card barcodes** (Code128, Code39, EAN-13, EAN-8) and **HMAC-signed unique QR codes** (with optional rotating anti-proxy session nonces).

## Architecture

- **`server/`**: Express 5 + TypeScript + Zod + Drizzle ORM (SQLite via `@libsql/client`, zero native compilation required)
- **`client/`**: React 19 (Vite) + TypeScript + Tailwind CSS v4 + `@zxing/browser` + `jsbarcode`

```
├── .env.example
├── server/
│   ├── drizzle/                  # SQL migrations
│   └── src/
│       ├── db/                   # schema.ts, index.ts, migrate.ts, seed.ts
│       ├── lib/                  # tokens.ts (HMAC QR & nonce), csv.ts, attendance.ts
│       ├── routes/               # students, courses, sessions, attendance
│       ├── app.ts / index.ts
│       └── __tests__/api.test.ts # Integration tests (node:test)
└── client/
    └── src/
        ├── components/           # Layout, BarcodeScanner, QrCardModal
        ├── lib/feedback.ts       # Web Audio scan tones
        └── pages/                # ScanPage, DashboardPage, StudentsPage, CoursesPage
```

## Quick Start

1. **Install dependencies** (from the repo root):
   ```bash
   npm install
   ```
2. **Configure environment** (optional for local dev):
   Copy `.env.example` to `server/.env` and set a strong `QR_SECRET`.
3. **Run migrations & seed sample data**:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. **Build & start as a single unified app** (serves both API and React UI on `http://localhost:4000`):
   ```bash
   npm start
   ```
   Open `http://localhost:4000/scan` for the live attendance kiosk.

   For frontend hot-reload during UI development, you can still optionally run `npm run dev:server` and `npm run dev:client` (Vite proxies `/api` to `:4000`).

## Scripts

| Command | Action |
|---|---|
| `npm run db:generate` | Generate new Drizzle SQL migration from `schema.ts` |
| `npm run db:migrate` | Apply pending SQLite migrations |
| `npm run db:seed` | Seed sample students, courses, sessions, and logs |
| `npm test` | Run backend integration tests (`node:test`) |
| `npm run build` | Typecheck & build both `server` and `client` |

## Webcam & HTTPS Notes

- Browsers allow `getUserMedia` camera access **only** on `https://` origins or `http://localhost` / `http://127.0.0.1`.
- If you open the kiosk from a tablet/phone over your LAN IP (e.g. `http://192.168.x.x:5173`), serve behind HTTPS (e.g., Caddy, mkcert, or Vite HTTPS config) so the webcam can start.
- Torch control appears automatically only on hardware/browsers whose video track exposes `torch` capability (mostly mobile rear cameras).
- A **USB HID barcode gun** or manual typing also works directly in the kiosk input bar.

## Key API Endpoints

- `GET /api/students`, `POST /api/students`, `PUT /api/students/:id`, `DELETE /api/students/:id`
- `GET /api/students/:id/qr?format=svg|png&download=1`
- `POST /api/students/:id/regenerate-qr`
- `POST /api/students/import` (`{ csv: "..." }`)
- `GET/POST/DELETE /api/courses`
- `GET/POST/PATCH/DELETE /api/sessions`
- `GET /api/sessions/:id/qr-nonce` (rotating HMAC anti-proxy QR + TTL)
- `GET /api/sessions/:id/attendance?q=&status=`
- `POST /api/attendance/scan` (`{ sessionId, code, sessionNonce? }`)
- `POST /api/attendance/manual` & `PATCH /api/attendance/:id` (requires `auditNote`)
- `GET /api/attendance/summary`
- `GET /api/attendance/export.csv?sessionId=&courseId=&date=`

## Swapping SQLite for PostgreSQL

1. Install `pg` (or `postgres`) and switch `drizzle.config.ts` dialect to `'postgresql'`.
2. In `server/src/db/schema.ts`, replace `drizzle-orm/sqlite-core` imports with `drizzle-orm/pg-core` (`pgTable`, `serial`, `integer`, `text`, `boolean`).
3. In `server/src/db/index.ts`, swap `drizzle-orm/libsql` for `drizzle-orm/node-postgres` and point `DATABASE_URL` at PostgreSQL.
4. Run `npm run db:generate && npm run db:migrate`.
