// Quiz-bestanden met versies: quizzes/ is een eigen git-repo (los van de code).
// Elke opslag is een commit; staat er een remote (back-up-repo op GitHub), dan wordt er op de achtergrond gepusht.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import type { Quiz } from '../shared/types.ts';
import { withIds } from '../shared/quiz.ts';

const DIR = process.env.QUIZ_DIR ?? 'quizzes';
const AUTHOR = ['-c', 'user.name=Muziekquiz', '-c', 'user.email=muziekquiz@localhost'];

const git = (...args: string[]) => execFileSync('git', ['-C', DIR, ...AUTHOR, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Alleen eenvoudige namen: geen paden of rare tekens (grens met de buitenwereld). */
export function checkName(file: string): string {
  if (!/^[a-z0-9][a-z0-9-]*\.json$/.test(String(file))) throw new Error(`Ongeldige bestandsnaam: ${file}`);
  return file;
}

export const slug = (name: string) =>
  name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz';

/** Vrije bestandsnaam voor een titel: kerstquiz.json, kerstquiz-2.json, … */
export function freeName(title: string): string {
  const base = slug(title);
  let file = `${base}.json`;
  for (let n = 2; existsSync(`${DIR}/${file}`); n++) file = `${base}-${n}.json`;
  return file;
}

function ensureRepo() {
  mkdirSync(DIR, { recursive: true });
  if (existsSync(`${DIR}/.git`)) return;
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'Bestaande quizzes');
}

/** Alle bestanden in quizzes/ vastleggen (eenmalig, bij het instellen). */
export function initAll() {
  ensureRepo();
  commit('Bestaande quizzes', '.');
}

function commit(message: string, ...files: string[]) {
  git('add', '-A', '--', ...files);
  try {
    git('diff', '--cached', '--quiet');
    return; // niets veranderd
  } catch {
    git('commit', '-q', '-m', message);
  }
  push();
}

// ---------- back-up ----------

let pushing = false;
let again = false; // tijdens een push opnieuw opgeslagen: daarna nog een keer pushen
export const backup = { remote: false, behind: false, error: '' };

/** Back-up-status (ook vóór de eerste opslag na een herstart). */
export function backupStatus() {
  try {
    backup.remote = existsSync(`${DIR}/.git`) && !!git('remote').trim();
  } catch {
    backup.remote = false;
  }
  return backup;
}

function push() {
  if (!backupStatus().remote) return;
  if (pushing) return void (again = true);
  pushing = true;
  execFile('git', ['-C', DIR, 'push', '-q', '-u', 'origin', 'HEAD'], { timeout: 60_000 }, (err, _out, stderr) => {
    pushing = false;
    backup.behind = !!err;
    backup.error = err ? String(stderr || err.message).trim().slice(0, 300) : '';
    if (err) console.warn(`⚠ Back-up van quizzes mislukt: ${backup.error}`);
    if (again) (again = false), push();
  });
}

// ---------- lezen en schrijven ----------

export const listFiles = (dir = DIR) => (existsSync(dir) ? readdirSync(dir).filter((f) => /^[a-z0-9][a-z0-9-]*\.json$/.test(f)).sort() : []);

export function list() {
  return listFiles().map((file) => {
    try {
      const quiz: Quiz = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'));
      return { file, title: quiz.title, rounds: quiz.rounds.length, questions: quiz.rounds.reduce((s, r) => s + r.questions.length, 0), modified: statSync(`${DIR}/${file}`).mtimeMs };
    } catch {
      return { file, title: `${file} (kapot bestand)`, rounds: 0, questions: 0, modified: 0 };
    }
  });
}

/** Leest een quiz. Ontbrekende vraag-ID's worden toegevoegd en meteen opgeslagen, zodat spel en editor dezelfde ID's zien. */
export function read(file: string, dir = DIR): Quiz {
  checkName(file);
  if (!existsSync(`${dir}/${file}`)) throw new Error('Quiz niet gevonden');
  const quiz: Quiz = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'));
  // Catalogus (andere map) is alleen-lezen: ID's dan alleen in het geheugen.
  if (withIds(quiz) && dir === DIR) save(file, quiz, `${file}: vraag-ID's toegevoegd`);
  return quiz;
}

export function save(file: string, quiz: Quiz, message = `${file} bijgewerkt`) {
  checkName(file);
  if (!quiz || typeof quiz.title !== 'string' || !Array.isArray(quiz.rounds)) throw new Error('Geen geldige quiz');
  ensureRepo();
  withIds(quiz);
  writeFileSync(`${DIR}/${file}`, JSON.stringify(quiz, null, 2) + '\n');
  commit(message, file);
}

/** Een bestand dat buiten de editor is gemaakt (prep, upload vanaf de laptop) vastleggen als nieuwe versie. */
export function adopt(file: string, message: string): Quiz {
  checkName(file);
  const quiz: Quiz = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'));
  save(file, quiz, message);
  return quiz;
}

export function createEmpty(title: string): string {
  const file = freeName(title || 'Nieuwe quiz');
  save(file, { title: title || 'Nieuwe quiz', rounds: [] }, `${file}: nieuwe lege quiz`);
  return file;
}

export function copy(file: string, title: string): string {
  const quiz = read(file);
  const to = freeName(title);
  save(to, { ...quiz, title }, `${to}: kopie van ${file}`);
  return to;
}

export function rename(file: string, to: string): string {
  checkName(file);
  checkName(to);
  if (existsSync(`${DIR}/${to}`)) throw new Error(`${to} bestaat al`);
  ensureRepo();
  commit(`${file}: laatste stand`, file); // bestand dat nog niet in git stond eerst vastleggen
  git('mv', file, to);
  git('commit', '-q', '-m', `${file} hernoemd naar ${to}`);
  push();
  return to;
}

export function remove(file: string) {
  checkName(file);
  ensureRepo();
  commit(`${file}: laatste stand`, file);
  git('rm', '-q', file);
  git('commit', '-q', '-m', `${file} verwijderd`);
  push();
}

// ---------- versies ----------

export function history(file: string): { rev: string; date: string; message: string }[] {
  checkName(file);
  if (!existsSync(`${DIR}/.git`)) return [];
  const out = git('log', '--format=%h%x09%aI%x09%s', '-n', '50', '--', file);
  return out.trim().split('\n').filter(Boolean).map((l) => {
    const [rev, date, ...m] = l.split('\t');
    return { rev, date, message: m.join('\t') };
  });
}

export function restore(file: string, rev: string): Quiz {
  checkName(file);
  if (!/^[0-9a-f]{4,40}$/.test(String(rev))) throw new Error('Ongeldige versie');
  const quiz: Quiz = JSON.parse(git('show', `${rev}:${file}`));
  save(file, quiz, `${file} teruggezet naar versie ${rev}`);
  return quiz;
}
