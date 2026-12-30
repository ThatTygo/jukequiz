// Instellingen van een quiz: per quiz opgeslagen (quiz.settings), anders de standaard van de host (data/settings.json).
import type { QuestionType } from './types.ts';
import { DEFAULT_STYLE, isStyle } from './styles.ts';

export interface QuizSettings {
  timer: { on: boolean; seconds: number; autoClose: boolean };
  showQr: boolean; // QR-code om mee te doen in de tv-lobby
  showAnswers: boolean; // antwoorden van spelers op de tv bij het onthullen
  style: string; // stijl-id (zie styles.ts)
  points: Partial<Record<QuestionType, number>>; // punten × per vraagtype (standaard 1)
  redPenalty: number; // strafpunten voor een rode kaart
  clipSeconds: number; // vaste fragmentlengte bij gewone vragen; 0 = zoals in de quiz
}

export const DEFAULT_SETTINGS: QuizSettings = {
  timer: { on: false, seconds: 30, autoClose: true },
  showQr: true,
  showAnswers: false,
  style: DEFAULT_STYLE,
  points: {},
  redPenalty: 3,
  clipSeconds: 0,
};

/** Wat een goed antwoord standaard oplevert (punten × vermenigvuldigt dit). */
export const BASE_POINTS: Record<QuestionType, string> = {
  title_artist: 'titel 1 + artiest 1',
  rebus: 'titel 1 + artiest 1',
  translated: 'titel 1 + artiest 1',
  parody: 'titel 1 + artiest 1',
  intro: 'titel 1 + artiest 1',
  outro: 'titel 1 + artiest 1',
  medley: 'per nummer titel 1 + artiest 1',
  year_exact: 'precies 3, 1 jaar ernaast 2, tot 3 jaar 1',
  year_decade: '1',
  year_order: '2',
  timeline: '1',
  lyrics_finish: '2',
  artist_photo: '1',
  video_still: 'titel 1 + artiest 1',
  connection: '2',
  trivia: '1',
  soundtrack: '1',
};

const num = (v: unknown, min: number, max: number, fb: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && v !== null && v !== '' ? Math.max(min, Math.min(max, n)) : fb;
};
const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);

/** Instellingen samenvoegen (later wint) en controleren: alles van buiten (bestand, host) gaat hierdoor. */
export function mergeSettings(...layers: unknown[]): QuizSettings {
  const s = structuredClone(DEFAULT_SETTINGS);
  for (const l of layers) {
    if (!l || typeof l !== 'object') continue;
    const x = l as Record<string, any>;
    if (x.timer && typeof x.timer === 'object') {
      s.timer = { on: bool(x.timer.on, s.timer.on), seconds: num(x.timer.seconds, 5, 600, s.timer.seconds), autoClose: bool(x.timer.autoClose, s.timer.autoClose) };
    }
    s.showQr = bool(x.showQr, s.showQr);
    s.showAnswers = bool(x.showAnswers, s.showAnswers);
    if (isStyle(x.style)) s.style = x.style;
    if (x.points && typeof x.points === 'object') {
      for (const [t, f] of Object.entries(x.points)) if (t in BASE_POINTS) s.points[t as QuestionType] = num(f, 0, 10, 1);
    }
    s.redPenalty = num(x.redPenalty, 0, 50, s.redPenalty);
    s.clipSeconds = num(x.clipSeconds, 0, 120, s.clipSeconds);
  }
  return s;
}
