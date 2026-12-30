// Database (SQLite, ingebouwd in Node): accounts, sessies en quizzes met versies. Media (mp3's) blijven op schijf.
import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';

// node:sqlite heet in Node 22 nog "experimenteel": die melding niet bij elke start en elk commando tonen.
const warn = process.emitWarning;
process.emitWarning = ((w: string | Error, ...rest: any[]) => {
  if (!String(typeof w === 'string' ? w : w.message).includes('SQLite')) warn.call(process, w as string, ...rest);
}) as typeof warn;
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
process.emitWarning = warn;

const FILE = process.env.DB_FILE ?? 'data/jukequiz.db';
mkdirSync(dirname(FILE), { recursive: true });
export const db = new DatabaseSync(FILE);
// WAL: de server en een commando (jukequiz account …) mogen tegelijk bij de database.
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    pw TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', -- pending | active | blocked
    role TEXT NOT NULL DEFAULT 'user',      -- user | admin
    room TEXT UNIQUE,                        -- 'main' of een kamercode
    room_secret TEXT,
    created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS resets (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS quizzes (
    id INTEGER PRIMARY KEY,
    owner INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file TEXT NOT NULL,
    title TEXT NOT NULL,
    data TEXT NOT NULL,
    updated INTEGER NOT NULL,
    UNIQUE (owner, file)
  );
  CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY,
    quiz_id INTEGER NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    message TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS versions_quiz ON versions (quiz_id, id);
`);

/** Meerdere schrijfacties als één geheel: lukt alles of niets. */
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---------- back-up: elke dag een kopie, de laatste 14 bewaren ----------

export const BACKUP_DIR = process.env.BACKUP_DIR ?? `${homedir()}/jukequiz-backups`;
const KEEP = 14;

/** Back-up van vandaag maken als die er nog niet is. Geeft het pad, of undefined als hij er al was. */
export function backup(dir = BACKUP_DIR, now = new Date()): string | undefined {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = `${dir}/jukequiz-${now.toISOString().slice(0, 10)}.db`;
  if (existsSync(file)) return;
  db.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  chmodSync(file, 0o600); // er staan e-mailadressen en wachtwoord-hashes in
  const old = readdirSync(dir).filter((f) => /^jukequiz-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) rmSync(`${dir}/${f}`);
  return file;
}
