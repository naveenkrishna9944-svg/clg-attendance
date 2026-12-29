import 'dotenv/config';
import { createDb, runMigrations } from './index.js';

const { db, client } = await createDb();
try {
  await runMigrations(db);
  console.log('Migrations applied successfully.');
} finally {
  client.close();
}
