// Editor-acties (via de host-socket, dus alleen met de host-sleutel).
import type { Quiz, Song } from '../shared/types.ts';
import { chorusStart, lyrics, musicBrainzYear, searchTrack, searchTracks, trackByUri, verified, type Track } from '../prep/sources.ts';
import { song as toSong } from '../prep/build.ts';
import * as game from './game.ts';
import * as quizzes from './quizzes.ts';

export interface EditHooks {
  /** De geladen quiz is aangepast: opnieuw uitzenden; `pause` als de tv moet stoppen. */
  gameChanged(pause: boolean): void;
}

export async function handleEdit(msg: { action: string; [k: string]: any }, hooks: EditHooks): Promise<unknown> {
  switch (msg.action) {
    case 'list':
      return { quizzes: quizzes.list(), backup: quizzes.backup, loaded: game.state.quizFile, phase: game.state.phase };
    case 'read':
      return quizzes.read(msg.file);
    case 'save': {
      const quiz = msg.quiz as Quiz;
      quizzes.save(msg.file, quiz, msg.message || undefined);
      if (msg.file === game.state.quizFile) hooks.gameChanged(game.applyQuiz(msg.file, quiz));
      return { quiz: quizzes.read(msg.file) };
    }
    case 'history':
      return quizzes.history(msg.file);
    case 'restore': {
      const quiz = quizzes.restore(msg.file, msg.rev);
      if (msg.file === game.state.quizFile) hooks.gameChanged(game.applyQuiz(msg.file, quiz));
      return quiz;
    }
    case 'createEmpty':
      return quizzes.createEmpty(String(msg.title ?? ''));
    case 'copy':
      return quizzes.copy(msg.file, String(msg.title ?? ''));
    case 'rename': {
      const to = quizzes.rename(msg.file, msg.to);
      if (game.state.quizFile === msg.file) (game.state.quizFile = to), hooks.gameChanged(false);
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
