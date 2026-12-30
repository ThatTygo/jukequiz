import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { db } from './db.ts';
import * as store from './quizzes.ts';

const user = (email: string) => Number(db.prepare("INSERT INTO users (email, name, pw, created) VALUES (?, 'x', 'x', 0)").run(email).lastInsertRowid);
const me = user('ik@test');
const other = user('ander@test');

test('save, history, restore, rename, copy, remove', () => {
  const dir = mkdtempSync(`${tmpdir()}/quiz-import-`);
  writeFileSync(`${dir}/oud.json`, JSON.stringify({ title: 'Oud', rounds: [{ type: 'rebus', title: 'r', questions: [{ type: 'rebus', songs: [] }] }] }));
  store.importFile(me, `${dir}/oud.json`, 'Overgenomen');
  const read = store.read(me, 'oud.json');
  const id = read.rounds[0].questions[0].id;
  assert.ok(id);
  assert.equal(store.read(me, 'oud.json').rounds[0].questions[0].id, id); // ID's blijven hetzelfde

  store.save(me, 'oud.json', { ...read, title: 'Nieuw' }, 'titel aangepast');
  const h = store.history(me, 'oud.json');
  assert.equal(h[0].message, 'titel aangepast');
  assert.equal(store.restore(me, 'oud.json', h[1].rev).title, 'Oud');
  assert.equal(store.read(me, 'oud.json').title, 'Oud');
  assert.deepEqual({ ...store.list(me)[0] }, { file: 'oud.json', title: 'Oud', rounds: 1, questions: 1, modified: store.list(me)[0].modified });

  assert.equal(store.copy(me, 'oud.json', 'Kopie quiz'), 'kopie-quiz.json');
  assert.equal(store.rename(me, 'oud.json', 'hernoemd.json'), 'hernoemd.json');
  assert.ok(store.history(me, 'hernoemd.json').length >= 3); // versies gaan mee
  assert.throws(() => store.rename(me, 'hernoemd.json', 'kopie-quiz.json'), /bestaat al/);
  store.remove(me, 'kopie-quiz.json');
  assert.deepEqual(store.listFiles(me), ['hernoemd.json']);
  assert.equal(store.createEmpty(me, 'Hernoemd'), 'hernoemd-2.json');
});

test('keeps the last 30 versions', () => {
  for (let i = 0; i < 35; i++) store.save(me, 'veel.json', { title: `v${i}`, rounds: [] }, `versie ${i}`);
  const h = store.history(me, 'veel.json');
  assert.equal(h.length, 30);
  assert.equal(h[0].message, 'versie 34');
  assert.equal(h.at(-1)!.message, 'versie 5');
});

test('accounts only see their own quizzes', () => {
  store.save(me, 'geheim.json', { title: 'Geheim', rounds: [] });
  assert.ok(!store.listFiles(other).includes('geheim.json'));
  assert.throws(() => store.read(other, 'geheim.json'), /niet gevonden/);
  const myRev = store.history(me, 'geheim.json')[0].rev;
  store.save(other, 'geheim.json', { title: 'Van een ander', rounds: [] }); // zelfde naam mag bij een ander account
  assert.throws(() => store.restore(other, 'geheim.json', myRev), /niet gevonden/); // versie van een ander: nee
  assert.equal(store.read(me, 'geheim.json').title, 'Geheim');
  assert.throws(() => store.dbSource(() => undefined).read('geheim.json'), /geen account/);
  assert.deepEqual(store.dbSource(() => other).list(), ['geheim.json']);
});

test('rejects unsafe names', () => {
  for (const bad of ['../x.json', 'a/b.json', 'x.txt', '.json', 'X.json']) {
    assert.throws(() => store.read(me, bad));
    assert.throws(() => store.dirSource('server/fixtures').read(bad));
  }
});

test('editor: non-admins cannot use Claude, prep or the server defaults; only their own quizzes', async () => {
  const { handleEdit } = await import('./edit.ts');
  const { createGame } = await import('./game.ts');
  const hooks = { game: createGame(`${mkdtempSync(`${tmpdir()}/spel-`)}/game.json`), room: 'XXXXXX', owner: other, admin: false, gameChanged() {} };
  for (const action of ['claude', 'prep', 'saveDefaults']) await assert.rejects(handleEdit({ action, scope: 'question', link: 'x' }, hooks), /admin/);
  const list = (await handleEdit({ action: 'list' }, hooks)) as { quizzes: { file: string }[] };
  assert.deepEqual(list.quizzes.map((q) => q.file), store.listFiles(other));
  await assert.rejects(handleEdit({ action: 'read', file: 'hernoemd.json' }, hooks), /niet gevonden/); // van "me"
});

test('spotifyUri accepts links and URIs', async () => {
  const { spotifyUri } = await import('../web/edit/api.ts');
  const id = '4uLU6hMCjMI75M1A2tKUQC';
  assert.equal(spotifyUri(`https://open.spotify.com/intl-nl/track/${id}?si=abc`), `spotify:track:${id}`);
  assert.equal(spotifyUri(`https://open.spotify.com/track/${id}`), `spotify:track:${id}`);
  assert.equal(spotifyUri(` spotify:track:${id} `), `spotify:track:${id}`);
  assert.equal(spotifyUri('iets anders'), 'iets anders');
});
