// Quizzes in de database, per account (owner = user-id). Elke opslag is een versie; per quiz blijven de laatste 30.
// `file` (bv. kerstquiz.json) is de naam binnen een account; zo heten quizzes ook in de editor en het spel.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { Quiz } from '../shared/types.ts';
import { withIds } from '../shared/quiz.ts';
import { db, tx } from './db.ts';

const MAX_VERSIONS = 30;
const NAME = /^[a-z0-9][a-z0-9-]*\.json$/;

/** Alleen eenvoudige namen: geen paden of rare tekens (grens met de buitenwereld). */
export function checkName(file: string): string {
  if (!NAME.test(String(file))) throw new Error(`Ongeldige bestandsnaam: ${file}`);
  return file;
}

export const slug = (name: string) =>
  name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz';

/** Waar een kamer quizzes uit laadt: de quizzes van een account, of een map (catalogus, alleen lezen). */
export interface QuizSource {
  list(): string[];
  read(file: string): Quiz;
}

const row = (owner: number, file: string) =>
  db.prepare('SELECT id, data FROM quizzes WHERE owner = ? AND file = ?').get(owner, checkName(file)) as { id: number; data: string } | undefined;

export const exists = (owner: number, file: string) => !!row(owner, file);

/** Vrije naam voor een titel: kerstquiz.json, kerstquiz-2.json, … */
export function freeName(owner: number, title: string): string {
  const base = slug(title);
  let file = `${base}.json`;
  for (let n = 2; exists(owner, file); n++) file = `${base}-${n}.json`;
  return file;
}

export const listFiles = (owner: number) =>
  (db.prepare('SELECT file FROM quizzes WHERE owner = ? ORDER BY file').all(owner) as { file: string }[]).map((r) => r.file);

export function list(owner: number) {
  return db
    .prepare(
      `SELECT file, title, updated AS modified, json_array_length(data, '$.rounds') AS rounds,
         (SELECT coalesce(sum(json_array_length(value, '$.questions')), 0) FROM json_each(data, '$.rounds')) AS questions
       FROM quizzes WHERE owner = ? ORDER BY file`,
    )
    .all(owner) as { file: string; title: string; rounds: number; questions: number; modified: number }[];
}

/** Leest een quiz. Ontbrekende vraag-ID's worden toegevoegd en meteen opgeslagen, zodat spel en editor dezelfde ID's zien. */
export function read(owner: number, file: string): Quiz {
  const r = row(owner, file);
  if (!r) throw new Error('Quiz niet gevonden');
  const quiz: Quiz = JSON.parse(r.data);
  if (withIds(quiz)) save(owner, file, quiz, `${file}: vraag-ID's toegevoegd`);
  return quiz;
}

export function save(owner: number, file: string, quiz: Quiz, message = `${file} bijgewerkt`) {
  checkName(file);
  if (!quiz || typeof quiz.title !== 'string' || !Array.isArray(quiz.rounds)) throw new Error('Geen geldige quiz');
  withIds(quiz);
  const data = JSON.stringify(quiz);
  const now = Date.now();
  tx(() => {
    db.prepare(
      `INSERT INTO quizzes (owner, file, title, data, updated) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (owner, file) DO UPDATE SET title = excluded.title, data = excluded.data, updated = excluded.updated`,
    ).run(owner, file, quiz.title, data, now);
    const id = row(owner, file)!.id;
    db.prepare('INSERT INTO versions (quiz_id, data, message, at) VALUES (?, ?, ?, ?)').run(id, data, String(message).slice(0, 200), now);
    db.prepare('DELETE FROM versions WHERE quiz_id = ? AND id NOT IN (SELECT id FROM versions WHERE quiz_id = ? ORDER BY id DESC LIMIT ?)').run(id, id, MAX_VERSIONS);
  });
}

/** Een quiz-bestand van schijf (prep, upload vanaf de laptop, de oude map quizzes/) als nieuwe versie opslaan. */
export function importFile(owner: number, path: string, message: string, file = path.split('/').pop()!): Quiz {
  const quiz: Quiz = JSON.parse(readFileSync(path, 'utf8'));
  save(owner, file, quiz, message);
  return quiz;
}

export function createEmpty(owner: number, title: string): string {
  const file = freeName(owner, title || 'Nieuwe quiz');
  save(owner, file, { title: title || 'Nieuwe quiz', rounds: [] }, `${file}: nieuwe lege quiz`);
  return file;
}

export function copy(owner: number, file: string, title: string): string {
  const quiz = read(owner, file);
  const to = freeName(owner, title);
  save(owner, to, { ...quiz, title }, `${to}: kopie van ${file}`);
  return to;
}

export function rename(owner: number, file: string, to: string): string {
  if (!row(owner, file)) throw new Error('Quiz niet gevonden');
  if (exists(owner, to)) throw new Error(`${to} bestaat al`);
  db.prepare('UPDATE quizzes SET file = ? WHERE owner = ? AND file = ?').run(checkName(to), owner, file);
  return to;
}

/** Echt weg, met alle versies (de editor vraagt eerst om bevestiging). */
export function remove(owner: number, file: string) {
  db.prepare('DELETE FROM quizzes WHERE owner = ? AND file = ?').run(owner, checkName(file));
}

// ---------- versies ----------

export function history(owner: number, file: string): { rev: string; date: string; message: string }[] {
  const r = row(owner, file);
  if (!r) return [];
  const rows = db.prepare('SELECT id, at, message FROM versions WHERE quiz_id = ? ORDER BY id DESC').all(r.id) as { id: number; at: number; message: string }[];
  return rows.map((v) => ({ rev: String(v.id), date: new Date(v.at).toISOString(), message: v.message }));
}

export function restore(owner: number, file: string, rev: string): Quiz {
  const r = row(owner, file);
  const v = r && (db.prepare('SELECT data FROM versions WHERE id = ? AND quiz_id = ?').get(Number(rev), r.id) as { data: string } | undefined);
  if (!v) throw new Error('Versie niet gevonden');
  const quiz: Quiz = JSON.parse(v.data);
  save(owner, file, quiz, `${file} teruggezet naar versie ${rev}`);
  return quiz;
}

// ---------- bronnen voor een kamer ----------

/** Quizzes van een account. `owner` wordt pas bij gebruik opgevraagd (een kamer kan later een eigenaar krijgen). */
export const dbSource = (owner: () => number | undefined): QuizSource => ({
  list: () => {
    const o = owner();
    return o ? listFiles(o) : [];
  },
  read: (file) => {
    const o = owner();
    if (!o) throw new Error('Deze kamer hoort nog bij geen account (op de server: jukequiz account admin <e-mail>)');
    return read(o, file);
  },
});

/** Quizzes in een map, alleen lezen (catalogus voor gastkamers; ID's alleen in het geheugen). */
export const dirSource = (dir: string): QuizSource => ({
  list: () => (existsSync(dir) ? readdirSync(dir).filter((f) => NAME.test(f)).sort() : []),
  read: (file) => {
    checkName(file);
    if (!existsSync(`${dir}/${file}`)) throw new Error('Quiz niet gevonden');
    const quiz: Quiz = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
    withIds(quiz);
    return quiz;
  },
});
