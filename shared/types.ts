// Quiz-bestand (output van `npm run prep`, met de hand aan te passen)

export interface Song {
  uri?: string; // spotify:track:…
  youtubeId?: string; // alternatief voor uri (parodieën die niet op Spotify staan)
  title: string;
  artists: string[];
  year: number;
  cover?: string;
  alt?: string[]; // andere geldige titels
  fromPlaylist?: boolean;
  startMs: number; // fragment
  durationMs: number;
  trackMs?: number; // lengte van het hele nummer (voor de afspeelbalk)
}

export type QuestionType =
  | 'title_artist'
  | 'year_exact'
  | 'year_decade'
  | 'year_order'
  | 'timeline'
  | 'lyrics_finish'
  | 'rebus'
  | 'translated'
  | 'medley'
  | 'parody'
  | 'intro' // raad het nummer aan de intro (tot de zang begint)
  | 'outro' // raad het nummer aan de laatste 20 seconden
  // Zelf te maken (zonder AI): foto's, eigen vragen en antwoorden
  | 'artist_photo' // wie is dit? (jeugdfoto, bandlid weggelakt)
  | 'video_still' // stilstaand beeld uit een videoclip: titel en artiest
  | 'connection' // de rode draad: wat is het verband tussen deze nummers?
  | 'trivia' // algemene muziekkennis: eigen vraag, open of meerkeuze
  | 'soundtrack'; // bij welke film, serie of game hoort deze muziek?

export type RebusPart = string | { emoji: string; minus?: string };

export interface Question {
  id?: string; // vast ID: antwoorden blijven bij hun vraag als de quiz tijdens het spel verandert
  type: QuestionType;
  songs: Song[]; // de te raden nummers (meestal 1; medley/volgorde meerdere)
  variant?: 'emoji' | 'classic' | 'missing' | 'literal' | 'chain';
  play?: Song; // wat er klinkt als dat niet het antwoord is (parodie)
  puzzle?: RebusPart[]; // rebus: emoji/klassiek/missing
  lines?: string[]; // vertaalde lyrics
  answer?: string; // finish the lyrics: de te raden zin; zelfgemaakte vragen: het goede antwoord (meerkeuze: de goede optie)
  accept?: string[]; // ook goed (andere spelling, trefwoorden)
  ask?: string; // eigen vraagtekst (kennisvraag; bij de andere zelfgemaakte types optioneel)
  choices?: string[]; // kennisvraag: meerkeuze-opties (leeg = open vraag)
  image?: string; // foto of screenshot (/img/…), zichtbaar tijdens de vraag
  revealImage?: string; // foto bij de onthulling (bv. zonder afgedekt bandlid)
  playAt?: 'question' | 'reveal'; // kennisvraag/foto: wanneer het nummer klinkt (standaard: bij de onthulling)
  options?: number[]; // decennium-opties, bv. [1970, 1980, 1990, 2000]
  mix?: Mix; // medley als echte mix (Deezer-fragmenten)
}

/** Medley-mix: kant-en-klaar bestand (ffmpeg) of live gemixt op de tv uit Deezer-fragmenten. */
export interface Mix {
  file?: string; // bv. /media/feest/medley-1.mp3
  deezerIds: number[];
  starts: number[]; // ms waarop elk nummer begint in de mix
  segMs: number; // lengte per nummer
  offsetMs: number; // waar in het fragment van 30 sec we beginnen
  xfMs: number; // overlap (crossfade)
}

export interface Round {
  type: QuestionType;
  title: string;
  questions: Question[];
  startCards?: Song[]; // tijdlijn: startkaart per deelnemer
  off?: boolean; // ronde uitgezet: wordt overgeslagen in het spel
}

export interface Quiz {
  title: string;
  rounds: Round[];
  playlist?: Song[]; // hele playlist, om in de editor nummers uit toe te voegen
  settings?: Partial<import('./settings.ts').QuizSettings>; // eigen instellingen (anders de standaard van de host)
}

// Spel

export type Phase = 'lobby' | 'intro' | 'open' | 'closed' | 'reveal' | 'scores' | 'end';

export type Answer =
  | { title: string; artist: string }
  | { year: number }
  | { decade: number }
  | { order: number[] } // indexen van songs, oud → nieuw
  | { slot: number } // plek in eigen tijdlijn
  | { text: string }
  | { choice: number } // meerkeuze: index in choices
  | { items: { title: string; artist: string }[] }
  | { pass: true }; // speler weet het niet

export type Verdict = 'ok' | 'wrong' | 'doubt' | 'partial';

export interface Part {
  label: string;
  points: number;
  max: number;
  verdict: Verdict;
}

export interface Submission {
  answer?: Answer;
  draft?: Answer; // getypt maar niet ingestuurd: telt als antwoord als de vraag sluit zonder ingestuurd antwoord
  auto?: boolean; // antwoord kwam uit het concept (automatisch ingestuurd)
  parts?: Part[]; // gevuld bij insturen (en bij sluiten voor wie niets instuurde)
  checked?: boolean; // host heeft punten aangepast: blijft staan bij sluiten
  changed?: boolean; // ander antwoord ingestuurd nadat de host het had nagekeken
}

export interface Player {
  id: string;
  name: string;
  connected: boolean;
  adjust: number; // handmatige punten van de host
  cards?: { reason?: string; at: number }[]; // gele kaarten; elke 2e maakt rood (−3)
}

export interface TimerSettings {
  on: boolean;
  seconds: number;
  autoClose: boolean; // na afloop de vraag automatisch sluiten
}

export interface GameState {
  code: string;
  quizFile: string;
  quiz: Quiz;
  mode: 'solo' | 'teams';
  phase: Phase;
  round: number;
  q: number;
  showAnswers?: boolean; // na onthullen de antwoorden van spelers op de tv tonen
  timer?: TimerSettings;
  style?: string; // gekozen stijl (zie shared/styles.ts)
  customStyle?: import('./styles.ts').CustomStyle; // eigen stijl van de host
  showQr?: boolean; // QR-code om mee te doen in de tv-lobby (standaard aan)
  locked?: boolean; // geen nieuwe spelers meer
  deadline?: number; // epoch-ms: einde van de timer voor de open vraag
  players: Player[];
  answers: Record<string, Record<string, Submission>>; // "ronde.vraag" → speler-id → inzending
}

// Wat een scherm ziet

export interface PublicPlayer {
  id: string;
  name: string;
  connected: boolean;
  score: number;
  answered: boolean;
  cards: number; // aantal gele kaarten (rood = elke 2)
}

export interface View {
  code: string;
  style: string; // stijl voor alle schermen
  customStyle?: import('./styles.ts').CustomStyle; // als style = 'custom' (host: altijd, om verder te ontwerpen)
  mode: 'solo' | 'teams';
  phase: Phase;
  quizTitle: string;
  round: number;
  q: number;
  roundCount: number;
  roundTitle: string;
  roundType?: QuestionType;
  questionCount: number;
  question?: Question; // zonder antwoorden behalve bij reveal (zie viewFor)
  players: PublicPlayer[];
  // alleen speler
  me?: { id: string; name: string; score: number; rank: number; cards: number; submission?: Submission; timeline?: Song[] };
  // tv bij reveal / host altijd
  results?: Record<string, Part[]>;
  // alleen host
  answers?: Record<string, Submission>;
  quizzes?: string[];
  quizFile?: string; // geladen quiz-bestand (voor de editor)
  overview?: Overview; // alleen host
  audio?: PlayCommand; // alleen host: standaardfragment bij de huidige vraag (afspeelbalk)
  showAnswers?: boolean; // host en tv: antwoorden van spelers tonen bij onthullen
  showQr?: boolean; // host en tv: QR-code in de lobby
  timer?: { leftMs: number; totalMs: number; autoClose: boolean }; // lopende timer (open vraag)
  timerSettings?: TimerSettings; // alleen host
  timelines?: Record<string, PlayerTimeline>; // alleen host, in een tijdlijn-ronde
  settings?: import('./settings.ts').QuizSettings; // alleen host: instellingen die nu gelden
  cardLog?: { playerId: string; name: string; kind: 'yellow' | 'red'; reason?: string; at: number }[]; // alleen host: alle kaarten, oudste eerst
  lanUrl?: string;
  spotify?: boolean;
  playing?: boolean; // tv speelt nu muziek
  screen?: 'intern' | 'extern'; // tv-scherm via sleutel-link of via koppelcode
  locked?: boolean; // host: kamer op slot
  guest?: boolean; // host: gastkamer (alleen de openbare catalogus, geen editor)
  admin?: boolean; // host: kamer van een admin (Claude, quiz maken van een playlist, standaardinstellingen)
}

/** Host-overzicht: de hele quiz met per nagekeken vraag de uitslag. */
export interface QuestionStats {
  good: number; // spelers met alle punten
  total: number; // spelers die nagekeken zijn
  points: number;
  max: number;
}
export interface Overview {
  rounds: { title: string; type: QuestionType; questions: Question[]; best?: { names: string[]; points: number } }[];
  stats: Record<string, QuestionStats>; // per vraag-ID
}

/** Wat de tv nu afspeelt (voor de afspeelbalk in het host-paneel). */
export interface PlayerPos {
  qid?: string;
  title: string;
  positionMs: number;
  durationMs: number; // lengte van het nummer of de mix (0 = onbekend)
  playing: boolean;
  fragStart: number; // standaardfragment
  fragEnd: number;
  seekable: boolean;
}

/** Tijdlijn van één speler (host): kaarten oud → nieuw, en waar hij het huidige nummer neerlegde. */
export interface PlayerTimeline {
  cards: (Song & { start?: boolean })[];
  slot?: number; // gekozen plek voor de huidige vraag (index in cards)
}

/** Melding van een kaart (groot op tv en telefoon). */
export interface CardEvent {
  playerId: string;
  name: string;
  kind: 'yellow' | 'red';
  reason?: string;
  penalty: number; // strafpunten van deze kaart (rood: 3)
}

// Afspelen: server → tv
export interface PlayCommand {
  qid?: string; // bij welke vraag dit hoort (voor de afspeelbalk)
  segments: Song[]; // achter elkaar afspelen
  labels?: string[]; // tv toont welk fragment speelt ("A", "B", …)
  mix?: Mix; // in plaats van segments
}
