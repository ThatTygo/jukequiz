import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chorusStart, cleanTitle, parseLrc, playlistId, type Track } from './sources.ts';
import { anagram, decadeOptions, hasIntro, introQuestion, lyricsQuestion, missingPuzzle, picker } from './build.ts';
import { extractJson } from './claude.ts';

const track = (over: Partial<Track> = {}): Track => ({
  uri: 'spotify:track:x', title: 'T', artists: ['A'], spotifyYear: 1980, year: 1980, durationMs: 200000, fromPlaylist: true, ...over,
});

test('cleanTitle', () => {
  assert.equal(cleanTitle('Bohemian Rhapsody - Remastered 2011'), 'Bohemian Rhapsody');
  assert.equal(cleanTitle('Song (feat. Someone)'), 'Song');
  assert.equal(cleanTitle('Hey Jude - 2015 Remaster'), 'Hey Jude');
  assert.equal(cleanTitle('Smells Like Teen Spirit'), 'Smells Like Teen Spirit');
  assert.equal(cleanTitle('Dancing Queen (Live)'), 'Dancing Queen');
  assert.equal(cleanTitle('Ebay (Parody of "I Want It That Way" by the Backstreet Boys)'), 'Ebay');
  assert.equal(cleanTitle('Stayin\' Alive - From "Saturday Night Fever" Soundtrack'), "Stayin' Alive");
});

test('playlistId', () => {
  assert.equal(playlistId('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(playlistId('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.throws(() => playlistId('https://example.com'));
});

test('parseLrc + chorusStart', () => {
  const lyrics = parseLrc('[00:05.00] intro\n[00:20.50] verse\n[00:40.00] chorus line\n[00:45.00] other\n[01:30.00] chorus line\n[01:31.00] \n');
  assert.equal(lyrics.length, 5);
  assert.equal(lyrics[1].ms, 20500);
  assert.equal(chorusStart(track({ lyrics })), 38000);
  assert.equal(chorusStart(track()), 60000); // geen lyrics: 30% van de duur
});

test('decadeOptions always contains the right decade', () => {
  for (let i = 0; i < 200; i++) {
    for (const y of [1958, 1975, 1999, 2012, 2024]) {
      const o = decadeOptions(y);
      assert.equal(o.length, 4);
      assert.ok(o.includes(Math.floor(y / 10) * 10), `${y} → ${o}`);
      assert.ok(o[3] <= 2020);
    }
  }
});

test('missingPuzzle', () => {
  assert.deepEqual(missingPuzzle('Bohemian Rhapsody', true), ['BHMN RHPSDY']);
  // Anagram: dezelfde letters (over alle woorden heen), andere volgorde, geen losse letters
  const letters = (s: string) => [...s.replace(/[^\p{L}\p{N}]/gu, '')].sort().join('');
  for (const title of ['Bohemian Rhapsody', 'Mr. Brightside', 'Zij Gelooft In Mij', 'Thriller', 'Take On Me (Live)']) {
    const [a] = missingPuzzle(title, false) as string[];
    assert.equal(letters(a), letters(title.replace(/\s*\(.*?\)/g, '').toUpperCase()), `${title} → ${a}`);
    assert.notEqual(a.replace(/ /g, ''), title.toUpperCase().replace(/[^\p{L}\p{N}]/gu, ''));
    assert.ok(a.split(' ').every((w) => w.length >= 2), `${title} → ${a}`);
  }
  // Woordlengtes volgen de titel niet (meestal anders dan 8 + 8)
  const shapes = new Set(Array.from({ length: 30 }, () => anagram('Bohemian Rhapsody').split(' ').map((w) => w.length).join(',')));
  assert.ok(shapes.size > 1 && [...shapes].some((sh) => sh !== '8,8'));
  assert.equal(anagram('A'), 'A');
  assert.equal(anagram('AA'), 'AA');
});

test('picker prefers unused songs', () => {
  const pool = [track({ uri: 'a' }), track({ uri: 'b' }), track({ uri: 'c' })];
  const pick = picker(pool);
  assert.deepEqual(pick(2).map((t) => t.uri), ['a', 'b']);
  assert.deepEqual(pick(2).map((t) => t.uri), ['c', 'a']);
});

test('lyricsQuestion stops just before the line', () => {
  const t = track({ lyrics: [{ ms: 10000, text: 'a' }, { ms: 50000, text: 'Is this just fantasy?' }] });
  const q = lyricsQuestion(t, 1)!;
  assert.equal(q.answer, 'Is this just fantasy?');
  assert.equal(q.songs[0].startMs, 35000);
  assert.equal(q.songs[0].startMs + q.songs[0].durationMs, 49700);
});

test('extractJson', () => {
  assert.deepEqual(extractJson('Hier:\n```json\n[[0, 1975]]\n```'), [[0, 1975]]);
  assert.deepEqual(extractJson('[{"a":1}]'), [{ a: 1 }]);
});

test('mix timing and ffmpeg graph', async () => {
  const { MIX, mixStarts, ffmpegArgs, gainFor } = await import('./mix.ts');
  assert.deepEqual(mixStarts(4), [0, 7000, 14000, 21000]); // 9 sec per nummer, 2 sec overlap
  const args = ffmpegArgs(['a.mp3', 'b.mp3', 'c.mp3'], 'out.mp3', [-6.4, 2]);
  assert.equal(args.filter((a) => a === '-i').length, 3);
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.equal(graph.match(/acrossfade/g)?.length, 2);
  assert.match(graph, /\[x2\]alimiter=.*afade=t=in/);
  assert.match(graph, /\[0:a\]volume=-6\.4dB.*\[1:a\]volume=2\.0dB.*\[2:a\]volume=0\.0dB/);
  assert.doesNotMatch(graph, /loudnorm/); // te zwaar voor een VPS met 1 GB
  assert.ok(args.includes('-threads'));
  assert.deepEqual([gainFor(-7.6), gainFor(-30), gainFor(undefined), gainFor(-70)], [-6.4, 12, 0, 0]);
  assert.match(graph, new RegExp(`afade=t=out:st=${(14000 + MIX.segMs) / 1000 - 0.8}:`));
  assert.equal(args.at(-1), 'out.mp3');
});

test('introQuestion starts at 0:00 and stops before the singing', () => {
  const t = track({ lyrics: [{ ms: 14_000, text: 'Eerste regel' }, { ms: 18_000, text: 'Tweede' }] });
  assert.equal(hasIntro(t), true);
  const q = introQuestion(t)!;
  assert.equal(q.question.type, 'intro');
  assert.deepEqual([q.question.songs[0].startMs, q.question.songs[0].durationMs, q.early], [0, 13_700, false]);
  assert.equal(q.question.songs[0].trackMs, 200000);
  const early = track({ lyrics: [{ ms: 800, text: 'Meteen' }, { ms: 7000, text: 'Daarna' }] });
  assert.equal(hasIntro(early), false);
  assert.equal(introQuestion(early)!.early, true);
  assert.equal(introQuestion(track()), undefined); // geen lyrics
});
