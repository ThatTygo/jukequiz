// Bestaande quiz bijwerken:
//   npm run remix -- quizzes/feest.json            medley-mixen (opnieuw) maken
//   npm run remix -- quizzes/feest.json --parody   parodie-ronde opnieuw laten maken door Claude
// Werkt op een bestand in quizzes/ (op de laptop, vóór `jukequiz send`). Quizzes op de server pas je aan in de editor.
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { Quiz, Song } from '../shared/types.ts';
import { dirSource } from '../server/quizzes.ts';
import { buildMix, hasFfmpeg } from './mix.ts';
import { askParodies, parodyQuestions } from './parody.ts';

const [arg, flag] = process.argv.slice(2);
// "feest", "feest.json" en "quizzes/feest.json" mogen alle drie.
const dir = dirSource('quizzes');
const file = arg && `${basename(arg, '.json')}.json`;
if (!file || !dir.list().includes(file)) {
  if (arg) console.log(`Quiz "${arg}" niet gevonden.`);
  console.log('Gebruik: npm run remix -- <naam> [--parody]\n\nQuizzes:');
  for (const f of dir.list()) console.log(`  ${basename(f, '.json')}`);
  process.exit(1);
}
const quiz: Quiz = dir.read(file);

if (flag === '--parody') {
  const songs = new Map<string, Song>();
  for (const r of quiz.rounds) for (const q of r.questions) for (const s of q.songs) songs.set(s.title, s);
  let round = quiz.rounds.find((r) => r.type === 'parody');
  const count = round?.questions.length || 4;
  console.log(`🤖 Claude zoekt ${count} parodieën (dit kan een paar minuten duren)…`);
  const questions = await parodyQuestions(await askParodies([...songs.values()], count), count, (m) => console.log(`  ⚠ ${m}`));
  if (!questions.length) throw new Error('Geen bruikbare parodieën gevonden; quiz niet aangepast');
  if (!round) quiz.rounds.push((round = { type: 'parody', title: `Ronde ${quiz.rounds.length + 1}: Parodie!`, questions: [] }));
  round.questions = questions;
  for (const q of questions) console.log(`  ${q.play!.title} – ${q.play!.artists[0]} ${q.play!.youtubeId ? '(YouTube)' : '(Spotify)'}  →  ${q.songs[0].title} – ${q.songs[0].artists[0]}`);
} else {
  const slug = basename(file, '.json'); // mp3 heet zoals in de editor: medley-<vraag-id>.mp3
  const ffmpeg = hasFfmpeg();
  if (!ffmpeg) console.log('⚠ ffmpeg niet gevonden: alleen live-mixen op de tv. Voor kant-en-klare mixen: sudo apt install ffmpeg');
  let n = 0;
  for (const r of quiz.rounds)
    for (const q of r.questions)
      if (q.type === 'medley') {
        n++;
        q.mix = await buildMix(q.songs, `media/${slug}/medley-${q.id ?? n}.mp3`, ffmpeg, (m) => console.log(`  ⚠ ${m}`));
        console.log(`Medley ${n}: ${q.mix?.file ? `mix-bestand ${q.mix.file}` : q.mix ? 'live mix op de tv' : 'geen mix (oude manier)'}`);
      }
  if (!n) console.log('Geen medley-vragen in deze quiz');
}
writeFileSync(`quizzes/${file}`, JSON.stringify(quiz, null, 2) + '\n');
console.log(`✅ quizzes/${file} bijgewerkt. Online zetten: jukequiz send quizzes/${file}`);
