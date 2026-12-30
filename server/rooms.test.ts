import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { allow, clientIp, over } from './limits.ts';

// Eigen lege map (rooms.ts schrijft data/host-key.txt in de huidige map); elk testbestand draait in een eigen proces.
process.chdir(mkdtempSync(`${tmpdir()}/jukequiz-kamers-`));
Object.assign(process.env, { MULTI_ROOM: '1', MAX_ROOMS: '2', ROOMS_DIR: 'data/rooms' });
delete process.env.GAME_FILE;
const rooms = await import('./rooms.ts');

test('guest rooms: key leads to the room, wrong key does not, code finds it for players', () => {
  const { room, key } = rooms.create();
  assert.match(key, /^[A-Z]{6}-[0-9a-f]{24}$/);
  assert.equal(rooms.byKey(key), room);
  assert.equal(rooms.byKey(key.slice(0, -1) + (key.endsWith('0') ? '1' : '0')), undefined);
  assert.equal(rooms.byKey(`${room.id}-${'0'.repeat(24)}`), undefined);
  assert.equal(rooms.byCode(room.id.toLowerCase()), room);
  assert.equal(rooms.byKey(rooms.HOST_KEY), rooms.main);
  assert.equal(rooms.byCode(rooms.main.game.state.code), rooms.main);
  assert.equal(rooms.byCode('ZZZZZZ'), undefined);
  // geheim staat niet op schijf
  assert.ok(!readdirSync('data/rooms').some((f) => f.includes(key.split('-')[1])));
});

test('full server refuses new rooms; empty rooms leave memory and come back from disk; old rooms are deleted', () => {
  const { room, key } = rooms.create(); // 2e (MAX_ROOMS=2)
  assert.throws(() => rooms.create(), /te druk/);
  rooms.saveSoon(room); // eerste stap: meteen op schijf
  room.game.join(room.game.state.code, 'Anna');
  rooms.saveSoon(room); // zelfde stap: gebundeld, nog niet op schijf
  assert.equal(JSON.parse(readFileSync(`data/rooms/${room.id}.json`, 'utf8')).players.length, 0);
  rooms.sweep(Date.now() + 11 * 60_000); // 11 min niemand verbonden
  assert.equal([...rooms.loadedRooms()].length, 0);
  const back = rooms.byKey(key)!;
  assert.notEqual(back, room);
  assert.deepEqual(back.game.state.players.map((p) => p.name), ['Anna']); // opslag gebeurde bij het opruimen
  rooms.sweep(Date.now() + 11 * 60_000);
  const old = new Date(Date.now() - 25 * 3600_000);
  for (const f of readdirSync('data/rooms')) utimesSync(`data/rooms/${f}`, old, old);
  rooms.sweep();
  assert.deepEqual(readdirSync('data/rooms'), []);
  assert.equal(rooms.byKey(key), undefined);
});

test('limits: counted per key and window; proxy IP is the last X-Forwarded-For entry; direct local connections are exempt', () => {
  assert.ok(allow('t', 2, 60_000) && allow('t', 2, 60_000));
  assert.equal(allow('t', 2, 60_000), false);
  assert.ok(over('t', 2));
  assert.equal(clientIp('172.17.0.2', '6.6.6.6, 1.2.3.4', true), '1.2.3.4');
  assert.equal(clientIp('127.0.0.1', undefined, true), undefined);
  assert.equal(clientIp('127.0.0.1', '1.2.3.4', true), '1.2.3.4');
  assert.equal(clientIp('5.5.5.5', '1.2.3.4', false), '5.5.5.5'); // zonder proxy telt de header niet
});
