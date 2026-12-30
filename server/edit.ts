// Editor-acties (via de host-socket, dus alleen met de host-sleutel).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { Question, Quiz, Song } from '../shared/types.ts';
import { buildMix, hasFfmpeg } from '../prep/mix.ts';
import { lowPriority } from '../prep/lowprio.ts';
import { playlistId } from '../prep/sources.ts';
import { jobs, runJob } from './jobs.ts';
import { addQuestions, editQuestion, reviewQuiz, reviewRound } from './claudeEdit.ts';
import { chorusStart, lyrics, musicBrainzYear, searchTrack, searchTracks, trackByUri, verified, type Track } from '../prep/sources.ts';
import { song as toSong } from '../prep/build.ts';
import { defaultSettings, saveDefaults, type Game } from './game.ts';
import * as quizzes from './quizzes.ts';

export interface EditHooks {
  /** De geladen quiz is aangepast: opnieuw uitzenden; `pause` als de tv moet stoppen. */
  gameChanged(pause: boolean): void;
  /** Het spel van de eigen kamer (de editor hoort alleen daarbij). */
  game: Game;
}

export async function handleEdit(msg: { action: string; [k: string]: any }, hooks: EditHooks): Promise<unknown> {
  switch (msg.action) {
    case 'list':
      return { quizzes: quizzes.list(), backup: quizzes.backupStatus(), loaded: hooks.game.state.quizFile, phase: hooks.game.state.phase };
    case 'read':
      return quizzes.read(msg.file);
    case 'save': {
      const quiz = msg.quiz as Quiz;
      const before = quizzes.listFiles().includes(msg.file) ? quizzes.read(msg.file) : undefined;
      quizzes.save(msg.file, quiz, msg.message || undefined);
      if (msg.file === hooks.game.state.quizFile) hooks.gameChanged(hooks.game.applyQuiz(msg.file, quiz));
      const saved = quizzes.read(msg.file);
      const mixJob = remixChanged(msg.file, before, saved, hooks);
      return { quiz: saved, mixJob: mixJob?.id };
    }
    case 'jobs':
      return jobs();
    case 'defaults':
      return defaultSettings();
    case 'saveDefaults': {
      const saved = saveDefaults(msg.settings);
      if (!hooks.game.state.quiz.settings) hooks.game.applySettings(), hooks.gameChanged(false); // geladen quiz volgt de standaard
      return saved;
    }
    case 'claude': {
      // Voorbeeld maken; de editor past het pas toe na "Toepassen".
      const prompt = String(msg.prompt ?? '').slice(0, 2000);
      const scope = String(msg.scope);
      const title = { question: 'Claude: vraag aanpassen', add: 'Claude: vragen erbij', round: 'Claude: ronde herzien', quiz: 'Claude: quiz herzien' }[scope];
      if (!title) throw new Error('Onbekende Claude-actie');
      return runJob('claude', title, async (log) => {
        if (scope === 'question') return { scope, question: await editQuestion(msg.question, prompt, log) };
        if (scope === 'add') return { scope, questions: await addQuestions(msg.round, msg.quiz, prompt, Number(msg.count), log) };
        if (scope === 'round') return { scope, round: await reviewRound(msg.round, prompt, log) };
        return { scope, quiz: await reviewQuiz(msg.quiz, prompt, log) };
      }).id;
    }
    case 'prep': {
      playlistId(String(msg.link ?? '')); // gooit een fout bij een verkeerde link
      return runJob('prep', `Quiz maken: ${msg.name || 'playlist'}`, (log) => runPrep({ link: String(msg.link), name: msg.name, rounds: msg.rounds, perRound: msg.perRound, claude: msg.claude }, log)).id;
    }
    case 'history':
      return quizzes.history(msg.file);
    case 'restore': {
      const quiz = quizzes.restore(msg.file, msg.rev);
      if (msg.file === hooks.game.state.quizFile) hooks.gameChanged(hooks.game.applyQuiz(msg.file, quiz));
      return quiz;
    }
    case 'createEmpty':
      return quizzes.createEmpty(String(msg.title ?? ''));
    case 'copy':
      return quizzes.copy(msg.file, String(msg.title ?? ''));
    case 'rename': {
      const to = quizzes.rename(msg.file, msg.to);
      if (hooks.game.state.quizFile === msg.file) (hooks.game.state.quizFile = to), hooks.gameChanged(false);
      return to;
    }
    case 'remove':
      quizzes.remove(msg.file);
      return true;
    case 'search':
      return (await searchTracks(String(msg.query ?? ''))).map((t) => toSong(t, 0, 20000));
    case 'enrich':
      return enrich(msg.song as Song, !!msg.withLyrics);
    default:
      throw new Error(`Onbekende editor-actie: ${msg.action}`);
  }
}

/**
 * Nummer aanvullen zoals bij het maken van een quiz: echt jaar (MusicBrainz), lyrics (LRCLIB) en startmoment (refrein).
 * Spotify-nummer op URI; YouTube-nummer (geen URI) via zoeken op titel en artiest, alleen voor jaar en hoes.
 */
async function enrich(s: Song, withLyrics: boolean): Promise<{ song: Song; lyrics?: { ms: number; text: string }[] }> {
  let t: Track | undefined = s.uri ? await trackByUri(s.uri) : verified(await searchTrack(s.title, s.artists[0] ?? '').catch(() => undefined), s.title, s.artists[0] ?? '');
  const out: Song = { ...s };
  if (!t) return { song: out };
  if (t.isrc) t.mbYear = await musicBrainzYear(t.isrc);
  t.year = t.mbYear && t.mbYear < t.spotifyYear ? t.mbYear : t.spotifyYear || t.mbYear || s.year;
  t.lyrics = await lyrics(t);
  Object.assign(out, { title: s.title || t.title, artists: s.artists.length ? s.artists : t.artists, year: t.year, cover: s.cover ?? t.cover });
  if (s.uri) out.startMs = chorusStart(t);
  if (!out.durationMs) out.durationMs = 20000;
  return { song: out, lyrics: withLyrics ? t.lyrics : undefined };
}

// ---------- quiz maken (prep als apart proces, zodat een fout de server niet meeneemt) ----------

const PREP = fileURLToPath(new URL('../prep/index.ts', import.meta.url));

function runPrep(msg: { link: string; name?: string; rounds?: string[]; perRound?: number; claude?: boolean }, log: (l: string) => void): Promise<{ file: string }> {
  const args = [String(msg.link)];
  if (msg.name) args.push('--name', String(msg.name));
  if (msg.rounds?.length) args.push('--rounds', msg.rounds.map(String).join(','));
  if (msg.perRound) args.push('--per-round', String(Math.max(1, Math.min(20, Number(msg.perRound)))));
  if (msg.claude === false) args.push('--no-claude');
  return new Promise((resolve, reject) => {
    // Zelfde node + tsx-loader als de server zelf.
    const child = spawn(...lowPriority(process.execPath, [...process.execArgv, PREP, ...args]), { cwd: process.cwd(), env: process.env });
    let file = '';
    let buf = '';
    const onData = (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop()!;
      for (const l of lines) {
        log(l);
        file ||= l.match(/Quiz opgeslagen: quizzes\/([a-z0-9-]+\.json)/)?.[1] ?? '';
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', reject);
    child.on('close', (code) => {
      if (buf) log(buf);
      if (code !== 0 || !file) return reject(new Error(`Maken mislukt (code ${code}); zie de regels hierboven`));
      quizzes.adopt(file, `${file}: gemaakt van playlist`);
      resolve({ file });
    });
  });
}

// ---------- medley-mixen opnieuw maken na opslaan ----------

const songsKey = (q: Question) => JSON.stringify(q.songs.map((s) => [s.uri, s.youtubeId, s.title, s.artists[0]]));

function remixChanged(file: string, before: Quiz | undefined, after: Quiz, hooks: EditHooks) {
  const old = new Map(before?.rounds.flatMap((r) => r.questions).map((q) => [q.id, songsKey(q)]) ?? []);
  // Ook live mixen opnieuw zodra ffmpeg er is (mix-bestand klinkt het best).
  const ffmpeg = hasFfmpeg();
  const todo = after.rounds.flatMap((r) => r.questions).filter((q) => q.type === 'medley' && q.songs.length >= 2 && (!q.mix || old.get(q.id) !== songsKey(q) || (ffmpeg && !q.mix.file)));
  if (!todo.length) return;
  const slug = file.replace(/\.json$/, '');
  return runJob('mix', `Medley-mix${todo.length > 1 ? 's' : ''} maken (${file})`, async (log) => {
    if (!ffmpeg) log('ffmpeg niet gevonden: de tv mixt live (voor een mix-bestand: sudo apt install ffmpeg)');
    const mixes = new Map<string, { key: string; mix: Question['mix'] }>();
    for (const q of todo) {
      const mix = await buildMix(q.songs, `media/${slug}/medley-${q.id}.mp3`, ffmpeg, log);
      log(`${q.songs.map((s) => s.title).join(' · ')}: ${mix?.file ? 'mix-bestand klaar' : mix ? 'live mix' : 'geen mix (nummers na elkaar)'}`);
      mixes.set(q.id!, { key: songsKey(q), mix });
    }
    // Opnieuw lezen: er kan intussen nog eens opgeslagen zijn. Alleen mixen bij ongewijzigde nummers zetten.
    const quiz = quizzes.read(file);
    for (const q of quiz.rounds.flatMap((r) => r.questions)) {
      const m = mixes.get(q.id!);
      if (m && m.key === songsKey(q)) (m.mix ? (q.mix = m.mix) : delete q.mix);
    }
    quizzes.save(file, quiz, `${file}: medley-mix bijgewerkt`);
    if (file === hooks.game.state.quizFile) hooks.gameChanged(hooks.game.applyQuiz(file, quiz));
    return { file, mixes: Object.fromEntries([...mixes].map(([id, m]) => [id, m.mix ?? null])) };
  });
}
