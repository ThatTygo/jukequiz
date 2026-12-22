import type { Mix, PlayCommand, Song } from '../shared/types.ts';
import { hostKey } from './key.ts';

const keyHeader = { 'x-host-key': hostKey };

declare global {
  interface Window { onSpotifyWebPlaybackSDKReady: () => void; Spotify: any }
}

let cached = { token: '', until: 0 };
async function token(): Promise<string> {
  if (Date.now() < cached.until) return cached.token; // scheelt een rondje naar de server per fragment
  const r = await fetch('/api/spotify-token', { headers: keyHeader });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Geen Spotify-token (open het tv-scherm via de link met sleutel uit de terminal)');
  cached = { token: j.token, until: Date.now() + 5 * 60 * 1000 };
  return j.token;
}

const VOLUME = 0.8;
export type Log = (msg: Record<string, unknown>) => void;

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
export function startPlayer(name = 'Muziekquiz'): Promise<void> {
  player = new window.Spotify.Player({ name, getOAuthToken: (cb: (t: string) => void) => token().then(cb, () => {}), volume: VOLUME });
  player.activateElement();
  return new Promise((resolve, reject) => {
    player.addListener('ready', ({ device_id }: { device_id: string }) => ((deviceId = device_id), resolve()));
    for (const e of ['initialization_error', 'authentication_error', 'account_error'])
      player.addListener(e, ({ message }: { message: string }) => ((player = undefined), reject(new Error(`${e}: ${message}`))));
    token().then(() => player?.connect(), (e) => ((player = undefined), reject(e)));
  });
}

/** Speelt één fragment. Volume staat op 0 tot het juiste stuk echt klinkt (Spotify speelt bij het laden soms even vanaf 0:00). */
async function playSpotify(s: Song, my: number, onAudible: () => void, log?: Log) {
  if (!player) {
    // tv draait zonder Spotify (testmodus): alleen de tijd laten lopen
    onAudible();
    const t0 = performance.now();
    while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
    return;
  }
  const requested = performance.now();
  await player.setVolume(0);
  let r: Response;
  for (let attempt = 0; ; attempt++) {
    r = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ uris: [s.uri], position_ms: s.startMs }),
    });
    if (r.status !== 429 || attempt >= 3 || my !== run) break;
    await sleep((Number(r.headers.get('Retry-After')) || 1) * 1000); // te veel verzoeken: even wachten
  }
  if (!r.ok) {
    await player.setVolume(VOLUME);
    throw new Error(`Afspelen mislukt: ${r.status} ${await r.text()}`);
  }
  // Wacht tot het NIEUWE nummer op de goede plek speelt; meet de duur daarna lokaal.
  let t0 = 0;
  for (let i = 0; i < 100 && my === run; i++) {
    const st = await player.getCurrentState();
    const cur = st?.track_window?.current_track;
    const isNew = cur && (cur.uri === s.uri || cur.linked_from?.uri === s.uri) && st.position >= s.startMs - 500 && st.position < s.startMs + 5000;
    if (st && !st.paused && isNew) {
      t0 = performance.now() - Math.max(0, st.position - s.startMs);
      break;
    }
    await sleep(50);
  }
  log?.({ uri: s.uri, loadMs: Math.round(performance.now() - requested), detected: !!t0 });
  if (!t0) t0 = performance.now();
  await player.setVolume(VOLUME);
  onAudible();
  while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
  if (my === run) await player.pause(); // strakke knip voor het volgende fragment
}

// Medley-mix: kant-en-klaar mp3-bestand, of live gemixt uit Deezer-fragmenten met Web Audio.
let ctx: AudioContext | undefined;
let mixAudio: HTMLAudioElement | undefined;
let mixSources: AudioBufferSourceNode[] = [];

function stopMix() {
  mixAudio?.pause();
  mixAudio = undefined;
  for (const src of mixSources) {
    try { src.stop(); } catch {}
  }
  mixSources = [];
}

async function playMix(mix: Mix, my: number, onPart: (i: number) => void, log?: Log) {
  stopMix();
  let t0: number;
  if (mix.file) {
    mixAudio = new Audio(`${mix.file}?key=${encodeURIComponent(hostKey)}`);
    await mixAudio.play();
    t0 = performance.now();
  } else {
    ctx ??= new AudioContext();
    await ctx.resume();
    const c = ctx;
    const bufs = await Promise.all(
      mix.deezerIds.map(async (id) => {
        const r = await fetch(`/api/preview/${id}`, { headers: keyHeader });
        if (!r.ok) throw new Error(`Deezer-fragment ${id} niet beschikbaar (${r.status})`);
        return c.decodeAudioData(await r.arrayBuffer());
      }),
    );
    if (my !== run) return;
    const start = c.currentTime + 0.1, seg = mix.segMs / 1000, xf = mix.xfMs / 1000;
    bufs.forEach((buf, i) => {
      const src = c.createBufferSource();
      const gain = c.createGain();
      src.buffer = buf;
      src.connect(gain).connect(c.destination);
      const at = start + mix.starts[i] / 1000;
      const fadeIn = i ? xf : 0.3, fadeOut = i < bufs.length - 1 ? xf : 0.8;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(1, at + fadeIn);
      gain.gain.setValueAtTime(1, at + seg - fadeOut);
      gain.gain.linearRampToValueAtTime(0, at + seg);
      src.start(at, mix.offsetMs / 1000, seg);
      mixSources.push(src);
    });
    t0 = performance.now() + 100;
  }
  log?.({ mix: mix.file ?? 'live', parts: mix.deezerIds.length });
  // Label wisselt halverwege de overgang naar het volgende nummer.
  const total = mix.starts.at(-1)! + mix.segMs;
  let shown = -1;
  while (my === run && performance.now() - t0 < total) {
    const t = performance.now() - t0;
    let i = 0;
    while (i + 1 < mix.starts.length && t >= mix.starts[i + 1] + mix.xfMs / 2) i++;
    if (i !== shown) onPart((shown = i));
    await sleep(100);
  }
}

/** Speelt fragmenten achter elkaar. `onSegment` krijgt het label en (bij YouTube) het fragment om te tonen. */
export async function play(cmd: PlayCommand, onSegment: (label?: string, youtube?: Song) => void, log?: Log) {
  const my = ++run;
  try {
    if (cmd.mix) {
      await player?.pause();
      await playMix(cmd.mix, my, (i) => onSegment(cmd.labels?.[i] ?? ''), log);
      return;
    }
    for (let i = 0; i < cmd.segments.length && my === run; i++) {
      const s = cmd.segments[i];
      if (s.youtubeId) {
        await player?.pause();
        onSegment(cmd.labels?.[i] ?? '', s);
        const t0 = performance.now();
        while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
      } else {
        await playSpotify(s, my, () => onSegment(cmd.labels?.[i] ?? ''), log); // '' = speelt, zonder label
      }
    }
  } finally {
    if (my === run) {
      onSegment();
      stopMix();
      await player?.pause();
    }
  }
}

export async function pause() {
  run++;
  stopMix();
  await player?.pause();
  await player?.setVolume(VOLUME);
}

export async function resume() {
  await player?.setVolume(VOLUME);
  await player?.resume();
}
