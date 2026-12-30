import type { Answer, Question, QuestionType, Song } from '../shared/types.ts';

export const artists = (s: Song) => s.artists.join(', ');
export const songText = (s: Song) => `${s.title} – ${artists(s)}${s.year ? ` (${s.year})` : ''}`;
export const letter = (i: number) => String.fromCharCode(65 + i);

export const roundInfo: Record<QuestionType, string> = {
  title_artist: 'Raad de titel en de artiest.',
  year_exact: 'In welk jaar kwam het uit? Exact goed: 3 punten, 1 jaar ernaast: 2, 3 jaar ernaast: 1.',
  year_decade: 'Uit welk decennium komt dit nummer?',
  year_order: 'Je hoort een paar fragmenten. Zet ze op volgorde van oud naar nieuw.',
  timeline: 'Leg elk nummer op de goede plek in je eigen tijdlijn. Goed = kaart erbij!',
  lyrics_finish: 'De muziek stopt… hoe gaat de tekst verder?',
  rebus: 'Los de puzzel op: welk nummer is dit?',
  translated: 'De tekst is vertaald. Welk nummer is het?',
  medley: 'Een medley! Raad van elk stukje de titel en artiest.',
  parody: 'Je hoort een parodie. Van welk origineel nummer?',
  intro: 'Je hoort alleen de intro, tot de zang begint. Welk nummer is het? Titel en artiest.',
  outro: 'Je hoort de laatste 20 seconden van een nummer. Welk nummer is het? Titel en artiest.',
  artist_photo: 'Je ziet een foto. Welke artiest is dit?',
  video_still: 'Een beeld uit een videoclip, zonder geluid. Welk nummer is het? Titel en artiest.',
  connection: 'Je hoort een paar nummers. Wat is de rode draad: wat hebben ze met elkaar gemeen?',
  trivia: 'Vragen over muziek: geschiedenis, artiesten, het Songfestival en prijzen.',
  soundtrack: 'Herken je deze muziek? Bij welke film, serie of game hoort hij?',
};

export const prompt: Record<QuestionType, string> = {
  title_artist: 'Wat is de titel en wie is de artiest?',
  year_exact: 'In welk jaar kwam dit uit?',
  year_decade: 'Uit welk decennium?',
  year_order: 'Zet op volgorde: oud → nieuw',
  timeline: 'Waar hoort dit in je tijdlijn?',
  lyrics_finish: 'Hoe gaat het verder?',
  rebus: 'Welk nummer is dit?',
  translated: 'Welk nummer is dit?',
  medley: 'Welke nummers hoor je?',
  parody: 'Van welk nummer is dit de parodie?',
  intro: 'Welk nummer begint zo?',
  outro: 'Welk nummer eindigt zo?',
  artist_photo: 'Wie is dit?',
  video_still: 'Uit welke videoclip komt dit?',
  connection: 'Wat is de rode draad?',
  trivia: 'Muziekvraag',
  soundtrack: 'Bij welke film, serie of game hoort dit?',
};

/** Vraagtekst: de eigen tekst uit de quiz, anders de standaard van het type. */
export const askOf = (q: Question) => q.ask?.trim() || prompt[q.type];

export function answerText(a: Answer | undefined, q?: Question): string {
  if (!a) return '—';
  if ('pass' in a) return 'Gepast';
  if ('title' in a) return `${a.title || '…'} – ${a.artist || '…'}`;
  if ('year' in a) return String(a.year);
  if ('decade' in a) return `${a.decade}s`;
  if ('choice' in a) return q?.choices?.[a.choice] ?? letter(a.choice);
  if ('order' in a) return a.order.map(letter).join(' → ');
  if ('slot' in a) return `plek ${a.slot + 1}`;
  if ('text' in a) return a.text;
  if ('items' in a) return a.items.map((x, i) => `${i + 1}. ${x.title || '…'} – ${x.artist || '…'}`).join(' | ');
  return '—';
}

/** Speelt er muziek tijdens de vraag? (Niet bij rebus, vertaald en foto's; kennisvraag alleen als dat zo is ingesteld.) */
export const hasQuestionAudio = (q: Question) =>
  !['rebus', 'translated', 'artist_photo', 'video_still'].includes(q.type) && (q.type !== 'trivia' || (q.playAt === 'question' && q.songs.length > 0));
