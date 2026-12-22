import type { Track } from './sources.ts';

type Named = { title: string; artists: string[] };
const list = (ts: Named[]) => ts.map((t, i) => `${i} | ${t.title} | ${t.artists.join(', ')}`).join('\n');

export const yearsPrompt = (ts: Track[]) => `Hieronder staan nummers met het jaar volgens Spotify (vaak het jaar van een remaster of verzamelalbum) en volgens MusicBrainz (vroegste release; kan ontbreken of fout zijn).
Geef per nummer het jaar waarin deze opname oorspronkelijk uitkwam (bij een cover: het jaar van die cover, niet van het origineel).

index | titel | artiest | spotify | musicbrainz
${ts.map((t, i) => `${i} | ${t.title} | ${t.artists.join(', ')} | ${t.spotifyYear || '?'} | ${t.mbYear ?? '?'}`).join('\n')}

Formaat: [[index, jaar], ...]`;

export const similarPrompt = (ts: Track[], count: number) => `Dit is een Spotify-playlist (titel | artiest):
${list(ts)}

Noem ${count} andere bekende nummers (niet in de lijst) die qua genre, periode en sfeer passen. Ze moeten geschikt zijn voor een muziekquiz: herkenbare hits, liefst van verschillende artiesten.

Formaat: [{"title": "...", "artist": "..."}]`;

export const rebusPrompt = (ts: Track[]) => `Maak puzzels voor een muziekquiz. Spelers moeten de TITEL van het nummer raden.
Nummers (index | titel | artiest):
${list(ts)}

Per nummer twee puzzels:
- "emoji": 2–6 emoji die de titel uitbeelden (via betekenis of klank), als array van strings.
- "classic": een klassieke rebus als array van delen. Een deel is een string (letters of korte woordjes, bv. "+r", "en", "=") of een object {"emoji": "🌳", "minus": "b"} waarbij "minus" de letters zijn die je van het (Engelse of Nederlandse) woord voor de emoji weghaalt. Zorg dat de rebus echt uitkomt op (een herkenbaar deel van) de titel.

Formaat: [{"i": 0, "emoji": ["👑", "🐝"], "classic": [{"emoji": "👑"}, "+", {"emoji": "🐝", "minus": "b"}]}]`;

export const lyricsPrompt = (ts: Track[]) => `Voor de ronde "finish the lyrics": de muziek stopt vlak voor een regel en spelers moeten die regel aanvullen.
Kies per nummer de bekendste, goed te raden regel (liefst uit het refrein, niet de allereerste regel van het nummer, en minstens 20 seconden in het nummer).

${ts.map((t, i) => `### Nummer ${i}: ${t.title} – ${t.artists.join(', ')}\n${(t.lyrics ?? []).map((l, n) => `${n}: [${Math.round(l.ms / 1000)}s] ${l.text}`).join('\n')}`).join('\n\n')}

Formaat: [{"i": 0, "line": 12}]  (line = regelnummer)`;

export const translatePrompt = (chunks: { title: string; artist: string; lines: string[] }[]) => `Voor een muziekquiz: spelers krijgen vertaalde songteksten te zien en moeten het nummer raden.
Vertaal elk fragment op twee manieren:
- "literal": letterlijk, woord-voor-woord en lekker houterig naar het Nederlands (is het origineel Nederlands, dan naar het Engels). Vertaal woorden uit de titel ook letterlijk.
- "chain": alsof het door Google Translate via meerdere talen heen en terug is gegaan (bv. Engels → Japans → Fins → Nederlands): grappig verminkt maar nog net herkenbaar.
Noem nooit de titel of artiest.

${chunks.map((c, i) => `### Fragment ${i} (${c.title} – ${c.artist})\n${c.lines.join('\n')}`).join('\n\n')}

Formaat: [{"i": 0, "literal": ["regel 1", "..."], "chain": ["regel 1", "..."]}]`;

export const parodyPrompt = (ts: Named[], count: number, extra = '') => `${extra ? `Extra wens van de quizmaster: ${extra}\n\n` : ''}Voor de ronde "raad het origineel van de parodie" zoek ik ${count} bekende, grappige parodieën. Spelers horen de parodie en moeten het originele nummer raden, dus het origineel moet goed herkenbaar zijn.

Zorg voor VARIATIE:
- maximaal één parodie per parodie-artiest (dus hooguit één van "Weird Al" Yankovic);
- minstens de helft Nederlandstalig of Vlaams, bijvoorbeeld van André van Duin, Van Kooten en De Bie, Snollebollekes, Lange Frans, Rowwen Hèze, Toon Hermans, cabaretiers, tv-programma's (Toren C, Draadstaal, Even Tot Hier, Lama's, De TV Kantine, Dit Was Het Nieuws) of bekende YouTube-makers;
- ook parodieën die alleen op YouTube staan zijn prima;
- liefst verschillende periodes.
Kies het liefst parodieën op nummers uit deze lijst, of van dezelfde artiesten, genre en periode:
${list(ts)}

Zoek voor elke parodie op YouTube een video waarin de parodie te horen is en geef de video-ID (het deel na "v=" of "youtu.be/"). Geef ook het aantal seconden waarop het herkenbare deel (bv. het refrein) begint.

Geef bij het origineel ook het jaar waarin het oorspronkelijk uitkwam.

Formaat: [{"original": {"title": "...", "artist": "...", "year": 1984}, "parody": {"title": "...", "artist": "..."}, "youtubeId": "...", "startSeconds": 30}]`;
