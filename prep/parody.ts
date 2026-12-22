import type { Question, Song } from '../shared/types.ts';
import { normalize } from '../server/grading.ts';
import { askClaude } from './claude.ts';
import { clip, song } from './build.ts';
import { parodyPrompt } from './prompts.ts';
import { musicBrainzYear, searchTrack, verified } from './sources.ts';

/** Vraagt Claude om parodieën (met webzoeken). Vraagt er een paar extra, zodat er te kiezen valt. */
export const askParodies = (context: { title: string; artists: string[] }[], count: number, extra = '') =>
  askClaude('parodieën', parodyPrompt(context.slice(0, 80), count + 5, extra), (x): x is any[] => Array.isArray(x), true);

/** Zet Claude's suggesties om in vragen. Eerst maximaal één per parodie-artiest, daarna pas aanvullen. */
export async function parodyQuestions(parodies: any[] | undefined, count: number, warn: (m: string) => void): Promise<Question[]> {
  const out: Question[] = [];
  const usedArtists = new Set<string>();
  const skipped: any[] = [];
  const candidates = (parodies ?? []).filter((p) => p?.original?.title && p?.parody?.title);
  for (const pass of [candidates, skipped]) {
    for (const p of pass) {
      if (out.length >= count) return out;
      const artist = normalize(String(p.parody.artist ?? ''));
      if (pass === candidates && usedArtists.has(artist)) { skipped.push(p); continue; }
      const q = await toQuestion(p, warn);
      if (q) out.push(q), usedArtists.add(artist);
    }
  }
  return out;
}

async function toQuestion(p: any, warn: (m: string) => void): Promise<Question | undefined> {
  const orig = verified(await searchTrack(p.original.title, p.original.artist).catch(() => undefined), p.original.title, p.original.artist);
  if (!orig) return warn(`Parodie overgeslagen, origineel niet op Spotify: ${p.original.title} – ${p.original.artist}`), undefined;
  if (orig.isrc) orig.mbYear = await musicBrainzYear(orig.isrc);
  orig.year = orig.mbYear && orig.mbYear < orig.spotifyYear ? orig.mbYear : orig.spotifyYear;
  const claudeYear = Number(p.original.year);
  if (claudeYear > 1900 && claudeYear !== orig.year) {
    if (Math.abs(claudeYear - orig.year) >= 2) warn(`Jaar aangepast: ${orig.title} – ${orig.artists[0]}: ${orig.year} → ${claudeYear} (origineel van parodie)`);
    orig.year = claudeYear;
  }
  const startMs = (Number(p.startSeconds) || 30) * 1000;
  const onSpotify = verified(await searchTrack(p.parody.title, p.parody.artist).catch(() => undefined), p.parody.title, p.parody.artist);
  let play: Song | undefined;
  if (onSpotify) play = song(onSpotify, startMs, 25000);
  else if (typeof p.youtubeId === 'string' && /^[\w-]{11}$/.test(p.youtubeId)) {
    play = { youtubeId: p.youtubeId, title: p.parody.title, artists: [p.parody.artist], year: 0, startMs, durationMs: 25000 };
    warn(`Parodie via YouTube, controleer de video: ${p.parody.title} → https://youtu.be/${p.youtubeId}?t=${startMs / 1000}`);
  }
  return play && { type: 'parody', play, songs: [clip(orig)] };
}
