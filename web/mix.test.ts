import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rms, wav } from './mix.ts';

const buf = (data: number[][], sampleRate = 8) => ({ numberOfChannels: data.length, sampleRate, length: data[0].length, getChannelData: (c: number) => Float32Array.from(data[c]) });

test('wav: 16-bit stereo, interleaved and clamped', () => {
  const out = new DataView(wav(buf([[0, 1, 2], [0, -1, -2]])));
  assert.equal(out.byteLength, 44 + 3 * 2 * 2);
  assert.equal(String.fromCharCode(out.getUint8(0), out.getUint8(1), out.getUint8(2), out.getUint8(3)), 'RIFF');
  assert.equal(out.getUint16(22, true), 2); // kanalen
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => out.getInt16(44 + i * 2, true)), [0, 32767, -32768, 32767, -32768]); // >1 begrensd
});

test('rms: only the part that ends up in the mix', () => {
  const loud = Array.from({ length: 16 }, (_, i) => (i < 8 ? 0 : 0.5));
  assert.equal(rms(buf([loud]), 1, 1), 0.5);
  assert.equal(rms(buf([new Array(16).fill(0)]), 0, 1), 0.16); // stilte: niet versterken tot oneindig
});
