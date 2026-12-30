import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Question, Quiz, Song } from '../shared/types.ts';
import { cleanAnswer, createGame, MAX_PLAYERS } from './game.ts';

const game = createGame(process.env.GAME_FILE!);

const song = (title: string, year: number): Song => ({ title, artists: ['X'], year, startMs: 0, durationMs: 1 });
const q = (id: string, year: number): Question => ({ id, type: 'year_exact', songs: [song(id, year)] });
const quiz = (...rounds: Question[][]): Quiz => ({ title: 't', rounds: rounds.map((questions) => ({ type: 'year_exact', title: 'r', questions })) });

function start(qz: Quiz) {
  Object.assign(game.state, { quizFile: 'x.json', quiz: structuredClone(qz), phase: 'lobby', round: 0, q: 0, answers: {}, players: [{ id: 'p', name: 'P', connected: true, adjust: 0 }] });
}
/** Speel vraag voor vraag: antwoord altijd het goede jaar (3 punten per vraag). */
function playUntil(id: string) {
  while (game.question()?.id !== id || game.state.phase !== 'open') {
    if (game.state.phase === 'open') game.submit('p', { year: game.question()!.songs[0].year });
    game.next();
  }
}

test('answers move with their question when the quiz is edited live', () => {
  start(quiz([q('a', 1970), q('b', 1980)], [q('c', 1990), q('d', 2000)]));
  playUntil('c');
  assert.equal(game.score('p'), 6);
  // b naar de tweede ronde achter c, d weg, nieuwe e ervoor
  const paused = game.applyQuiz('x.json', quiz([q('e', 1960), q('a', 1970)], [q('c', 1990), q('b', 1980)]));
  assert.equal(paused, false);
  assert.deepEqual([game.state.round, game.state.q, game.state.phase], [1, 0, 'open']);
  assert.equal(game.question()?.id, 'c');
  assert.equal(game.score('p'), 6); // a en b houden hun punten
  // een andere quiz bewerken raakt het spel niet
  assert.equal(game.applyQuiz('ander.json', quiz([q('z', 2000)])), false);
  assert.equal(game.question()?.id, 'c');
});

test('deleting answered and current questions', () => {
  start(quiz([q('a', 1970), q('b', 1980), q('c', 1990)]));
  playUntil('b');
  game.submit('p', { year: 1980 });
  // huidige vraag b weg: c schuift op b's plek en staat open; a houdt zijn punten
  assert.equal(game.applyQuiz('x.json', quiz([q('a', 1970), q('c', 1990)])), true);
  assert.deepEqual([game.state.round, game.state.q, game.state.phase, game.question()?.id], [0, 1, 'open', 'c']);
  assert.equal(game.score('p'), 3);
  // nu ook a en c weg, alleen een nieuwe d: geen vraag meer op deze plek → tussenstand
  assert.equal(game.applyQuiz('x.json', quiz([q('d', 2000)])), true);
  assert.deepEqual([game.state.round, game.state.q, game.state.phase], [0, 0, 'scores']);
  assert.equal(game.score('p'), 0);
  assert.deepEqual(Object.keys(game.state.answers), []);
});

test('empty rounds are skipped and ids are added', () => {
  const qz = quiz([], [q('a', 1970)]);
  delete qz.rounds[1].questions[0].id;
  start(qz);
  game.applyQuiz('x.json', qz);
  assert.equal(game.state.quiz.rounds.length, 1);
  assert.ok(game.state.quiz.rounds[0].questions[0].id);
});

test('round screens follow their round', () => {
  start(quiz([q('a', 1970)], [q('b', 1980)]));
  playUntil('a');
  game.next(); game.next(); game.next(); // sluit, onthul, tussenstand van ronde 1
  assert.equal(game.state.phase, 'scores');
  game.applyQuiz('x.json', quiz([q('b', 1980)], [q('c', 1990), q('a', 1970)]));
  assert.deepEqual([game.state.phase, game.state.round, game.state.q], ['scores', 1, 1]);
});

test('overview counts good answers and the best player per round', () => {
  start(quiz([q('a', 1970), q('b', 1980)], [q('c', 1990)]));
  game.state.players.push({ id: 'p2', name: 'Bram', connected: true, adjust: 0 });
  game.next(); game.next(); // vraag a open
  game.submit('p', { year: 1970 }); // 3 punten
  game.submit('p2', { year: 1972 }); // 1 punt
  game.next(); // sluiten = nakijken
  const o = game.overview();
  assert.deepEqual(o.stats.a, { good: 1, total: 2, points: 4, max: 6 });
  assert.equal(o.stats.b, undefined); // nog niet gespeeld
  assert.deepEqual(o.rounds[0].best, { names: ['P'], points: 3 });
  assert.equal(o.rounds[1].best, undefined);
  assert.equal(game.findQuestion('c')?.songs[0].year, 1990);
});

test('pass counts as no answer; tv shows answers only when enabled', () => {
  start(quiz([q('a', 1970)]));
  game.state.players.push({ id: 'p2', name: 'Bram', connected: true, adjust: 0 });
  game.next(); game.next();
  game.submit('p', { pass: true });
  game.submit('p2', { year: 1970 });
  assert.equal(game.viewFor('host').players.find((p) => p.id === 'p')?.answered, true); // gepast telt als beantwoord
  game.next(); game.next(); // sluiten, onthullen
  assert.equal(game.score('p'), 0);
  assert.equal(game.score('p2'), 3);
  assert.equal(game.viewFor('tv').answers, undefined);
  game.setShowAnswers(true);
  assert.deepEqual(game.viewFor('tv').answers?.p, { answer: { pass: true } });
  assert.equal(game.viewFor('player', 'p2').answers, undefined); // telefoons krijgen ze niet
});

test('default audio follows the phase', () => {
  start(quiz([q('a', 1970)]));
  assert.equal(game.defaultAudio(), undefined); // lobby
  game.next(); game.next();
  assert.equal(game.defaultAudio()?.qid, 'a');
  assert.equal(game.defaultAudio()?.segments[0].startMs, 0); // het fragment zelf
  game.next(); game.next(); // onthullen: het stuk erna
  assert.equal(game.defaultAudio()?.segments[0].startMs, 1);
});

test('timer starts when a question opens and stops when it closes', () => {
  start(quiz([q('a', 1970), q('b', 1980)]));
  game.state.timer = undefined;
  game.setTimer({ on: true, seconds: 20 });
  game.next(); // intro: nog geen timer
  assert.equal(game.state.deadline, undefined);
  game.next(); // vraag a open
  const left = game.viewFor('player', 'p').timer!.leftMs;
  assert.ok(left > 19_000 && left <= 20_000);
  game.addTime(15_000);
  assert.ok(game.viewFor('tv').timer!.leftMs > 34_000);
  game.next(); // sluiten
  assert.equal(game.viewFor('tv').timer, undefined);
  game.back(); // weer open: nieuwe timer
  assert.ok(game.state.deadline);
  game.setTimer({ on: false }); // uitzetten werkt meteen
  assert.equal(game.state.deadline, undefined);
  assert.deepEqual(game.viewFor('host').timerSettings, { on: false, seconds: 20, autoClose: true });
});

test('yellow cards: every 2nd is red and costs 3 points; revoking restores', () => {
  start(quiz([q('a', 1970)]));
  game.state.players[0].adjust = 5;
  assert.equal(game.giveCard('p', ' Spieken ')?.kind, 'yellow');
  assert.equal(game.score('p'), 5);
  const red = game.giveCard('p');
  assert.deepEqual([red?.kind, red?.penalty, red?.name], ['red', 3, 'P']);
  assert.equal(game.score('p'), 2);
  assert.equal(game.viewFor('tv').players[0].cards, 2);
  assert.equal(game.giveCard('p')?.kind, 'yellow'); // 3e: weer geel
  assert.equal(game.giveCard('p')?.kind, 'red'); // 4e: tweede rode
  assert.equal(game.score('p'), -1);
  game.removeCard('p'); // vergissing
  assert.equal(game.score('p'), 2);
  assert.equal(game.state.players[0].cards?.[0].reason, 'Spieken');
  assert.equal(game.giveCard('nobody'), undefined);
});

test('host sees every player timeline in a timeline round', () => {
  const tq = (id: string, year: number): Question => ({ id, type: 'timeline', songs: [song(id, year)] });
  const qz: Quiz = { title: 't', rounds: [{ type: 'timeline', title: 'r', questions: [tq('a', 1980), tq('b', 2000)], startCards: [song('start1', 1990), song('start2', 1970)] }] };
  start(qz);
  game.state.players.push({ id: 'p2', name: 'Bram', connected: true, adjust: 0 });
  game.next(); game.next(); // vraag a open
  game.submit('p', { slot: 0 }); // 1980 vóór 1990: goed
  game.submit('p2', { slot: 0 }); // 1980 vóór 1970: fout
  assert.equal(game.viewFor('host').timelines?.p.slot, 0);
  game.next(); game.next(); // sluiten, onthullen
  const t = game.viewFor('host').timelines!;
  assert.deepEqual(t.p.cards.map((c) => [c.title, !!c.start]), [['a', false], ['start1', true]]);
  assert.deepEqual(t.p2.cards.map((c) => c.title), ['start2']);
  assert.equal(t.p.slot, undefined); // na onthullen geen 'gekozen plek' meer
  assert.equal(game.viewFor('tv').timelines, undefined); // alleen host
});

test('style is shared with every screen and validated', () => {
  start(quiz([q('a', 1970)]));
  game.state.style = undefined;
  assert.equal(game.viewFor('player').style, 'top2000');
  game.setStyle('kerst');
  assert.deepEqual([game.viewFor('tv').style, game.viewFor('host').style, game.viewFor('player', 'p').style], ['kerst', 'kerst', 'kerst']);
  assert.throws(() => game.setStyle('<script>'));
  assert.equal(game.currentStyle(), 'kerst');
});

test('QR code in the lobby is on by default and can be switched off', () => {
  start(quiz([q('a', 1970)]));
  game.state.showQr = undefined;
  assert.equal(game.viewFor('tv').showQr, true);
  game.setShowQr(false);
  assert.deepEqual([game.viewFor('tv').showQr, game.viewFor('host').showQr, game.viewFor('player').showQr], [false, false, undefined]);
});

test('card log lists every card with colour and reason, oldest first', () => {
  start(quiz([q('a', 1970)]));
  game.state.players.push({ id: 'p2', name: 'Bram', connected: true, adjust: 0 });
  game.giveCard('p', 'Spieken');
  game.state.players[0].cards![0].at -= 1000; // eerder gegeven
  game.giveCard('p2');
  game.state.players[1].cards![0].at -= 500;
  game.giveCard('p', 'Te luid');
  const log = game.viewFor('host').cardLog!;
  assert.deepEqual(log.map((c) => [c.name, c.kind, c.reason]), [['P', 'yellow', 'Spieken'], ['Bram', 'yellow', undefined], ['P', 'red', 'Te luid']]);
  assert.equal(game.viewFor('tv').cardLog, undefined);
});

test('custom style is stored, validated and sent to every screen', () => {
  start(quiz([q('a', 1970)]));
  game.state.customStyle = undefined;
  assert.throws(() => game.setStyle('custom')); // nog niets ontworpen
  const c = { page: '#123456', page2: '#0a0b0c', background: 'solid', accent: '#ff0000', brand: '#111111', ink: '#222222', app: '#fafafa', font: 'barlow', radius: 6, onPage: 'auto' };
  game.setCustomStyle(c);
  assert.deepEqual([game.viewFor('tv').style, game.viewFor('player').customStyle?.page], ['custom', '#123456']);
  assert.throws(() => game.setCustomStyle({ ...c, accent: 'javascript:' }));
  game.setStyle('kerst');
  assert.equal(game.viewFor('tv').customStyle, undefined); // alleen meesturen als hij gebruikt wordt
  assert.equal(game.viewFor('host').customStyle?.page, '#123456'); // host houdt hem om verder te ontwerpen
});

test('typed but unsent answers count when the question closes; a submitted answer wins', () => {
  start(quiz([q('a', 1970), q('b', 1980)]));
  game.state.players.push({ id: 'p2', name: 'Q', connected: true, adjust: 0 });
  game.next(); // intro
  game.next(); // open a
  game.draft('p', { year: 1970 }); // nooit ingestuurd
  game.submit('p2', { year: 1960 });
  game.draft('p2', { year: 1970 }); // wijziging zonder knop telt niet
  assert.equal(game.viewFor('host').players.find((p) => p.id === 'p')?.answered, false);
  game.next(); // sluiten
  const subs = game.state.answers['a'];
  assert.deepEqual([subs.p.answer, subs.p.auto, subs.p.draft], [{ year: 1970 }, true, undefined]);
  assert.equal(game.score('p'), 3);
  assert.deepEqual(subs.p2.answer, { year: 1960 });
  game.draft('p', { year: 1 }); // na sluiten: genegeerd
  assert.deepEqual(subs.p.answer, { year: 1970 });
  game.next(); // reveal
  game.next(); // open b
  game.draft('p', { year: 1980 });
  game.draft('p', undefined); // leeggemaakt
  game.next();
  assert.equal(game.state.answers['b'].p.answer, undefined);
});

test('quiz settings: points ×, red card penalty, fixed clip length, rounds off, timer applied', () => {
  start(quiz([q('a', 1970)], [q('b', 1980)]));
  const edited = quiz([q('a', 1970)], [q('b', 1980)]);
  edited.rounds[1].off = true;
  edited.settings = { points: { year_exact: 2 }, redPenalty: 5, clipSeconds: 10, timer: { on: true, seconds: 40, autoClose: false } };
  game.applyQuiz('x.json', edited);
  assert.equal(game.state.quiz.rounds.length, 1); // ronde uit = overgeslagen
  assert.deepEqual(game.timerSettings(), { on: true, seconds: 40, autoClose: false });
  assert.equal(game.questionAudio(q('c', 1990))?.segments[0].durationMs, 10_000);
  assert.equal(game.questionAudio({ type: 'lyrics_finish', songs: [song('l', 1990)] })?.segments[0].durationMs, 1); // eigen eindpunt blijft
  playUntil('a');
  game.submit('p', { year: 1970 });
  game.next();
  assert.equal(game.score('p'), 6); // 3 × 2
  game.giveCard('p');
  game.giveCard('p');
  assert.equal(game.score('p'), 1); // rood: −5
  assert.equal(game.viewFor('host').settings?.redPenalty, 5);
  game.state.players[0].cards = [];
});

test('phones get only their own rank (ties share a place), not the player list; room is capped', () => {
  start(quiz([q('a', 1970)]));
  game.state.players.push({ id: 'p2', name: 'Q', connected: true, adjust: 3 }, { id: 'p3', name: 'R', connected: true, adjust: 0 });
  game.state.players[0].adjust = 3;
  const views = Object.fromEntries(game.playerViews());
  assert.deepEqual([views.p.me?.rank, views.p2.me?.rank, views.p3.me?.rank], [1, 1, 3]);
  assert.deepEqual(views.p.players, []);
  assert.equal(game.viewFor('tv').players.length, 3);
  game.state.players = Array.from({ length: MAX_PLAYERS }, (_, i) => ({ id: `x${i}`, name: `x${i}`, connected: true, adjust: 0 }));
  assert.match(game.join(game.state.code, 'Nog een').error ?? '', /Vol/);
  game.state.players = [];
});

test('host can grade while the question is open; a different answer afterwards needs grading again', () => {
  start(quiz([q('a', 1970)]));
  game.state.players.push({ id: 'p2', name: 'Q', connected: true, adjust: 0 });
  game.next(); // intro
  game.next(); // open
  game.submit('p', { year: 1975 });
  game.submit('p2', { year: 1970 });
  const subs = game.state.answers['a'];
  assert.ok(subs.p.parts?.length, 'meteen automatisch nagekeken');
  assert.equal(game.viewFor('host').players.find((p) => p.id === 'p2')?.score, 3); // host ziet het al
  assert.equal(game.viewFor('tv').players.find((p) => p.id === 'p2')?.score, 0); // tv en telefoons nog niet
  assert.equal(game.playerViews().find(([id]) => id === 'p2')![1].me!.score, 0);

  game.override('a', 'p', 0, 3); // host keurt 1975 goed
  game.submit('p', { year: 1975 }); // zelfde antwoord opnieuw: blijft nagekeken
  assert.equal(subs.p.parts![0].points, 3);
  assert.equal(subs.p.changed, undefined);

  game.submit('p', { year: 1990 }); // ander antwoord: opnieuw nakijken
  assert.equal(subs.p.changed, true);
  assert.equal(subs.p.parts![0].points, 0);
  game.override('a', 'p', 0, 1);
  assert.equal(subs.p.changed, undefined);

  game.next(); // sluiten: wat de host nakeek blijft staan
  assert.equal(game.score('p'), 1);
  game.back(); // terug naar open: punten blijven, tellen voor tv pas na sluiten
  assert.equal(game.score('p'), 1);
  assert.equal(game.viewFor('tv').players.find((p) => p.id === 'p')?.score, 0);
});

test('answers from phones are cleaned: wrong types never crash grading or turn scores into NaN', () => {
  assert.equal(cleanAnswer(null), undefined);
  assert.equal(cleanAnswer('x'), undefined);
  assert.equal(cleanAnswer({ year: NaN }), undefined);
  assert.deepEqual(cleanAnswer({ year: 1984.6, extra: 'x' }), { year: 1985 });
  assert.deepEqual(cleanAnswer({ title: 5, artist: 'a'.repeat(500) }), { title: '', artist: 'a'.repeat(200) });
  assert.deepEqual(cleanAnswer({ items: [null, { title: 'x' }] }), { items: [{ title: '', artist: '' }, { title: 'x', artist: '' }] });
  assert.deepEqual(cleanAnswer({ order: [2, 'x', 0] }), { order: [2, 0] });

  start(quiz([q('a', 1970)]));
  game.next();
  game.next();
  game.submit('p', { year: 'nope' });
  assert.equal(game.state.answers['a']?.p, undefined);
  game.submit('p', { year: Infinity });
  game.submit('p', { title: { evil: true } }); // vorm van een andere vraag: telt als fout, geen crash
  game.next();
  assert.ok(Number.isFinite(game.score('p')));
  assert.equal(game.join(game.state.code, '‮evil\u0000').id ? game.state.players.at(-1)?.name : '', 'evil');
});

test('lost phone: rejoining with the same name takes over the player only while that player is offline', () => {
  start(quiz([q('a', 1970)]));
  assert.equal(game.join(game.state.code, 'p').error, 'Die naam is al bezet'); // P is verbonden
  game.state.players[0].connected = false;
  assert.equal(game.join(game.state.code, ' P ').id, 'p'); // zelfde speler, punten blijven
  assert.equal(game.state.players.length, 1);
});

test('self-made questions: answer, alternatives and reveal photo stay hidden until the reveal', () => {
  const photo: Question = { id: 'f', type: 'artist_photo', songs: [song('Hit', 1990)], image: '/img/a.jpg', revealImage: '/img/b.jpg', answer: 'Geheim', accept: ['Ook geheim'], ask: 'Welk bandlid?' };
  start({ title: 't', rounds: [{ type: 'artist_photo', title: 'r', questions: [photo] }] });
  game.next(); game.next(); // intro → vraag open
  assert.equal(game.state.phase, 'open');
  for (const role of ['tv', 'player'] as const) {
    const pq = game.viewFor(role, 'p').question!;
    assert.equal(pq.image, '/img/a.jpg');
    assert.equal(pq.ask, 'Welk bandlid?');
    assert.equal(pq.answer, undefined);
    assert.equal(pq.accept, undefined);
    assert.equal(pq.revealImage, undefined);
    assert.equal(pq.songs[0].title, '?');
  }
  assert.equal(game.questionAudio(photo), undefined); // geen muziek tijdens de vraag
  game.submit('p', { text: 'geheim' });
  game.next(); game.next(); // sluiten, onthullen
  assert.equal(game.viewFor('tv').question!.revealImage, '/img/b.jpg');
  assert.equal(game.score('p'), 1);
  assert.deepEqual(cleanAnswer({ choice: 2 }), { choice: 2 });
});

test('outro plays the last 20 seconds, also with a fixed clip length', () => {
  const s: Song = { title: 'Hey Jude', artists: ['The Beatles'], year: 1968, startMs: 411_000, durationMs: 20_000, trackMs: 431_000 };
  const qo: Question = { id: 'o', type: 'outro', songs: [s] };
  start({ title: 't', rounds: [{ type: 'outro', title: 'r', questions: [qo] }], settings: { clipSeconds: 10 } });
  assert.deepEqual(game.questionAudio(qo)?.segments.map((x) => [x.startMs, x.durationMs]), [[411_000, 20_000]]);
  assert.deepEqual(game.revealAudio(qo)?.segments.map((x) => x.startMs), [411_000]);
});
