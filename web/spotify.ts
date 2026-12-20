import type { PlayCommand, Song } from '../shared/types.ts';

declare global {
  interface Window { onSpotifyWebPlaybackSDKReady: () => void; Spotify: any }
}

async function token(): Promise<string> {
  const r = await fetch('/api/spotify-token');
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Geen Spotify-token (open het tv-scherm op 127.0.0.1)');
  return j.token;
}

let player: any;
let deviceId = '';
let run = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** SDK vooraf laden, zodat startPlayer() binnen de klik zelf kan lopen. */
export function loadSdk(): Promise<void> {
  return new Promise((resolve) => {
    window.onSpotifyWebPlaybackSDKReady = resolve;
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    document.head.appendChild(s);
  });
}

/** Moet synchroon vanuit een klik starten (browser-autoplay), na loadSdk(). */
export function startPlayer(): Promise<void> {
  player = new window.Spotify.Player({ name: 'Muziekquiz', getOAuthToken: (cb: (t: string) => void) => token().then(cb, () => {}), volume: 0.8 });
  player.activateElement();
  return new Promise((resolve, reject) => {
    player.addListener('ready', ({ device_id }: { device_id: string }) => ((deviceId = device_id), resolve()));
    for (const e of ['initialization_error', 'authentication_error', 'account_error'])
      player.addListener(e, ({ message }: { message: string }) => ((player = undefined), reject(new Error(`${e}: ${message}`))));
    token().then(() => player?.connect(), (e) => ((player = undefined), reject(e)));
  });
}

async function playSpotify(s: Song, my: number) {
  if (!player) {
    // tv draait zonder Spotify (testmodus): alleen de tijd laten lopen
    const t0 = performance.now();
    while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
    return;
  }
  const r = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ uris: [s.uri], position_ms: s.startMs }),
  });
  if (!r.ok) throw new Error(`Afspelen mislukt: ${r.status} ${await r.text()}`);
  // Wacht tot het echt speelt, meet dan de duur lokaal (de SDK-positie wordt niet continu bijgewerkt).
  let t0 = 0;
  for (let i = 0; i < 50 && my === run; i++) {
    const st = await player.getCurrentState();
    const cur = st?.track_window?.current_track;
    // Pas meten als het NIEUWE nummer speelt, niet het vorige dat nog doorloopt.
    const isNew = cur && (cur.uri === s.uri || cur.linked_from?.uri === s.uri) && Math.abs(st.position - s.startMs) < 5000;
    if (st && !st.paused && isNew) {
      t0 = performance.now() - Math.max(0, st.position - s.startMs);
      break;
    }
    await sleep(100);
  }
  if (!t0) t0 = performance.now();
  while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
}

/** Speelt fragmenten achter elkaar. `onSegment` krijgt het label en (bij YouTube) het fragment om te tonen. */
export async function play(cmd: PlayCommand, onSegment: (label?: string, youtube?: Song) => void) {
  const my = ++run;
  try {
    for (let i = 0; i < cmd.segments.length && my === run; i++) {
      const s = cmd.segments[i];
      if (s.youtubeId) {
        await player?.pause();
        onSegment(cmd.labels?.[i] ?? "", s);
        const t0 = performance.now();
        while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
      } else {
        onSegment(cmd.labels?.[i] ?? ""); // "" = speelt, zonder label
        await playSpotify(s, my);
      }
    }
  } finally {
    if (my === run) {
      onSegment();
      await player?.pause();
    }
  }
}

export async function pause() {
  run++;
  await player?.pause();
}

export async function resume() {
  await player?.resume();
}
