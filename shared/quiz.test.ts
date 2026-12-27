import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkQuestion, checkRound } from './quiz.ts';
import type { Question, Song } from './types.ts';

const s = (title: string, year = 1980): Song => ({ title, artists: ['A'], year, uri: 'spotify:track:x', startMs: 0, durationMs: 20000 });

test('checkQuestion finds problems per type', () => {
  assert.deepEqual(checkQuestion({ type: 'title_artist', songs: [s('x')] }), []);
  assert.match(checkQuestion({ type: 'title_artist', songs: [{ ...s('x'), year: 0 }] }).join(), /geen jaar/);
  assert.match(checkQuestion({ type: 'title_artist', songs: [{ ...s('x'), uri: undefined }] }).join(), /bron/);
  assert.match(checkQuestion({ type: 'year_order', songs: [s('a'), s('b')] }).join(), /3 nummers/);
  assert.match(checkQuestion({ type: 'lyrics_finish', songs: [s('a')] }).join(), /zin/);
  assert.match(checkQuestion({ type: 'rebus', songs: [s('a')] }).join(), /puzzel/);
  assert.match(checkQuestion({ type: 'translated', songs: [s('a')], lines: [''] }).join(), /regels/);
  assert.match(checkQuestion({ type: 'year_decade', songs: [s('a', 1985)], options: [1950, 1960, 1970, 1990] }).join(), /1980/);
  assert.deepEqual(checkQuestion({ type: 'year_decade', songs: [s('a', 1985)], options: [1960, 1970, 1980, 1990] }), []);
  assert.match(checkQuestion({ type: 'parody', songs: [s('a')] }).join(), /parodie/);
  const medley: Question = { type: 'medley', songs: [s('a')] };
  assert.match(checkQuestion(medley).join(), /2 tot 6/);
});

test('checkRound', () => {
  assert.match(checkRound({ type: 'timeline', title: 't', questions: [] }).join(), /zonder vragen.*startkaarten/);
});

test('introClip: until the first sung line, capped; early singing is flagged', async () => {
  const { introClip } = await import('./quiz.ts');
  const l = (...ms: number[]) => ms.map((m, i) => ({ ms: m, text: `regel ${i}` }));
  assert.deepEqual(introClip(l(12_000, 15_000)), { durationMs: 11_700, early: false });
  assert.deepEqual(introClip(l(65_000)), { durationMs: 30_000, early: false }); // lange intro: max 30 sec
  assert.deepEqual(introClip([{ ms: 1000, text: ' ' }, ...l(9000)]), { durationMs: 8700, early: false }); // lege regels tellen niet
  assert.deepEqual(introClip(l(500, 6000)), { durationMs: 5700, early: true }); // meteen zingen: tot regel 2
  assert.deepEqual(introClip(l(0, 30_000)), { durationMs: 10_000, early: true }); // max 10 sec
  const credit = [{ ms: 0, text: '☆Nirvana - Smells Like Teen Spirit' }, { ms: 500, text: 'Nirvana - Smells Like Teen Spirit' }, { ms: 900, text: '♪' }, ...l(34_600)];
  assert.deepEqual(introClip(credit, { title: 'Smells Like Teen Spirit', artists: ['Nirvana'] }), { durationMs: 30_000, early: false });
  assert.equal(introClip(undefined), undefined);
  assert.equal(introClip([]), undefined);
});

test('checkQuestion: intro', () => {
  assert.deepEqual(checkQuestion({ type: 'intro', songs: [{ ...s('a'), startMs: 0, durationMs: 12_000 }] }), []);
  assert.match(checkQuestion({ type: 'intro', songs: [{ ...s('a'), startMs: 5000 }] }).join(), /0:00/);
  assert.match(checkQuestion({ type: 'intro', songs: [{ ...s('a'), startMs: 0, durationMs: 3000 }] }).join(), /meteen gezongen/);
});

test('custom style: validated and turned into CSS variables', async () => {
  const { validCustom, customVars } = await import('./styles.ts');
  const ok = { page: '#123456', page2: '#0A0B0C', background: 'gradient', accent: '#ff0000', brand: '#111111', ink: '#222222', app: '#fafafa', font: 'serif', radius: 99, onPage: 'auto' };
  const c = validCustom(ok);
  assert.equal(c.radius, 16);
  assert.equal(c.page2, '#0a0b0c');
  const v = customVars(c);
  assert.equal(v['--on-page'], '#ffffff'); // donkere achtergrond → witte tekst
  assert.equal(v['--page-bg'], 'linear-gradient(135deg, #123456, #0a0b0c) fixed');
  assert.equal(v['--accent-soft'], '#ffe0e0');
  assert.equal(customVars({ ...c, page: '#f5f5f5' })['--on-page'], '#111111'); // lichte achtergrond → donkere tekst
  for (const bad of [{ ...ok, accent: 'red;}body{' }, { ...ok, font: 'comic' }, { ...ok, background: 'url(x)' }, null]) assert.throws(() => validCustom(bad));
});

test('translations: repetitive lines are flagged and avoided', async () => {
  const { isRepetitive, translateChunk } = await import('./quiz.ts');
  const { pickVariant } = await import('../prep/build.ts');
  assert.ok(isRepetitive(['nee nee nee', 'nee nee nee', 'nee nee', 'nee']));
  assert.ok(!isRepetitive(['ik loop door de stad', 'de regen valt op mij', 'niemand ziet me staan', 'maar ik voel me vrij']));
  assert.match(checkQuestion({ type: 'translated', songs: [s('a')], lines: ['nee nee nee', 'nee nee nee'] }).join(), /herhalend/);
  const lyr = ['oh oh oh', 'nee nee nee', 'nee nee nee', 'nee nee nee', 'nee nee nee', 'ik loop door de stad', 'de regen valt op mij', 'niemand ziet me staan', 'maar ik voel me vrij'].map((text, i) => ({ ms: i * 1000, text }));
  const chunk = translateChunk(lyr, 1000);
  assert.ok(!isRepetitive(chunk) && chunk.includes('ik loop door de stad'), chunk.join(' / '));
  assert.deepEqual(translateChunk(lyr.slice(0, 2), 0), ['oh oh oh', 'nee nee nee']); // te kort: dan maar wat er is
  assert.ok(!isRepetitive(['Ik ben zo opgewonden, en ik kan het niet verbergen', 'Ik ben zo opgewonden, en ik kan het niet verbergen', 'En ik weet, ik weet, ik weet, ik wil jou']));
  assert.equal(pickVariant({ literal: ['nee', 'nee nee'], chain: ['ik loop door de stad', 'de regen valt op mij'] }, 0), 'chain');
  assert.equal(pickVariant({ literal: ['ik loop door de stad', 'de regen valt op mij'], chain: ['ja ik loop door de stad', 'de regen valt op mij'] }, 1), 'chain');
  assert.equal(pickVariant({}, 0), undefined);
});

test('mergeSettings: later layers win, bad values are clamped or ignored', async () => {
  const { mergeSettings, DEFAULT_SETTINGS } = await import('./settings.ts');
  assert.deepEqual(mergeSettings(), DEFAULT_SETTINGS);
  const s = mergeSettings({ redPenalty: 4, style: 'disco' }, { redPenalty: 999, timer: { on: true, seconds: 1 }, style: 'nope', points: { year_exact: 3, hack: 5 }, clipSeconds: 'x' });
  assert.equal(s.redPenalty, 50);
  assert.deepEqual(s.timer, { on: true, seconds: 5, autoClose: true });
  assert.equal(s.style, 'disco');
  assert.deepEqual(s.points, { year_exact: 3 });
  assert.equal(s.clipSeconds, 0);
});
