// Beheer van quizzes/ vanaf de commandoregel (op de VPS):
//   npx tsx server/quizzes-cli.ts init                    quizzes/ als git-repo starten met alle bestaande quizzes
//   npx tsx server/quizzes-cli.ts adopt x.json "bericht"  een (geüpload) bestand vastleggen als nieuwe versie
import * as quizzes from './quizzes.ts';

const [cmd, file, message] = process.argv.slice(2);
if (cmd === 'init') {
  for (const f of quizzes.listFiles()) quizzes.read(f); // ID's toevoegen = vastleggen
  quizzes.initAll();
  console.log(`✅ quizzes/ staat in git (${quizzes.listFiles().length} quizzes)`);
} else if (cmd === 'adopt' && file) {
  quizzes.adopt(file, message || `${file}: vanaf de laptop`);
  console.log(`✅ ${file} vastgelegd`);
} else {
  console.log('Gebruik: npx tsx server/quizzes-cli.ts init | adopt <bestand.json> [bericht]');
  process.exit(1);
}
