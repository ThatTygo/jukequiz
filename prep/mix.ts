import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Mix, Song } from '../shared/types.ts';
import { deezerPreviewUrl, deezerTrack } from './sources.ts';

export const MIX = { segMs: 9000, offsetMs: 6000, xfMs: 2000 };

export const hasFfmpeg = () => spawnSync('ffmpeg', ['-version']).status === 0;

/** Begintijden (ms) van elk nummer in de mix: elk volgend nummer begint `xfMs` voor het einde van het vorige. */
export function mixStarts(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i * (MIX.segMs - MIX.xfMs));
}

/** ffmpeg: stukje uit elk fragment, per stuk even hard maken, dan achter elkaar met crossfades. */
export function ffmpegArgs(files: string[], out: string): string[] {
  const args = ['-y', '-loglevel', 'error'];
  for (const f of files) args.push('-ss', String(MIX.offsetMs / 1000), '-t', String(MIX.segMs / 1000), '-i', f);
  const xf = MIX.xfMs / 1000;
  const parts = files.map((_, i) => `[${i}:a]loudnorm=I=-14:TP=-1.5,aresample=44100[n${i}];`);
  let graph = parts.join('');
  let last = '[n0]';
  for (let i = 1; i < files.length; i++) {
    graph += `${last}[n${i}]acrossfade=d=${xf}:c1=tri:c2=tri[x${i}];`;
    last = `[x${i}]`;
  }
  const total = (mixStarts(files.length).at(-1)! + MIX.segMs) / 1000;
  graph += `${last}afade=t=in:d=0.3,afade=t=out:st=${total - 0.8}:d=0.8[out]`;
  args.push('-filter_complex', graph, '-map', '[out]', '-ac', '2', '-b:a', '192k', out);
  return args;
}

const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(0, 300)))));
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
    await run('ffmpeg', ffmpegArgs(files, outPath));
    mix.file = `/${outPath}`;
  } catch (e) {
    warn(`Mix-bestand maken mislukt (${e instanceof Error ? e.message : e}); de tv mixt deze medley live`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return mix;
}
