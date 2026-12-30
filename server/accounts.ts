// Accounts (closed beta): aanmelden → een admin keurt goed → inloggen. Sessies zijn willekeurige tokens in de database.
// Post-quantum: alleen symmetrische cryptografie. Geheimen zijn 256 bit en op schijf staat alleen hun SHA-256;
// wachtwoorden gaan door scrypt (memory-hard). Geen RSA/ECDSA/JWT in de app; de verbinding zelf (TLS) doet ML-KEM.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db, tx } from './db.ts';

export interface User {
  id: number;
  email: string;
  name: string;
  status: 'pending' | 'active' | 'blocked';
  role: 'user' | 'admin';
  room: string | null;
  created: number;
}

const SESSION_MS = 30 * 24 * 3600_000;
const RESET_MS = 24 * 3600_000;
const COLS = 'id, email, name, status, role, room, created';

/** 256 bit willekeur (ook met een quantumcomputer nog 128 bit sterk). */
export const token = () => randomBytes(32).toString('hex');
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// ---------- wachtwoorden ----------

// OWASP: N=2^15, r=8, p=3 (±32 MiB per poging). Parameters staan in de hash, zodat ze later omhoog kunnen.
const SCRYPT = { N: 2 ** 15, r: 8, p: 3 };
const run = promisify(scrypt) as (pw: string, salt: Buffer, len: number, o: object) => Promise<Buffer>;
const derive = (pw: string, salt: Buffer, N: number, r: number, p: number) => run(pw, salt, 32, { N, r, p, maxmem: 256 * N * r });

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p } = SCRYPT;
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${(await derive(pw, salt, N, r, p)).toString('hex')}`;
}

export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !hash) return false;
  const got = await derive(pw, Buffer.from(salt, 'hex'), Number(N), Number(r), Number(p));
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}
// Om onbekende e-mailadressen even lang te laten duren als bekende (anders verraadt de tijd wie er een account heeft).
const DUMMY = hashPassword('dummy-wachtwoord');

// ---------- invoer controleren (grens met de buitenwereld) ----------

const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
function cleanEmail(x: unknown): string {
  const e = text(x, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Vul een geldig e-mailadres in');
  return e;
}
function cleanPassword(x: unknown): string {
  if (typeof x !== 'string' || x.length < 8) throw new Error('Kies een wachtwoord van minstens 8 tekens');
  if (x.length > 200) throw new Error('Wachtwoord is te lang');
  return x;
}

// ---------- aanmelden, inloggen, sessies ----------

export async function signup(email: unknown, name: unknown, password: unknown): Promise<User> {
  const e = cleanEmail(email);
  const n = text(name, 60);
  if (!n) throw new Error('Vul je naam in');
  const pw = await hashPassword(cleanPassword(password));
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(e)) throw new Error('Er is al een account met dit e-mailadres');
  const id = Number(db.prepare('INSERT INTO users (email, name, pw, created) VALUES (?, ?, ?, ?)').run(e, n, pw, Date.now()).lastInsertRowid);
  return byId(id)!;
}

/** Inloggen. Geeft het sessie-token (gaat in het cookie; in de database staat alleen de hash). */
export async function login(email: unknown, password: unknown): Promise<string> {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const row = db.prepare('SELECT id, pw, status FROM users WHERE email = ?').get(e) as { id: number; pw: string; status: User['status'] } | undefined;
  const ok = await checkPassword(typeof password === 'string' ? password : '', row?.pw ?? (await DUMMY));
  if (!row || !ok) throw new Error('E-mailadres of wachtwoord klopt niet');
  if (row.status === 'pending') throw new Error('Je aanmelding wacht nog op goedkeuring');
  if (row.status !== 'active') throw new Error('Dit account is geblokkeerd');
  return newSession(row.id);
}

function newSession(userId: number): string {
  const t = token();
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)').run(sha(t), userId, Date.now() + SESSION_MS);
  return t;
}

/** Ingelogde gebruiker bij een sessie-token (alleen actieve accounts). */
export function bySession(t: unknown): User | undefined {
  if (typeof t !== 'string' || !/^[0-9a-f]{64}$/.test(t)) return;
  const u = db.prepare(`SELECT ${COLS.split(', ').map((c) => `u.${c}`).join(', ')} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?`).get(sha(t), Date.now()) as User | undefined;
  return u?.status === 'active' ? { ...u } : undefined;
}

export const logout = (t: unknown) => typeof t === 'string' && db.prepare('DELETE FROM sessions WHERE hash = ?').run(sha(t));

export const byId = (id: number) => {
  const u = db.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).get(id) as User | undefined;
  return u && { ...u };
};
export const byEmail = (email: string) => {
  const u = db.prepare(`SELECT ${COLS} FROM users WHERE email = ?`).get(email.trim().toLowerCase()) as User | undefined;
  return u && { ...u };
};

// ---------- wachtwoord ----------

export async function changePassword(userId: number, old: unknown, password: unknown) {
  const row = db.prepare('SELECT pw FROM users WHERE id = ?').get(userId) as { pw: string } | undefined;
  if (!row || !(await checkPassword(typeof old === 'string' ? old : '', row.pw))) throw new Error('Huidig wachtwoord klopt niet');
  db.prepare('UPDATE users SET pw = ? WHERE id = ?').run(await hashPassword(cleanPassword(password)), userId);
}

/** Eenmalige link om een nieuw wachtwoord te kiezen (de admin stuurt hem zelf door: er is nog geen mail). */
export function createReset(userId: number): string {
  const t = token();
  db.prepare('DELETE FROM resets WHERE user_id = ? OR expires < ?').run(userId, Date.now());
  db.prepare('INSERT INTO resets (hash, user_id, expires) VALUES (?, ?, ?)').run(sha(t), userId, Date.now() + RESET_MS);
  return t;
}

export async function useReset(t: unknown, password: unknown): Promise<void> {
  const pw = await hashPassword(cleanPassword(password));
  const hash = sha(String(t ?? ''));
  tx(() => {
    const r = db.prepare('SELECT user_id FROM resets WHERE hash = ? AND expires > ?').get(hash, Date.now()) as { user_id: number } | undefined;
    if (!r) throw new Error('Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.');
    db.prepare('DELETE FROM resets WHERE hash = ?').run(hash);
    db.prepare('UPDATE users SET pw = ? WHERE id = ?').run(pw, r.user_id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(r.user_id); // overal opnieuw inloggen
  });
}

// ---------- beheer ----------

export const listUsers = () => (db.prepare(`SELECT ${COLS} FROM users ORDER BY status = 'pending' DESC, created DESC`).all() as unknown as User[]).map((u) => ({ ...u }));

export function setStatus(id: number, status: User['status']) {
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id);
  if (status !== 'active') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
}
export const setRole = (id: number, role: User['role']) => db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);

/** Aanmelding afwijzen: alleen wachtende aanmeldingen helemaal weg (een account met quizzes blokkeer je). */
export function reject(id: number) {
  if (byId(id)?.status !== 'pending') throw new Error('Alleen een wachtende aanmelding kan worden afgewezen; blokkeer anders het account');
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}
