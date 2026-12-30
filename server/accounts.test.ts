import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from './db.ts';
import * as accounts from './accounts.ts';

test('password hash: scrypt with its parameters stored, 256 bit output', async () => {
  const h = await accounts.hashPassword('geheim123');
  const [kind, N, r, p, salt, hash] = h.split('$');
  assert.deepEqual([kind, N, r, p], ['scrypt', '32768', '8', '3']);
  assert.equal(salt.length, 32); // 16 bytes
  assert.equal(hash.length, 64); // 32 bytes
  assert.ok(await accounts.checkPassword('geheim123', h));
  assert.ok(!(await accounts.checkPassword('geheim124', h)));
  assert.notEqual(await accounts.hashPassword('geheim123'), h); // eigen salt
  assert.equal(accounts.token().length, 64);
});

test('closed beta: pending cannot log in, active can, blocked cannot; sessions end', async () => {
  await assert.rejects(accounts.signup('geen-mail', 'X', 'wachtwoord1'), /e-mailadres/);
  await assert.rejects(accounts.signup('a@b.nl', 'X', 'kort'), /8 tekens/);
  const u = await accounts.signup(' Anna@Voorbeeld.nl ', 'Anna', 'wachtwoord1');
  assert.equal(u.email, 'anna@voorbeeld.nl');
  assert.equal(u.status, 'pending');
  await assert.rejects(accounts.signup('anna@voorbeeld.nl', 'Anna 2', 'wachtwoord1'), /al een account/);
  await assert.rejects(accounts.login('anna@voorbeeld.nl', 'wachtwoord1'), /wacht nog op goedkeuring/);
  await assert.rejects(accounts.login('anna@voorbeeld.nl', 'fout-wachtwoord'), /klopt niet/);
  await assert.rejects(accounts.login('niemand@voorbeeld.nl', 'wachtwoord1'), /klopt niet/); // zelfde melding

  accounts.setStatus(u.id, 'active');
  const t = await accounts.login('ANNA@voorbeeld.nl', 'wachtwoord1');
  assert.match(t, /^[0-9a-f]{64}$/);
  assert.equal(accounts.bySession(t)?.id, u.id);
  // in de database staat alleen de hash van het token
  assert.equal(db.prepare('SELECT count(*) AS n FROM sessions WHERE hash = ?').get(t)!.n, 0);
  assert.equal(accounts.bySession('x'.repeat(64)), undefined);

  accounts.setStatus(u.id, 'blocked');
  assert.equal(accounts.bySession(t), undefined); // blokkeren beëindigt sessies
  await assert.rejects(accounts.login('anna@voorbeeld.nl', 'wachtwoord1'), /geblokkeerd/);
  accounts.setStatus(u.id, 'active');

  const t2 = await accounts.login('anna@voorbeeld.nl', 'wachtwoord1');
  db.prepare('UPDATE sessions SET expires = 0').run();
  assert.equal(accounts.bySession(t2), undefined); // verlopen
  const t3 = await accounts.login('anna@voorbeeld.nl', 'wachtwoord1');
  accounts.logout(t3);
  assert.equal(accounts.bySession(t3), undefined);
});

test('reset link works once and logs out everywhere; change password needs the old one', async () => {
  const u = await accounts.signup('reset@voorbeeld.nl', 'R', 'wachtwoord1');
  accounts.setStatus(u.id, 'active');
  const session = await accounts.login('reset@voorbeeld.nl', 'wachtwoord1');
  const r = accounts.createReset(u.id);
  assert.match(r, /^[0-9a-f]{64}$/);
  await accounts.useReset(r, 'nieuw-wachtwoord');
  await assert.rejects(accounts.useReset(r, 'nog-een-keer'), /verlopen of al gebruikt/);
  assert.equal(accounts.bySession(session), undefined);
  await assert.rejects(accounts.login('reset@voorbeeld.nl', 'wachtwoord1'), /klopt niet/);
  await accounts.login('reset@voorbeeld.nl', 'nieuw-wachtwoord');

  await assert.rejects(accounts.changePassword(u.id, 'fout', 'ander-wachtwoord'), /klopt niet/);
  await accounts.changePassword(u.id, 'nieuw-wachtwoord', 'ander-wachtwoord');
  await accounts.login('reset@voorbeeld.nl', 'ander-wachtwoord');

  assert.throws(() => accounts.reject(u.id), /Alleen een wachtende/); // actief account: blokkeren, niet afwijzen
});
