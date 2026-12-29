import 'dotenv/config';
import { createApp } from './app.js';
import { createDb, runMigrations } from './db/index.js';

const port = Number(process.env.PORT || 4000);
const { db } = await createDb();
await runMigrations(db);

if (!process.env.QR_SECRET) {
  console.warn('Warning: QR_SECRET not set; using development fallback secret.');
}

const app = createApp(db);
app.listen(port, () => {
  console.log(`Attendance API running at http://localhost:${port}`);
});
