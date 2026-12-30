import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Mix, Song } from '../shared/types.ts';
import { deezerPreviewUrl, deezerTrack } from './sources.ts';
import { lowPriority } from './lowprio.ts';

export const MIX = { segMs: 9000, offsetMs: 6000, xfMs: 2000 };

export const hasFfmpeg = () => spawnSync('ffmpeg', ['-version']).status === 0;

/** Begintijden (ms) van elk nummer in de mix: elk volgend nummer begint `xfMs` voor het einde van het vorige. */
export function mixStarts(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i * (MIX.segMs - MIX.xfMs));
}

const TARGET_LUFS = -14;
// Zuinig met geheugen (VPS met 1 GB): één thread, geen loudnorm (die rekent intern op 192 kHz, voor alle nummers tegelijk).
const LOW_MEM = ['-threads', '1', '-filter_threads', '1'];
const cut = (f: string) => ['-ss', String(MIX.offsetMs / 1000), '-t', String(MIX.segMs / 1000), '-i', f];

/** Volumecorrectie (dB) voor een fragment, gemeten op het stuk dat in de mix komt. */
export function gainFor(lufs: number | undefined): number {
  return lufs === undefined || !Number.isFinite(lufs) || lufs < -60 ? 0 : Math.max(-12, Math.min(12, TARGET_LUFS - lufs));
}

/** Luidheid (LUFS) van het stuk dat in de mix komt; los per bestand, dus weinig geheugen. */
export async function measureLufs(file: string): Promise<number | undefined> {
  const err = await run('ffmpeg', ['-hide_banner', '-nostats', ...LOW_MEM, ...cut(file), '-af', 'ebur128=framelog=quiet', '-f', 'null', '-']);
  const m = [...err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1);
  return m ? Number(m[1]) : undefined;
}

/** ffmpeg: stukje uit elk fragment, met eigen volumecorrectie, achter elkaar met crossfades, dan begrensd. */
export function ffmpegArgs(files: string[], out: string, gainsDb: number[] = []): string[] {
  const args = ['-y', '-loglevel', 'error', ...LOW_MEM];
  for (const f of files) args.push(...cut(f));
  const xf = MIX.xfMs / 1000;
  let graph = files.map((_, i) => `[${i}:a]volume=${(gainsDb[i] ?? 0).toFixed(1)}dB,aresample=44100[n${i}];`).join('');
  let last = '[n0]';
  for (let i = 1; i < files.length; i++) {
    graph += `${last}[n${i}]acrossfade=d=${xf}:c1=tri:c2=tri[x${i}];`;
    last = `[x${i}]`;
  }
  const total = (mixStarts(files.length).at(-1)! + MIX.segMs) / 1000;
  graph += `${last}alimiter=limit=0.84:level=false,afade=t=in:d=0.3,afade=t=out:st=${total - 0.8}:d=0.8[out]`;
  args.push('-filter_complex', graph, '-map', '[out]', '-ac', '2', '-b:a', '192k', out);
  return args;
}

/** Draait een commando; geeft stderr terug (ffmpeg meldt daar ook zijn metingen). */
const run = (cmd: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    const p = spawn(...lowPriority(cmd, args), { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(err.slice(-300)))));
  });

/**
 * Mix voor een medley. Met ffmpeg: mp3 in `media/…` (file gezet).
 * Zonder ffmpeg, of als dat mislukt: alleen de Deezer-nummers; de tv mixt dan live.
 * Undefined als een nummer niet bij Deezer staat.
 */
export async function buildMix(songs: Song[], outPath: string, ffmpeg: boolean, warn: (m: string) => void): Promise<Mix | undefined> {
  const deezerIds: number[] = [];
  for (const s of songs) {
    const id = await deezerTrack(s.title, s.artists[0]);
    if (!id) return warn(`Medley zonder mix: "${s.title} – ${s.artists[0]}" niet gevonden bij Deezer`), undefined;
    deezerIds.push(id);
  }
  const mix: Mix = { deezerIds, starts: mixStarts(songs.length), ...MIX };
  if (!ffmpeg) return mix;
  const dir = mkdtempSync(join(tmpdir(), 'muziekquiz-'));
  try {
    const files: string[] = [];
    for (const [i, id] of deezerIds.entries()) {
      const url = await deezerPreviewUrl(id);
      if (!url) throw new Error(`geen fragment voor Deezer-nummer ${id}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`fragment downloaden mislukt (${res.status})`);
      const f = join(dir, `${i}.mp3`);
      writeFileSync(f, Buffer.from(await res.arrayBuffer()));
      files.push(f);
    }
    mkdirSync(dirname(outPath), { recursive: true });
    const gains: number[] = [];
    for (const f of files) gains.push(gainFor(await measureLufs(f).catch(() => undefined))); // na elkaar: weinig geheugen
    await run('ffmpeg', ffmpegArgs(files, outPath, gains));
    mix.file = `/${outPath}`;
  } catch (e) {
    warn(`Mix-bestand maken mislukt (${e instanceof Error ? e.message : e}); de tv mixt deze medley live`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return mix;
}
