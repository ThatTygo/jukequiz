// Kamers: de eigen kamer (zoals altijd: data/game.json, data/host-key.txt) en, met MULTI_ROOM=1, gastkamers.
// Een gastkamer heet naar zijn kamercode (6 letters) en staat in data/rooms/<CODE>.*; zijn host-sleutel is "CODE-geheim",
// zodat elke link en elk verzoek met alleen de sleutel meteen bij de goede kamer uitkomt.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { PlayerPos } from '../shared/types.ts';
import { createGame, newCode, type Game } from './game.ts';

export const MULTI = process.env.MULTI_ROOM === '1';
const DIR = process.env.ROOMS_DIR ?? 'data/rooms';
/** Gastkamers laden alleen quizzes uit deze map (de openbare catalogus); de eigen kamer houdt quizzes/. */
export const CATALOG = process.env.CATALOG_DIR ?? 'quizzes-publiek';
/** Gastkamers tegelijk in het geheugen; daarboven: "het is druk". */
export const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 60; // gemeten op 1 vCPU, zie README
const IDLE_MS = 10 * 60_000; // zonder verbindingen: uit het geheugen (staat blijft op schijf)
const KEEP_MS = 24 * 3600_000; // zonder activiteit: helemaal weg (privacy: er staan spelersnamen in)

export interface Room {
  id: string; // 'main' of de kamercode
  game: Game;
  guest: boolean;
  keyHash?: Buffer; // gastkamer: sha256 van het geheim
  tokenFile: string; // Spotify-login van deze kamer
  screen: 'intern' | 'extern';
  playing: boolean; // gemeld door de tv
  lastPos: PlayerPos | null; // afspeelbalk: laatst gemelde positie van de tv
  sockets: number; // verbonden schermen en telefoons
  lastActive: number;
  step?: string; // fase + vraag bij de laatste opslag: een nieuwe stap van de host wordt meteen bewaard
  timers: { autoClose?: ReturnType<typeof setTimeout>; soon?: ReturnType<typeof setTimeout>; save?: ReturnType<typeof setTimeout> };
}

const room = (id: string, game: Game, tokenFile: string, screen: Room['screen'], keyHash?: Buffer): Room => ({
  id, game, guest: id !== 'main', keyHash, tokenFile, screen, playing: false, lastPos: null, sockets: 0, lastActive: Date.now(), timers: {},
});

mkdirSync('data', { recursive: true });
export const HOST_KEY = existsSync('data/host-key.txt') ? readFileSync('data/host-key.txt', 'utf8').trim() : randomBytes(6).toString('hex');
writeFileSync('data/host-key.txt', HOST_KEY);

const savedScreen = existsSync('data/screen.txt') && readFileSync('data/screen.txt', 'utf8').trim() === 'extern' ? 'extern' : 'intern';
export const main = room('main', createGame(process.env.GAME_FILE ?? 'data/game.json'), 'data/spotify-token.json', savedScreen);

const loaded = new Map<string, Room>();
const sha = (s: string) => createHash('sha256').update(s).digest();
const isCode = (c: string) => /^[A-HJ-NP-Z]{6}$/.test(c);

/** Gastkamer uit het geheugen of van schijf. */
function load(code: string): Room | undefined {
  if (!MULTI || !isCode(code)) return;
  const r = loaded.get(code);
  if (r) return r;
  if (!existsSync(`${DIR}/${code}.key`)) return;
  const hash = Buffer.from(readFileSync(`${DIR}/${code}.key`, 'utf8').trim(), 'hex');
  const g = createGame(`${DIR}/${code}.json`, { quizDir: CATALOG, code });
  const fresh = room(code, g, `${DIR}/${code}.spotify.json`, 'extern', hash);
  loaded.set(code, fresh);
  return fresh;
}

export const loadedRooms = () => loaded.values();

/** Nieuwe gastkamer. Geeft de host-sleutel terug (alleen nu: op schijf staat alleen de hash). */
export function create(): { room: Room; key: string } {
  if (!MULTI) throw new Error('Meerdere kamers staan uit op deze server');
  if (loaded.size >= MAX_ROOMS) throw new Error('Het is nu te druk. Probeer het over een paar minuten opnieuw.');
  let code: string;
  do code = newCode(6); while (loaded.has(code) || existsSync(`${DIR}/${code}.key`));
  const secret = randomBytes(12).toString('hex');
  mkdirSync(DIR, { recursive: true });
  writeFileSync(`${DIR}/${code}.key`, sha(secret).toString('hex'));
  const r = load(code)!;
  r.game.save();
  return { room: r, key: `${code}-${secret}` };
}

/** Kamer bij een host-sleutel: de eigen sleutel → eigen kamer; "CODE-geheim" → die gastkamer. */
export function byKey(key: unknown): Room | undefined {
  if (typeof key !== 'string') return;
  if (key === HOST_KEY) return main;
  const m = /^([A-Z]{6})-([0-9a-f]{24})$/.exec(key);
  const r = m ? load(m[1]) : undefined;
  return r?.keyHash && r.keyHash.length === 32 && timingSafeEqual(r.keyHash, sha(m![2])) ? r : undefined;
}

/** Kamer bij een kamercode (spelers). */
export function byCode(code: unknown): Room | undefined {
  const c = String(code ?? '').trim().toUpperCase();
  return c && c === main.game.state.code ? main : load(c);
}

function saveNow(r: Room) {
  clearTimeout(r.timers.save);
  r.timers.save = undefined;
  try {
    r.game.save();
  } catch (e) {
    console.error(`Spelstand ${r.id} opslaan mislukt:`, e); // bv. schijf vol: spel loopt door, volgende keer opnieuw
  }
}

/**
 * Spelstand bewaren. Een nieuwe stap van de host (fase of vraag) meteen; antwoorden en aanmelden gebundeld:
 * eigen kamer hooguit 1× per seconde, gastkamers 1× per 5 s (veel kamers = veel schrijfwerk).
 */
export function saveSoon(r: Room) {
  r.lastActive = Date.now();
  const { phase, round, q } = r.game.state;
  const step = `${phase}:${round}.${q}`;
  if (step !== r.step) return (r.step = step), saveNow(r);
  r.timers.save ??= setTimeout(() => saveNow(r), r.guest ? 5000 : 1000);
}

/** Wachtende opslag meteen doen en timers stoppen (afsluiten of uit het geheugen halen). */
export function flush(r: Room) {
  for (const t of Object.values(r.timers)) clearTimeout(t);
  if (r.timers.save) r.game.save();
  r.timers = {};
}
export const flushAll = () => [main, ...loaded.values()].forEach(flush);

/** Lege kamers uit het geheugen; kamers die een dag niets deden helemaal weg. */
export function sweep(now = Date.now()) {
  for (const [code, r] of loaded) if (!r.sockets && now - r.lastActive > IDLE_MS) flush(r), loaded.delete(code);
  if (!existsSync(DIR)) return;
  const files = readdirSync(DIR);
  for (const code of new Set(files.map((f) => f.slice(0, 6)))) {
    if (loaded.has(code)) continue;
    const mine = files.filter((f) => f.startsWith(`${code}.`));
    const newest = Math.max(...mine.map((f) => statSync(`${DIR}/${f}`).mtimeMs));
    if (now - newest > KEEP_MS) for (const f of mine) rmSync(`${DIR}/${f}`, { force: true });
  }
}
