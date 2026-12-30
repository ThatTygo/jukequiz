import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchArtist, matchLyrics, matchText, normalize } from './grading.ts';
import { grade, timelineOk, yearPoints } from './scoring.ts';
import type { Question, Song } from '../shared/types.ts';
import { dirSource } from './quizzes.ts';

const source = dirSource('server/fixtures'); // alleen lezen

const song = (title: string, artists: string[], year: number): Song => ({ title, artists, year, startMs: 0, durationMs: 1 });

test('normalize strips noise', () => {
  assert.equal(normalize('Bohemian Rhapsody - Remastered 2011'), 'bohemian rhapsody');
  assert.equal(normalize('The Final Countdown'), 'final countdown');
  assert.equal(normalize('Señorita (feat. X)'), 'senorita');
  assert.equal(normalize("Don't Stop Me Now"), 'don t stop me now');
});

test('matchText tolerates typos', () => {
  assert.equal(matchText('bohemian rapsody', ['Bohemian Rhapsody - Remastered 2011']), 'ok');
  assert.equal(matchText('final countdown', ['The Final Countdown']), 'ok');
  assert.equal(matchText('bohem rhaps', ['Bohemian Rhapsody']), 'doubt');
  assert.equal(matchText('Thriller', ['Bohemian Rhapsody']), 'wrong');
  assert.equal(matchText('', ['Bohemian Rhapsody']), 'wrong');
});

test('matchArtist accepts any artist', () => {
  assert.equal(matchArtist('freddie mercury', ['Queen', 'Freddie Mercury']), 'ok');
  assert.equal(matchArtist('Simon and Garfunkel', ['Simon & Garfunkel']), 'ok');
  assert.equal(matchArtist('ABBA', ['Queen']), 'wrong');
  assert.equal(matchArtist('aha', ['a-ha']), 'ok');
});

test('matchLyrics by word overlap', () => {
  const line = "Is this the real life? Is this just fantasy?";
  assert.equal(matchLyrics('is this the real life is this just fantasy', line), 'ok');
  assert.equal(matchLyrics('is this real life just fantasy', line), 'ok');
  assert.equal(matchLyrics('this is life', line), 'wrong');
});

test('year points', () => {
  assert.deepEqual([0, 1, -1, 3, 4].map((d) => yearPoints(1980 + d, 1980)), [3, 2, 2, 1, 0]);
});

test('timeline placement', () => {
  const tl = [song('a', [], 1970), song('b', [], 1990)];
  assert.equal(timelineOk(tl, 1, 1980), true);
  assert.equal(timelineOk(tl, 0, 1980), false);
  assert.equal(timelineOk(tl, 2, 1995), true);
  assert.equal(timelineOk(tl, 0, 1970), true);
});

test('grade intro like title and artist', () => {
  const q: Question = { type: 'intro', songs: [song('Smells Like Teen Spirit', ['Nirvana'], 1991)] };
  assert.deepEqual(grade(q, { title: 'smells like teen spirt', artist: 'nirvana' }).map((p) => p.points), [1, 1]);
  assert.deepEqual(grade(q, { pass: true }).map((p) => p.points), [0, 0]);
});

test('grade order and medley', () => {
  const songs = [song('x', ['X'], 2000), song('y', ['Y'], 1980), song('z', ['Z'], 1990)];
  const order: Question = { type: 'year_order', songs };
  assert.equal(grade(order, { order: [1, 2, 0] })[0].points, 2);
  assert.equal(grade(order, { order: [0, 1, 2] })[0].points, 0);
  const medley: Question = { type: 'medley', songs };
  const parts = grade(medley, { items: [{ title: 'x', artist: 'X' }, { title: 'nope', artist: 'Y' }] });
  assert.equal(parts.length, 6);
  assert.equal(parts.reduce((s, p) => s + p.points, 0), 3);
});

test('back is the reverse of next', async () => {
  const game = (await import('./game.ts')).createGame(process.env.GAME_FILE!, { source });
  game.state.quiz = { title: 't', rounds: [
    { type: 'year_decade', title: 'a', questions: [{ type: 'year_decade', options: [1970], songs: [song('x', ['X'], 1975)] }, { type: 'year_decade', options: [1970], songs: [song('y', ['Y'], 1975)] }] },
    { type: 'year_decade', title: 'b', questions: [{ type: 'year_decade', options: [1970], songs: [song('z', ['Z'], 1975)] }] },
  ] };
  Object.assign(game.state, { phase: 'lobby', round: 0, q: 0, answers: {}, players: [{ id: 'p', name: 'P', connected: true, adjust: 0 }] });
  const trail: string[] = [];
  const at = () => `${game.state.phase}${game.state.round}.${game.state.q}`;
  while (game.state.phase !== 'end') {
    trail.push(at());
    if (game.state.phase === 'open') game.submit('p', { decade: 1970 });
    game.next();
  }
  assert.equal(game.score('p'), 3);
  game.back(); game.back(); // eind → onthulling → gesloten (laatste vraag; geen tussenstand ervoor)
  assert.equal(game.state.phase, 'closed');
  assert.equal(game.viewFor('player', 'p').me?.score, 2); // nog niet onthuld
  assert.equal(game.viewFor('host').players[0].score, 3);
  game.next(); game.next();
  assert.equal(game.state.phase, 'end');
  for (let i = trail.length - 1; i >= 0; i--) {
    game.back();
    assert.equal(at(), trail[i]);
  }
  assert.equal(game.score('p'), 0); // terug vóór een open vraag wist de punten
});

test('finish returns to lobby with scores cleared', async () => {
  const game = (await import('./game.ts')).createGame(process.env.GAME_FILE!, { source });
  game.loadQuiz('demo.json');
  Object.assign(game.state, { phase: 'end', answers: { '0.0': { p: { parts: [{ label: 'x', points: 2, max: 2, verdict: 'ok' }] } } }, players: [{ id: 'p', name: 'P', connected: true, adjust: 3 }] });
  game.finish();
  assert.equal(game.state.phase, 'lobby');
  assert.equal(game.score('p'), 0);
  assert.equal(game.state.players.length, 1); // spelers blijven
});

test('restart stops a running game: lobby, scores and cards cleared, players stay', async () => {
  const game = (await import('./game.ts')).createGame(process.env.GAME_FILE!, { source });
  game.loadQuiz('demo.json');
  Object.assign(game.state, { players: [{ id: 'p', name: 'P', connected: true, adjust: 4, cards: [{ at: 1 }] }] });
  game.next(); game.next(); // midden in het spel
  assert.equal(game.state.phase, 'open');
  game.restart();
  assert.deepEqual([game.state.phase, game.state.round, game.state.q], ['lobby', 0, 0]);
  assert.equal(game.score('p'), 0);
  assert.deepEqual(game.state.players[0].cards, []);
  assert.equal(game.state.players.length, 1); // spelers blijven
  game.state.quizFile = '';
  assert.throws(() => game.restart());
});

test('self-made question types grade without AI', () => {
  const s = song('Smells Like Teen Spirit', ['Nirvana'], 1991);
  const photo: Question = { type: 'artist_photo', songs: [], image: '/img/x.jpg', answer: 'Dave Grohl', accept: ['Grohl'] };
  assert.equal(grade(photo, { text: 'dave grol' })[0].verdict, 'ok');
  assert.equal(grade(photo, { text: 'grohl' })[0].verdict, 'ok');
  assert.equal(grade(photo, { text: 'Kurt Cobain' })[0].verdict, 'wrong');

  const still: Question = { type: 'video_still', songs: [s], image: '/img/x.jpg' };
  assert.deepEqual(grade(still, { title: 'smells like teen spirit', artist: 'nirvana' }).map((p) => p.points), [1, 1]);

  const track: Question = { type: 'soundtrack', songs: [s], answer: 'The Lord of the Rings', accept: ['LOTR'] };
  assert.equal(grade(track, { text: 'lord of the rings' })[0].verdict, 'ok');
  assert.equal(grade(track, { text: 'lotr' })[0].verdict, 'ok');
  assert.equal(grade(track, { text: 'Harry Potter' })[0].verdict, 'wrong');

  const open: Question = { type: 'trivia', ask: 'In welk jaar won Teach-In?', songs: [], answer: '1975' };
  assert.equal(grade(open, { text: '1975' })[0].verdict, 'ok');
  assert.equal(grade(open, { text: '1976' })[0].verdict, 'wrong'); // getallen precies
  const name: Question = { type: 'trivia', ask: 'Echte naam van Lady Gaga?', songs: [], answer: 'Stefani Germanotta' };
  assert.equal(grade(name, { text: 'stefani germanota' })[0].verdict, 'ok');
  const mc: Question = { type: 'trivia', ask: '?', songs: [], choices: ['ABBA', 'Teach-In', '', 'Lenny Kuhr'], answer: 'Teach-In' };
  assert.equal(grade(mc, { choice: 1 })[0].verdict, 'ok');
  assert.equal(grade(mc, { choice: 0 })[0].verdict, 'wrong');
  assert.equal(grade(mc, { pass: true })[0].verdict, 'wrong');

  const conn: Question = { type: 'connection', songs: [s, s, s], answer: 'Allemaal een kleur in de titel', accept: ['kleur'] };
  assert.equal(grade(conn, { text: 'kleuren!' })[0].verdict, 'ok');
  assert.equal(grade(conn, { text: 'ze hebben een kleur in de titel' })[0].verdict, 'ok');
  assert.equal(grade(conn, { text: 'allemaal uit 1991' })[0].verdict, 'wrong');
  assert.equal(grade(conn, { text: '' })[0].verdict, 'wrong');
  const club: Question = { type: 'connection', songs: [s, s, s], answer: 'Overleden op 27-jarige leeftijd', accept: ['Club van 27', '27 club'] };
  assert.equal(grade(club, { text: 'club 27' })[0].verdict, 'ok');
  assert.equal(grade(club, { text: 'jong overleden' })[0].verdict, 'doubt'); // half: host beslist
});

test('outroClip takes the last 20 seconds', async () => {
  const { outroClip, checkQuestion } = await import('../shared/quiz.ts');
  assert.deepEqual(outroClip({ trackMs: 431_000 }), { startMs: 411_000, durationMs: 20_000 });
  assert.deepEqual(outroClip({ trackMs: 12_000 }), { startMs: 0, durationMs: 12_000 });
  assert.equal(outroClip({}), undefined);
  const s = song('Hey Jude', ['The Beatles'], 1968);
  assert.ok(checkQuestion({ type: 'outro', songs: [{ ...s, uri: 'x', durationMs: 20_000 }] }).some((p) => p.includes('Lengte')));
  assert.equal(grade({ type: 'outro', songs: [s] }, { title: 'hey jude', artist: 'beatles' }).reduce((n, p) => n + p.points, 0), 2);
});
