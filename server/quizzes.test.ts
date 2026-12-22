import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

process.env.QUIZ_DIR = mkdtempSync(`${tmpdir()}/quiz-store-`);
const dir = process.env.QUIZ_DIR;
const store = await import('./quizzes.ts');

test('save, history, restore, rename, copy, remove', () => {
  writeFileSync(`${dir}/oud.json`, JSON.stringify({ title: 'Oud', rounds: [{ type: 'rebus', title: 'r', questions: [{ type: 'rebus', songs: [] }] }] }));
  const read = store.read('oud.json'); // eerste keer: repo + ID's
  const id = read.rounds[0].questions[0].id;
  assert.ok(id);
  assert.equal(store.read('oud.json').rounds[0].questions[0].id, id); // ID's blijven hetzelfde

  store.save('oud.json', { ...read, title: 'Nieuw' }, 'titel aangepast');
  const h = store.history('oud.json');
  assert.equal(h[0].message, 'titel aangepast');
  assert.equal(store.restore('oud.json', h[1].rev).title, 'Oud');
  assert.equal(JSON.parse(readFileSync(`${dir}/oud.json`, 'utf8')).title, 'Oud');

  assert.equal(store.copy('oud.json', 'Kopie quiz'), 'kopie-quiz.json');
  assert.equal(store.rename('oud.json', 'hernoemd.json'), 'hernoemd.json');
  assert.ok(!existsSync(`${dir}/oud.json`));
  store.remove('kopie-quiz.json');
  assert.deepEqual(store.listFiles(), ['hernoemd.json']);
  assert.equal(store.createEmpty('Hernoemd'), 'hernoemd-2.json');
});

test('backup status sees a remote without saving first', async () => {
  const { execFileSync } = await import('node:child_process');
  assert.equal(store.backupStatus().remote, false);
  execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', '/does/not/exist']);
  assert.equal(store.backupStatus().remote, true);
});

test('rejects unsafe names', () => {
  for (const bad of ['../x.json', 'a/b.json', 'x.txt', '.json', 'X.json']) assert.throws(() => store.read(bad));
});
