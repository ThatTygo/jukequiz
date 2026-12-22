import { api } from '../server/spotify.ts';
import { matchArtist, similarity } from '../server/grading.ts';

export interface Track {
  uri: string;
  title: string;
  artists: string[];
  cover?: string;
  spotifyYear: number;
  durationMs: number;
  isrc?: string;
  fromPlaylist: boolean;
  mbYear?: number;
  year: number;
  lyrics?: { ms: number; text: string }[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "Bohemian Rhapsody - Remastered 2011" → "Bohemian Rhapsody" */
export function cleanTitle(t: string): string {
  return t
    .replace(/\s+-\s+(from\b.*|.*\b(remaster|remastered|live|version|edit|mix|mono|stereo|single|radio|bonus|deluxe|anniversary|soundtrack)\b.*)$/i, '')
    .replace(/\s*[([][^)\]]*\b(remaster|remastered|feat\.?|ft\.?|with|live|version|edit|mono|stereo|parody)\b[^)\]]*[)\]]/gi, '')
    .trim();
}

function toTrack(t: any, fromPlaylist: boolean): Track | undefined {
  if (!t?.uri?.startsWith('spotify:track:') || t.is_local) return;
  const year = Number(String(t.album?.release_date ?? '').slice(0, 4)) || 0;
  return {
    uri: t.uri,
    title: cleanTitle(t.name),
    artists: (t.artists ?? []).map((a: any) => a.name),
    cover: t.album?.images?.[0]?.url,
    spotifyYear: year,
    year,
    durationMs: t.duration_ms,
    isrc: t.external_ids?.isrc,
    fromPlaylist,
  };
}

export function playlistId(url: string): string {
  const m = url.match(/playlist[/:]([A-Za-z0-9]{22})/);
  if (!m) throw new Error(`Geen Spotify-playlistlink: ${url}`);
  return m[1];
}

export async function fetchPlaylist(id: string): Promise<{ name: string; tracks: Track[] }> {
  const meta = await api(`/playlists/${id}?fields=name`);
  const tracks: Track[] = [];
  for (let url = `/playlists/${id}/items?limit=50`; url; ) {
    const page = await api(url);
    for (const it of page.items ?? []) {
      const t = toTrack(it.item ?? it.track, true); // veld heet sinds feb 2026 "item"
      if (t && !tracks.some((x) => x.uri === t.uri)) tracks.push(t);
    }
    url = page.next;
  }
  if (!tracks.length)
    throw new Error('Geen nummers gevonden. Spotify geeft alleen de inhoud van je eigen playlists: kopieer de playlist naar je eigen account.');
  return { name: meta.name, tracks };
}

/** Vrij zoeken (editor): max 10 nummers. */
export async function searchTracks(query: string): Promise<Track[]> {
  const r = await api(`/search?type=track&limit=10&q=${encodeURIComponent(query)}`);
  return (r.tracks?.items ?? []).flatMap((t: any) => toTrack(t, false) ?? []);
}

/** Eén nummer op URI (spotify:track:…). */
export async function trackByUri(uri: string): Promise<Track | undefined> {
  const id = uri.match(/^spotify:track:([A-Za-z0-9]{22})$/)?.[1];
  if (!id) throw new Error(`Geen Spotify-nummer: ${uri}`);
  return toTrack(await api(`/tracks/${id}`), false);
}

export async function searchTrack(title: string, artist: string): Promise<Track | undefined> {
  const q = encodeURIComponent(`track:${title} artist:${artist}`);
  const r = await api(`/search?type=track&limit=5&q=${q}`);
  return toTrack(r.tracks?.items?.[0], false);
}

// MusicBrainz: max 1 verzoek per seconde, met herkenbare User-Agent.
let lastMb = 0;
export async function musicBrainzYear(isrc: string): Promise<number | undefined> {
  await sleep(Math.max(0, lastMb + 1100 - Date.now()));
  lastMb = Date.now();
  try {
    const get = () => fetch(`https://musicbrainz.org/ws/2/recording?query=isrc:${isrc}&fmt=json`, {
      headers: { 'User-Agent': 'muziekquiz/0.1 (prive muziekquiz)' },
    });
    let r = await get();
    if (r.status === 503) await sleep(2000), (r = await get()); // "server busy": één keer opnieuw
    lastMb = Date.now();
    if (!r.ok) return;
    const j = await r.json();
    const years = (j.recordings ?? [])
      .map((rec: any) => Number(String(rec['first-release-date'] ?? '').slice(0, 4)))
      .filter((y: number) => y > 1900);
    return years.length ? Math.min(...years) : undefined;
  } catch {
    return;
  }
}

export function parseLrc(lrc: string): { ms: number; text: string }[] {
  return lrc
    .split('\n')
    .map((l) => l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/))
    .filter((m): m is RegExpMatchArray => !!m && !!m[3].trim())
    .map((m) => ({ ms: Math.round((Number(m[1]) * 60 + Number(m[2])) * 1000), text: m[3].trim() }));
}

/** LRCLIB begrenst het tempo: bij 429 even wachten en opnieuw. */
async function lrclib(path: string): Promise<any> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(`https://lrclib.net/api/${path}`);
    if (r.status === 429) { await sleep((Number(r.headers.get('Retry-After')) || 2 ** attempt * 2) * 1000); continue; }
    return r.ok ? r.json() : undefined;
  }
}

export async function lyrics(t: Track): Promise<{ ms: number; text: string }[] | undefined> {
  const q = new URLSearchParams({ artist_name: t.artists[0], track_name: t.title, duration: String(Math.round(t.durationMs / 1000)) });
  try {
    let j = await lrclib(`get?${q}`);
    if (!j?.syncedLyrics)
      j = (await lrclib(`search?${new URLSearchParams({ track_name: t.title, artist_name: t.artists[0] })}`))?.find((x: any) => x.syncedLyrics);
    return j?.syncedLyrics ? parseLrc(j.syncedLyrics) : undefined;
  } catch {
    return;
  }
}

/** Begin van het refrein: eerste keer dat de vaakst herhaalde regel klinkt (na 15 sec). */
export function chorusStart(t: Track): number {
  const lines = t.lyrics ?? [];
  const count = new Map<string, number>();
  for (const l of lines) count.set(l.text.toLowerCase(), (count.get(l.text.toLowerCase()) ?? 0) + 1);
  const best = [...count.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])[0]?.[0];
  const hit = lines.find((l) => l.text.toLowerCase() === best && l.ms > 15000);
  return hit ? Math.max(0, hit.ms - 2000) : Math.round(t.durationMs * 0.3);
}

/** Deezer-nummer met een fragment van 30 sec (voor medley-mixen). */
export async function deezerTrack(title: string, artist: string): Promise<number | undefined> {
  const queries = [`artist:"${artist}" track:"${title}"`, `${title} ${artist}`];
  for (const q of queries) {
    const r = await fetch(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=10`).then((x) => (x.ok ? x.json() : undefined)).catch(() => undefined);
    const hit = r?.data?.find((d: any) => d.preview && similarity(cleanTitle(d.title), title) >= 0.7 && matchArtist(artist, [d.artist?.name ?? '']) !== 'wrong');
    if (hit) return hit.id;
  }
}

/** Verse fragment-URL (Deezer-links verlopen na een tijdje, dus niet opslaan). */
export async function deezerPreviewUrl(id: number): Promise<string | undefined> {
  const j = await fetch(`https://api.deezer.com/track/${id}`).then((x) => (x.ok ? x.json() : undefined)).catch(() => undefined);
  return j?.preview || undefined;
}

/** Spotify-zoekresultaat alleen gebruiken als titel en artiest echt kloppen. */
export const verified = (t: Track | undefined, title: string, artist: string) =>
  t && similarity(t.title, title) >= 0.6 && matchArtist(artist, t.artists) !== 'wrong' ? t : undefined;
