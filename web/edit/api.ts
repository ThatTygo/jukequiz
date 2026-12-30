import type { Socket } from 'socket.io-client';
import type { Song } from '../../shared/types.ts';

/** Editor-actie naar de server (ack met { result } of { error }). */
export const makeCall =
  (socket: Socket) =>
  <T = any>(action: string, data: Record<string, unknown> = {}): Promise<T> =>
    new Promise((resolve, reject) =>
      socket.timeout(15 * 60 * 1000).emit('edit', { action, ...data }, (err: Error | null, r: { result?: T; error?: string }) =>
        err ? reject(new Error('Geen antwoord van de server')) : r.error ? reject(new Error(r.error)) : resolve(r.result as T),
      ),
    );

export type Call = ReturnType<typeof makeCall>;

/** Context-sleutel: nummer opzoeken op Spotify-URI (hoes, lengte), gezet door de editor. */
export const LOOKUP = Symbol('lookup');
export type Lookup = (uri: string) => Promise<{ cover?: string; trackMs?: number; title: string; artists: string[] } | undefined>;

/** "https://open.spotify.com/intl-nl/track/ID?si=…" of "spotify:track:ID" → "spotify:track:ID" (anders ongewijzigd). */
export function spotifyUri(v: string): string {
  const id = v.trim().match(/(?:spotify:track:|open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)([A-Za-z0-9]{22})/)?.[1];
  return id ? `spotify:track:${id}` : v.trim();
}

/** "Queen, David Bowie" → ["Queen", "David Bowie"] */
export const splitList = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

/** 83500 → "1:23.5" */
export function fmtTime(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const sec = s % 60;
  return `${Math.floor(s / 60)}:${sec < 10 ? '0' : ''}${Number.isInteger(sec) ? sec : sec.toFixed(1)}`;
}

/** "1:23.5" of "83.5" → 83500 (ongeldig → undefined) */
export function parseTime(v: string): number | undefined {
  const m = v.trim().match(/^(?:(\d+):)?(\d+(?:[.,]\d+)?)$/);
  if (!m) return undefined;
  return Math.round(((Number(m[1] ?? 0) * 60) + Number(m[2].replace(',', '.'))) * 1000);
}

export const emptySong = (): Song => ({ title: '', artists: [], year: 0, startMs: 0, durationMs: 20000 });
