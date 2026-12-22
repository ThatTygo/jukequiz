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
