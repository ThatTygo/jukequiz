// Live medley-mix (zonder ffmpeg op de server): in de browser vooraf uitrekenen met OfflineAudioContext
// en als WAV afspelen. Live mixen met Web Audio haperde en kraakte op tv's en zwakke laptops.
import type { Mix } from '../shared/types.ts';

const RATE = 44100;
const TARGET_RMS = 0.16; // ongeveer −16 dBFS: elk nummer even hard
const cache = new Map<string, Promise<string>>();

/** Object-URL van de uitgerekende mix (per mix maar één keer). */
export function renderMix(mix: Mix, fetchPreview: (id: number) => Promise<ArrayBuffer>): Promise<string> {
  const key = JSON.stringify([mix.deezerIds, mix.starts, mix.segMs, mix.offsetMs, mix.xfMs]);
  let p = cache.get(key);
  if (!p) {
    p = render(mix, fetchPreview);
    p.catch(() => cache.delete(key)); // mislukt: volgende keer opnieuw proberen
    cache.set(key, p);
  }
  return p;
}

async function render(mix: Mix, fetchPreview: (id: number) => Promise<ArrayBuffer>): Promise<string> {
  const total = ((mix.starts.at(-1) ?? 0) + mix.segMs) / 1000;
  const off = new OfflineAudioContext(2, Math.ceil(total * RATE), RATE);
  const bufs = await Promise.all(mix.deezerIds.map(async (id) => off.decodeAudioData(await fetchPreview(id))));
  // Begrenzer op het eind: overgangen en harde masters gaan nooit over 0 dB.
  const limiter = off.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 3;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  limiter.connect(off.destination);
  const seg = mix.segMs / 1000, xf = mix.xfMs / 1000, from = mix.offsetMs / 1000;
  bufs.forEach((buf, i) => {
    const level = Math.min(2.5, Math.max(0.3, TARGET_RMS / rms(buf, from, seg)));
    const src = off.createBufferSource();
    const gain = off.createGain();
    src.buffer = buf;
    src.connect(gain).connect(limiter);
    const at = mix.starts[i] / 1000;
    const fadeIn = i ? xf : 0.3, fadeOut = i < bufs.length - 1 ? xf : 0.8;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + fadeIn);
    gain.gain.setValueAtTime(level, at + seg - fadeOut);
    gain.gain.linearRampToValueAtTime(0, at + seg);
    src.start(at, from, seg);
  });
  const out = await off.startRendering();
  return URL.createObjectURL(new Blob([wav(out)], { type: 'audio/wav' }));
}

/** Gemiddelde luidheid (RMS) van het stuk dat in de mix komt. */
export function rms(buf: { numberOfChannels: number; sampleRate: number; length: number; getChannelData(c: number): Float32Array }, fromS: number, lenS: number): number {
  const a = Math.min(buf.length, Math.floor(fromS * buf.sampleRate)), b = Math.min(buf.length, a + Math.floor(lenS * buf.sampleRate));
  let sum = 0, n = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = a; i < b; i += 4) (sum += d[i] * d[i]), n++; // elke 4e sample is genoeg
  }
  return Math.sqrt(sum / Math.max(1, n)) || TARGET_RMS;
}

/** 16-bit PCM WAV. */
export function wav(buf: { numberOfChannels: number; sampleRate: number; length: number; getChannelData(c: number): Float32Array }): ArrayBuffer {
  const ch = buf.numberOfChannels, len = buf.length, bytes = len * ch * 2;
  const v = new DataView(new ArrayBuffer(44 + bytes));
  const str = (o: number, s: string) => [...s].forEach((x, i) => v.setUint8(o + i, x.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return v.buffer;
}
