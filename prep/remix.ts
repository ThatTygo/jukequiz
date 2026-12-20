// Medley-mixen (opnieuw) maken voor een bestaande quiz: npm run remix -- quizzes/feest.json
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Quiz } from '../shared/types.ts';
import { buildMix, hasFfmpeg } from './mix.ts';

const file = process.argv[2];
if (!file) {
  console.log('Gebruik: npm run remix -- quizzes/<naam>.json');
  process.exit(1);
}
const quiz: Quiz = JSON.parse(readFileSync(file, 'utf8'));
const slug = basename(file, '.json');
const ffmpeg = hasFfmpeg();
if (!ffmpeg) console.log('⚠ ffmpeg niet gevonden: alleen live-mixen op de tv. Voor kant-en-klare mixen: sudo apt install ffmpeg');
let n = 0;
for (const r of quiz.rounds)
  for (const q of r.questions)
    if (q.type === 'medley') {
      n++;
      q.mix = await buildMix(q.songs, `media/${slug}/medley-${n}.mp3`, ffmpeg, (m) => console.log(`  ⚠ ${m}`));
      console.log(`Medley ${n}: ${q.mix?.file ? `mix-bestand ${q.mix.file}` : q.mix ? 'live mix op de tv' : 'geen mix (oude manier)'}`);
    }
writeFileSync(file, JSON.stringify(quiz, null, 2));
console.log(n ? `✅ ${file} bijgewerkt` : 'Geen medley-vragen in deze quiz');
