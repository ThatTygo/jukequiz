// Accounts beheren op de server (ook via `bin/jukequiz account …`):
//   admin <e-mail>               account (eerst aanmelden op de site) actief + admin maken; het eerste admin-account krijgt
//                                de eigen kamer van de server en alle quizzes uit quizzes/ (die map blijft zoals hij is)
//   import <bestand.json> [e-mail] quiz-bestand als nieuwe versie opslaan (standaard bij de eigenaar van de eigen kamer)
//   lijst                        alle accounts
//   nieuwe-sleutel               nieuwe host-sleutel (256 bit) voor de eigen kamer; oude host- en tv-links stoppen
import { existsSync } from 'node:fs';
import * as accounts from './accounts.ts';
import { db } from './db.ts';
import * as quizzes from './quizzes.ts';

const [cmd, a, b] = process.argv.slice(2);
const die = (msg: string) => (console.error(`⚠ ${msg}`), process.exit(1));
const mainOwner = () => (db.prepare("SELECT id FROM users WHERE room = 'main'").get() as { id: number } | undefined)?.id;

function userFor(email: string) {
  return accounts.byEmail(email) ?? die(`Geen account met ${email}. Meld je eerst aan op de site (Inloggen → Aanmelden).`);
}

if (cmd === 'admin' && a) {
  const u = userFor(a);
  accounts.setStatus(u.id, 'active');
  accounts.setRole(u.id, 'admin');
  console.log(`✅ ${u.email} is nu actief en admin`);
  if (!mainOwner()) {
    db.prepare("UPDATE users SET room = 'main', room_secret = NULL WHERE id = ?").run(u.id);
    console.log('✅ De eigen kamer van deze server hoort nu bij dit account');
    const dir = quizzes.dirSource('quizzes');
    const todo = dir.list().filter((f) => !quizzes.exists(u.id, f));
    for (const f of todo) quizzes.importFile(u.id, `quizzes/${f}`, 'Overgenomen uit quizzes/');
    console.log(`✅ ${todo.length} quizzes overgenomen uit quizzes/ (de map zelf is niet aangepast)`);
  } else if (u.room === null) {
    const { giveRoom } = await import('./rooms.ts');
    console.log(`✅ Eigen kamer: ${giveRoom(u.id)} (de eigen kamer van de server hoort al bij een ander account)`);
  }
} else if (cmd === 'import' && a) {
  if (!existsSync(a)) die(`${a} niet gevonden`);
  const owner = b ? userFor(b).id : (mainOwner() ?? die('De eigen kamer hoort nog bij geen account: eerst jukequiz account admin <e-mail>'));
  const file = quizzes.checkName(a.split('/').pop()!);
  quizzes.importFile(owner, a, `${file}: vanaf de laptop`, file);
  console.log(`✅ ${file} opgeslagen (nieuwe versie)`);
} else if (cmd === 'lijst') {
  for (const u of accounts.listUsers()) console.log(`${String(u.id).padStart(4)}  ${u.status.padEnd(8)} ${u.role.padEnd(6)} ${(u.room ?? '-').padEnd(7)} ${u.email}  (${u.name})`);
} else if (cmd === 'nieuwe-sleutel') {
  const { newHostKey } = await import('./rooms.ts');
  newHostKey();
  console.log('✅ Nieuwe host-sleutel. Herstart de server (sudo systemctl restart jukequiz); daarna: jukequiz links, of log in op de site.');
} else {
  console.log('Gebruik: jukequiz account admin <e-mail> | import <bestand.json> [e-mail] | lijst | nieuwe-sleutel');
  process.exit(1);
}
