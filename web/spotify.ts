import type { Mix, PlayCommand, PlayerPos, Song } from '../shared/types.ts';
import { ytPosition } from './youtube.ts';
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
const FREE = 6 * 60 * 60 * 1000; // "doorspelen": geen automatische stop

// Wat er nu speelt, voor de afspeelbalk in het host-paneel.
type Now = { qid?: string; song?: Song; mix?: Mix; frag: { start: number; end: number } };
let now: Now | undefined;
let last: PlayerPos | null = null;
let mixT0 = 0; // live mix: starttijd (performance.now)
let mixRunning = false;
const mixTotal = (mix: Mix) => (mix.starts.at(-1) ?? 0) + mix.segMs;
let sim: { t0: number; start: number; end: number; running: boolean } | undefined; // zonder Spotify: gesimuleerde positie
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
    const mine: NonNullable<typeof sim> = { t0, start: s.startMs, end: s.startMs + Math.min(s.durationMs, FREE), running: true };
    sim = mine;
    while (my === run && performance.now() - t0 < s.durationMs) await sleep(50);
    mine.running = false; // alleen dit fragment (een nieuw fragment heeft zijn eigen sim)
    mine.end = s.startMs + (performance.now() - t0);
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
  let checked = performance.now();
  while (my === run && performance.now() - t0 < s.durationMs) {
    await sleep(50);
    // Doorspelen (afspeelbalk): klaar zodra het nummer zelf afgelopen is.
    if (s.durationMs >= FREE && performance.now() - checked > 1000) {
      checked = performance.now();
      const st = await player.getCurrentState().catch(() => null);
      if (!st || st.paused) return;
    }
  }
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

async function playMix(mix: Mix, my: number, onPart: (i: number) => void, log?: Log, fromMs = 0) {
  stopMix();
  let t0: number;
  if (mix.file) {
    mixAudio = new Audio(`${mix.file}?key=${encodeURIComponent(hostKey)}`);
    await mixAudio.play();
    if (fromMs) mixAudio.currentTime = fromMs / 1000; // afspeelbalk: vanaf een punt
    t0 = performance.now() - fromMs;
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
  mixT0 = t0;
  mixRunning = true;
  log?.({ mix: mix.file ?? 'live', parts: mix.deezerIds.length });
  // Label wisselt halverwege de overgang naar het volgende nummer.
  const total = mixTotal(mix);
  let shown = -1;
  while (my === run && performance.now() - t0 < total && !(mixAudio?.ended ?? false)) {
    const t = performance.now() - t0;
    let i = 0;
    while (i + 1 < mix.starts.length && t >= mix.starts[i + 1] + mix.xfMs / 2) i++;
    if (i !== shown) onPart((shown = i));
    await sleep(100);
  }
  if (my === run) mixRunning = false; // niet die van een nieuwe mix uitzetten
}

/**
 * Speelt fragmenten achter elkaar. `onSegment` krijgt het label en (bij YouTube) het fragment om te tonen.
 * `fromMs` (afspeelbalk): het eerste fragment vanaf dat punt spelen en niet automatisch stoppen.
 */
export async function play(cmd: PlayCommand, onSegment: (label?: string, youtube?: Song) => void, log?: Log, fromMs?: number) {
  const my = ++run;
  try {
    if (cmd.mix) {
      now = { qid: cmd.qid, mix: cmd.mix, frag: { start: 0, end: mixTotal(cmd.mix) } };
      await player?.pause();
      await playMix(cmd.mix, my, (i) => onSegment(cmd.labels?.[i] ?? ''), log, cmd.mix.file ? fromMs : 0);
      return;
    }
    for (let i = 0; i < cmd.segments.length && my === run; i++) {
      const orig = cmd.segments[i];
      now = { qid: cmd.qid, song: orig, frag: { start: orig.startMs, end: orig.startMs + orig.durationMs } };
      const s = fromMs !== undefined && i === 0 ? { ...orig, startMs: fromMs, durationMs: FREE } : orig;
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

/** Afspeelbalk: vanaf `fromMs` spelen. Wat al klonk bij deze vraag, anders het standaardfragment (`fallback`). */
export function playFrom(fromMs: number, fallback: PlayCommand | undefined, onSegment: (label?: string, youtube?: Song) => void, log?: Log) {
  const same = now && fallback && now.qid === fallback.qid;
  const cmd: PlayCommand | undefined = same
    ? { qid: now!.qid, segments: now!.song ? [now!.song] : [], mix: now!.mix }
    : fallback && { qid: fallback.qid, segments: fallback.segments.slice(0, 1), mix: fallback.mix };
  if (!cmd || (!cmd.mix && !cmd.segments.length)) return Promise.resolve();
  return play(cmd, onSegment, log, fromMs);
}

/** Positie voor de afspeelbalk (null = er is nog niets gespeeld). */
export async function position(): Promise<PlayerPos | null> {
  if (!now) return null;
  const base = {
    qid: now.qid,
    title: now.mix ? 'Medley-mix' : `${now.song!.title} – ${now.song!.artists[0] ?? ''}`,
    fragStart: now.frag.start,
    fragEnd: now.frag.end,
    seekable: !now.mix || !!now.mix.file,
  };
  let p: { positionMs: number; durationMs: number; playing: boolean } | undefined;
  if (now.mix) {
    if (mixAudio) p = { positionMs: mixAudio.currentTime * 1000, durationMs: (mixAudio.duration || 0) * 1000 || mixTotal(now.mix), playing: !mixAudio.paused };
    else if (!now.mix.file && mixRunning) p = { positionMs: performance.now() - mixT0, durationMs: mixTotal(now.mix), playing: true };
  } else if (now.song!.youtubeId) {
    p = ytPosition();
  } else if (!player && sim) {
    p = { positionMs: sim.running ? sim.start + performance.now() - sim.t0 : sim.end, durationMs: 0, playing: sim.running };
  } else {
    const st = await player?.getCurrentState().catch(() => null);
    const cur = st?.track_window?.current_track;
    if (st && cur && (cur.uri === now.song!.uri || cur.linked_from?.uri === now.song!.uri)) p = { positionMs: st.position, durationMs: st.duration, playing: !st.paused };
  }
  // Niets meer te meten (fragment klaar, speler weg): laatste stand, gepauzeerd.
  last = p ? { ...base, ...p } : last && last.qid === base.qid && last.title === base.title ? { ...last, playing: false } : { ...base, positionMs: base.fragStart, durationMs: 0, playing: false };
  return last;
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
