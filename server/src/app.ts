import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { AppDb } from './db/index.js';
import { createAttendanceRouter } from './routes/attendance.js';
import { createCoursesRouter } from './routes/courses.js';
import { createSessionsRouter } from './routes/sessions.js';
import { createStudentsRouter } from './routes/students.js';

export function createApp(db: AppDb) {
  const app = express();
  const origin = process.env.CLIENT_ORIGIN || true;
  app.use(cors({ origin }));
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.use('/api/students', createStudentsRouter(db));
  app.use('/api/courses', createCoursesRouter(db));
  app.use('/api/sessions', createSessionsRouter(db));
  app.use('/api/attendance', createAttendanceRouter(db));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Serve built React app from the same process/port when available.
  const clientDist = path.resolve(import.meta.dirname, '../../client/dist');
  const indexHtml = path.join(clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || !req.accepts('html')) return next();
      res.sendFile(indexHtml);
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    const status = (err as { status?: number })?.status || 500;
    res.status(status).json({ error: status === 500 ? 'Internal server error' : String(err) });
  });

  return app;
}
