import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema.js';

export type AppDb = LibSQLDatabase<typeof schema>;

export function resolveDbUrl(url = process.env.DATABASE_URL || 'file:./data/attendance.db'): string {
  if (url.startsWith('file:') && url !== 'file::memory:') {
    const rawPath = url.slice('file:'.length);
    const absPath = path.isAbsolute(rawPath) ? rawPath : path.resolve(process.cwd(), rawPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    return `file:${absPath.replace(/\\/g, '/')}`;
  }
  return url;
}

export async function createDb(url?: string): Promise<{ db: AppDb; client: Client }> {
  const client = createClient({ url: resolveDbUrl(url) });
  await client.execute('PRAGMA foreign_keys = ON');
  const db = drizzle(client, { schema });
  return { db, client };
}

export async function runMigrations(db: AppDb): Promise<void> {
  const migrationsFolder = path.resolve(import.meta.dirname, '../../drizzle');
  await migrate(db, { migrationsFolder });
}
