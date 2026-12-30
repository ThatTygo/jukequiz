# Plan: meerdere kamers tegelijk (publieke release)

Status: ontwerp, nog geen code. Geschreven op 30-12-2026.

## Samenvatting en advies

**Een publieke release voor 100.000+ gebruikers morgen raad ik af.** Er zijn twee blokkades, en de kamers zijn de kleinste daarvan:

1. **Spotify mag niet en kan niet.** In de Developer Policy van Spotify staat letterlijk: *"Do not create a game, including trivia quizzes."* (III.2). Verder: de Web Playback SDK vereist Premium, mag niet in commerciële projecten zonder schriftelijke toestemming, en een app in de gratis laag ("Personal", vroeger *development mode*) werkt voor de eigenaar plus **hooguit 5 andere gebruikers**. De laag voor iedereen ("Business") is alleen voor geregistreerde bedrijven met verificatie en goedkeuring, en die keurt Spotify voor een quiz niet goed. Ook mixen is verboden (III.7), en dat raakt de medleys. Voor iedereen behalve de host zelf moet de muziek dus ergens anders vandaan komen.
2. **Quizzes maken draait op jouw eigen abonnementen.** `prep/` en `server/claudeEdit.ts` lezen playlists via jouw Spotify-login en roepen `claude` aan op jouw Pro-abonnement. Dat kun je niet openzetten voor onbekenden, vanwege de kosten, de voorwaarden en het misbruik.

Het eerlijke minimum voor een publieke lancering (details in §7):

- kamers met eigen staat en sleutels (fase 1 en 2),
- een publieke modus zonder Spotify en Claude, met een vaste catalogus van quizzes die jij maakt en met audio waarvan de rechten in orde zijn (fase 3),
- misbruikgrenzen en een harde bovengrens op het aantal kamers, met een nette melding "het is druk",
- een belastingtest met meerdere kamers op de echte VPS.

Realistisch is dat **1 à 2 weken werk**. Wil je toch morgen iets laten zien? Doe dan een **gesloten bèta** met een vast maximum aan kamers (fase 1 en 2 plus de grenzen uit §5) en de quizzes die er nu al zijn. Spotify blijft daarin alleen voor jouw eigen kamer.

---

## 1. Kamers: elk met eigen staat, host-sleutel, tv en Spotify

### Nu

- `server/game.ts`: één `export let state` op moduleniveau. Alle ±40 functies (`join`, `submit`, `next`, `viewFor`, …) lezen en schrijven die ene staat. Verder één `SETTINGS` (`data/settings.json`).
- `server/index.ts`: één `HOST_KEY` (`data/host-key.txt`), één `screen`, één `pending` (koppelcodes), één `playing`/`lastPos`, en één timer elk voor `autoClose`, `soon` en `saveTimer`. Socket.io-kamers heten `host`, `tv` en `p:<id>`.
- `server/spotify.ts`: één `TOKEN_FILE` en één `verifier` op moduleniveau. Logt een tweede host tegelijk in, dan overschrijft die de verifier van de eerste. Er is ook geen OAuth-`state`-parameter, dus geen bescherming tegen CSRF.
- `server/jobs.ts`: één lijst taken, die naar `host` gaat.

### Ontwerp

**`server/game.ts` → `createGame(state, file)`.** Zet de hele module in een fabrieksfunctie die de functies teruggeeft. Dat is mechanisch werk: `state` wordt een variabele binnen de closure, en de exports worden de velden van het object dat terugkomt. `readJson`, `cleanAnswer` en `newCode` blijven op moduleniveau.

- *Waarom geen "huidige kamer omzetten" vóór elke aanroep?* Dat zijn maar 10 regels, maar `handleEdit` is async (`await` tussendoor) en de timers lopen later af. Dan schrijf je zomaar in de verkeerde kamer. De fabriek is groter, maar wel correct.
- `game.test.ts` en `grading.test.ts`: in plaats van `game.state = …` komt `const game = createGame(fresh())`.

**Nieuw `server/rooms.ts`** (±80 regels): `Map<code, Room>`, met

```ts
interface Room {
  code: string;            // 6 tekens (zie §5)
  game: ReturnType<typeof createGame>;
  hostKeyHash: string;     // sha256 van de host-sleutel; de sleutel zelf alleen in de host-link
  screen: 'intern' | 'extern';
  playing: boolean; lastPos: PlayerPos | null;
  timers: { autoClose?: Timeout; soon?: Timeout; save?: Timeout };
  lastActive: number;      // voor opruimen (§2)
  spotify?: Token;         // alleen eigen/privé-installatie (§4)
}
```

met `get(code)` (laadt de kamer van schijf als die niet in het geheugen staat), `create()`, `evict(code)` en `sweep()`.

**`server/index.ts`:**

- De handshake krijgt `auth.room` (de code). Hosts en tv's sturen hun sleutel mee, en `verify(room, key)` vergelijkt met `timingSafeEqual` op de hash.
- Socket.io-kamers krijgen de code als voorvoegsel: `${code}:host`, `${code}:tv` en `${code}:p:${id}`. `socket.data.room = code`.
- `broadcast`, `broadcastSoon`, `scheduleAutoClose`, `saveSoon`, `play` en `syncConnected` krijgen een `room`-argument en gebruiken `room.timers`.
- `syncConnected` loopt nu over alle sockets van de server. Per kamer wordt dat `io.sockets.adapter.rooms.get(`${code}:p:${id}`)`.
- HTTP: `/api/info`, `/api/spotify-token`, `/api/preview/:id`, `/media` en `/auth/*` krijgen `?room=CODE`, en `trusted(req)` wordt `trusted(req, room)`.
- Nieuw: `POST /api/rooms` geeft `{ code, hostKey }` terug. Met grens per IP (§5).
- `pending` (tv's die wachten op koppeling) blijft één map, maar met **6 cijfers** in plaats van 4 en een grens per IP in plaats van de huidige `pending.size >= 20` voor iedereen samen. `pair` koppelt de tv aan de kamer van de host die de code intypt.

**`server/jobs.ts` / `server/edit.ts` / `server/claudeEdit.ts`:** taken gaan naar `${code}:host`. `handleEdit` krijgt de kamer mee via `EditHooks`, zodat `gameChanged` de goede kamer uitzendt. In publieke modus staat het hele `edit`-kanaal uit (fase 3, §6).

**`server/quizzes.ts`:** `listFiles()` toont nu álle quizzes aan iedereen met de sleutel. In publieke modus wordt dat de catalogus: alleen lezen, en alleen quizzes die je hebt vrijgegeven (bijvoorbeeld `quizzes/publiek/`). Eigen quizzes per host komen pas met accounts. Dat valt buiten dit plan.

**`server/game.ts` instellingen:** `data/settings.json` ("opslaan als standaard") is van jou. In publieke modus verdwijnt die knop, en de instellingen staan alleen in de staat van de kamer.

**Client (`web/`):**

- `web/key.ts`: sleutels per kamer: `localStorage['muziekquiz-host:<CODE>']`. De oude sleutels blijven werken voor de standaardkamer (§6).
- `web/socket.svelte.ts`: `connect()` stuurt `room` mee in `auth`, en ook als query (`io({ query: { room } })`) voor de verdeling over processen (§3).
- `web/Home.svelte`: knop *Nieuwe kamer* → `POST /api/rooms` → naar `#/host?room=…&key=…`.
- `web/Tv.svelte`: standaard koppelen met een code (de bestaande `extern`-route). Daar is geen link met sleutel voor nodig.
- `web/Play.svelte`: QR en link worden `…/#/play?room=CODE`. Dat zit er al half in, want de code wordt nu ook al vooraf ingevuld.

## 2. Opslag en geheugen per kamer

### Gemeten en geschat

| | Grootte |
|---|---|
| Quiz-JSON (`quizzes/*.json`) | 7–104 KB; geparsed in het geheugen ±2–3× |
| Speler met socket, na aanmelden en antwoorden | ±40–80 KB |
| Socket zonder aanmelding (beginscherm) | ±19 KB |
| Kamer met 10 spelers | ±0,5–1 MB |
| `game.json` bij 150 spelers (comment in `index.ts`) | 1+ MB, **elke seconde** weggeschreven |

Hoe het nu opslaat, past niet bij veel kamers. 300 actieve kamers die elke seconde hun hele staat wegschrijven, zijn tientallen MB/s aan schrijfwerk op een kleine VPS.

### Keuze: per kamer een bestand (eerst), SQLite (later)

| | Bestand per kamer `data/rooms/<CODE>.json` | SQLite (`node:sqlite`, ingebouwd in Node 22) |
|---|---|---|
| Code | Hergebruikt `readJson` en `save()` met een pad: bijna niets nieuw | Schema, queries, migraties |
| Atomair | Ja (tmp + rename, zit er al in) | Ja |
| Opruimen | `readdir` + `mtime` | `DELETE … WHERE updated_at < ?` |
| Meerdere processen | Goed, zolang elke kamer bij één proces hoort (§3) | Goed (WAL) |
| Nodig voor | Kamers | Accounts, eigen quizzes per host, statistiek |

**Advies:** begin met een bestand per kamer. Dat is de kleinste stap, en elke kamer hoort toch maar bij één proces. Pak SQLite pas als er accounts en quizzes per host komen. `node:sqlite` geeft in Node 22 nog een waarschuwing dat het experimenteel is. Geen nieuwe dependency nodig.

### Regels

- **Bewaren bij een fasewissel** (open/dicht/onthullen/stand) plus hooguit 1× per 5 s tijdens een vraag (nu 1× per seconde). Bij afsluiten (`SIGTERM`) alle kamers wegschrijven waarvan de opslag nog wacht.
- **Uit het geheugen** na 10 min zonder verbonden sockets: bewaren, timers stoppen, uit de `Map`. Bij een nieuwe verbinding weer laden (`rooms.get`).
- **Verwijderen** na 24 uur zonder activiteit. Dat is ook goed voor de privacy: er staan namen van spelers in. Voor 100k gebruikers zijn dat duizenden bestanden per dag. Dat kan prima, met één `sweep()` per uur.
- `state.quiz` is een kopie van de quiz in elke kamer. Bij 1.000 kamers met dezelfde catalogusquiz is dat 1.000 kopieën. Op te lossen met alleen `quizFile` + versie in de staat, en de quiz uit een gedeelde cache. Pas doen als de meting zegt dat geheugen de grens is.

## 3. Hoeveel kamers en spelers kan één VPS aan?

### Meting (vandaag, op de huidige code: één kamer)

Script: `loadtest-een-kamer.mjs` in de gedeelde notities-map (dezelfde aanpak als de stresstest van 150 spelers uit de README: echte socket.io-clients, aanmelden, concepten typen, antwoorden). Een losse server met tijdelijke `GAME_FILE`/`QUIZ_DIR`, `demo.json`, alleen websocket. **Gedraaid op de laptop (14 kernen), niet op de VPS**: geheugen kun je één op één overnemen, CPU op de VPS reken ik 2× trager.

| Situatie | RSS server | CPU |
|---|---|---|
| Lege server | 88–94 MB | – |
| + 1.000 sockets zonder aanmelding | +21 MB | – |
| + 3.000 sockets zonder aanmelding | +56 MB (±19 KB per stuk) | – |
| + 200 spelers aangemeld | +6–9 MB; aanmelden 150–175 ms, ack ≤ 20 ms | – |
| Vraag open → alle 200 telefoons hebben het | ≤ 19 ms | – |
| 200 spelers: elk 5 concepten + insturen, verspreid over 5 s | +8 MB | 0,8–1,0 s CPU in 7 s (±13% van één kern) |
| Sluiten + onthullen bij 200 spelers | – | 50–60 ms |

**Omrekening (schatting, nog niet gemeten met meerdere kamers):**

- CPU: ±5 ms per speler per vraag op de laptop, dus ±10 ms op de VPS. Bij één vraag per ±60 s is dat ±0,17 ms CPU per speler per seconde. Theoretisch zo'n 6.000 spelers per kern; met 50% marge **±3.000 spelers per vCPU**. Kleine kamers zijn per speler goedkoper, want elke uitzending kost O(spelers) aan views per kamer.
- Geheugen: `MemoryMax=650M` − ±90 MB basis − marge = ±450 MB → **±5.000 spelers** (incl. kamerstaat), zonder ffmpeg/prep/Claude.
- **Conclusie: de huidige VPS (848 MB) houdt ±2.000–3.000 spelers tegelijk aan, ofwel ±200–300 kamers van 10.** Het geheugen is eerder op dan de CPU.

Wat betekent 100k gebruikers? Als het een virale dag wordt en 5–10% tegelijk op de piekavond speelt, zijn dat **5.000–10.000 spelers tegelijk (500–1.000 kamers)**. Dat past niet op de huidige VPS.

### Echte meting (onderdeel van fase 2)

Breid het script uit met `KAMERS × SPELERS` (bijvoorbeeld 300×10, 100×30, 20×150), elk met een eigen host-socket en een eigen ritme van vragen (vraag open, 20 s antwoorden, sluiten, onthullen, volgende). Meet RSS, CPU, de vertraging van de event loop (`perf_hooks.monitorEventLoopDelay`, p99 < 100 ms) en de wachttijd van ack's. Draai het **op de VPS zelf**, met de client op een andere machine (de client kost zelf ook CPU). Leg daar `MAX_ROOMS` en `MAX_SOCKETS` op vast.

### Wanneer en hoe horizontaal opschalen

Geen Redis-adapter nodig. **Elke kamer hoort bij precies één Node-proces**, en de proxy stuurt op kamercode:

```caddy
quiz.example.nl {
    reverse_proxy 127.0.0.1:3001 127.0.0.1:3002 127.0.0.1:3003 127.0.0.1:3004 {
        lb_policy query room   # zelfde ?room= → zelfde proces
    }
}
```

- Alle verkeer van een kamer (socket.io incl. polling, `/api/*?room=`, `/media`) komt zo bij hetzelfde proces. Sticky sessions zijn daarmee vanzelf geregeld, en de `@socket.io/redis-adapter` is pas nodig voor iets dat over kamers heen gaat (bijvoorbeeld een wereldwijde ranglijst). Dat is er niet.
- Opslag als bestand per kamer werkt met meerdere processen op één machine (elke kamer heeft één schrijver). Met meerdere machines moet de opslag gedeeld zijn (SQLite volstaat dan niet → Postgres), of de proxy stuurt naar een machine in plaats van een proces.
- Valt een proces uit (herstart), dan laadt het zijn kamers weer van schijf. De clients maken vanzelf opnieuw verbinding.
- **Wanneer:** zodra de meting op één proces in de buurt van de grens komt. Waarschijnlijk meteen bij de lancering: neem een VPS met 4 vCPU en 8 GB (±€20–40 per maand) en draai 3–4 processen (`muziekquiz@.service` als systemd-template met `PORT=300%i`).
- Een nieuwe kamer wordt aangemaakt door het proces dat `POST /api/rooms` krijgt. Dat request heeft nog geen `room`, dus komt het op een willekeurig proces terecht, en daarna stuurt de hash de kamer naar een ander proces. Oplossing: de client kiest zelf een code (`POST /api/rooms?room=<willekeurig>`), en de server weigert als die al bestaat. Of: de server laadt een kamer altijd van schijf als hij hem niet kent (zie `rooms.get`).

## 4. Spotify, en wat in plaats daarvan

### Regels van Spotify (gecontroleerd op 30-12-2026)

- **Developer Policy III.2:** *"Do not create a game, including trivia quizzes."* Dat geldt voor het hele platform (Web API én Playback SDK), dus ook voor het inlezen van playlists. De compliance-uitleg van Spotify noemt een "name that tune"-quiz zelfs als voorbeeld van wat niet mag.
- **III.7:** mixen of laten overlappen met andere audio mag niet → medleys.
- **IV.1:** streamen alleen voor Premium-abonnees. **Web Playback SDK:** *"requires a Spotify Premium subscription"* en *"must not be used in commercial projects without Spotify's prior written approval."*
- **Toegangslagen:** de gratis laag ("Personal") is voor de eigenaar (Premium verplicht) plus hooguit 5 gebruikers die je in User Management toevoegt. De laag voor iedereen ("Business") eist een geregistreerd bedrijf, verificatie en goedkeuring. Volgens andere bronnen (niet van Spotify zelf) sinds 2025 ook ±250.000 MAU. Spotify beslist zelf en kan dit veranderen.

**Gevolg:** Spotify per kamer (punt 1) heeft alleen zin voor een privé-installatie met jou en hooguit 5 vrienden die je in het dashboard toevoegt. Bouw het wel netjes (token per kamer, OAuth-`state` = kamercode + nonce, `verifier` per `state` in een `Map`), maar **in publieke modus staat Spotify helemaal uit**: geen login, geen `/api/spotify-token`, geen import van playlists.

### Wat in plaats daarvan

| Bron | Werkt zonder login | Beperkingen | Geschikt voor |
|---|---|---|---|
| **Deezer-fragmenten** (30 s, zit al in `prep/sources.ts` en `/api/preview`) | Ja | Vast stuk van 30 s: `startMs`, *intro* en *finish the lyrics* passen niet. Links verlopen. API ±50 verzoeken per 5 s **per IP** (externe bronnen), dus nooit via de server voor alle kamers. Commercieel gebruik volgens Deezer alleen via hun partnerformulier | title_artist, jaar, decennium, oud/nieuw, tijdlijn, medley (vooraf gemixt) |
| **iTunes/Apple-fragmenten** (Search API) | Ja | 30 s, ±20 verzoeken per minuut, alleen om de muziek te promoten (met link naar de store) | Als Deezer een nummer niet heeft |
| **YouTube IFrame** (zit al in `web/youtube.ts`) | Ja | Speler zichtbaar en ≥ 200×200, niet verbergen, geen losse audio. De video verraadt vaak het antwoord. Reclame | Alleen de onthulling en parodieën |
| **Host speelt zelf af** (geen API) | Ja | Het host-paneel toont "speel *Titel – Artiest* vanaf 1:00" plus een gewone `open.spotify.com/track/…`-link. De host speelt af op een eigen telefoon of speaker. Minder strak, de host ziet het antwoord (dat doet hij nu ook al) | Alle vraagsoorten, ook intro en lyrics |
| **Muziek met licentie** (partner/bibliotheek) | – | Kost geld en een contract | Lange termijn, als het echt commercieel wordt |

**Advies voor de publieke modus:** Deezer-fragmenten als standaard, met de "host speelt zelf af"-modus als terugval. Dan werkt elke vraagsoort, zonder API. Vraag Deezer via het partnerformulier om toestemming vóórdat er geld of reclame bij komt.

Technisch:

- De tv haalt de fragment-URL zelf op (in de browser van de host, dus over het IP van de host). `/api/preview` verdwijnt in publieke modus. Anders loopt al het verkeer (±0,5 MB per vraag per kamer) en de Deezer-limiet over één server-IP. Controleer of `api.deezer.com` CORS toestaat. Zo niet, dan JSONP (`output=jsonp`).
- Live mixen in de browser (`web/mix.ts`) heeft CORS op het mp3-bestand nodig. Daarom medleys in de catalogus vooraf mixen met ffmpeg (bestaat al: `npm run remix`) en als bestand serveren via `/media`. Of via een CDN of Cloudflare-cache, niet via Node.
- `web/spotify.ts` (startPlayer/loadSdk) wordt in publieke modus een `<audio>`-speler voor `segments`, met het fragment in plaats van `startMs`. In `shared/types.ts` krijgt `Song` een `deezerId?`, gevuld bij het maken van de catalogus.
- *Intro* en *finish the lyrics* uit de catalogus halen, of alleen met "host speelt zelf af".

## 5. Misbruikgrenzen

Alles in het geheugen per proces (een `Map` met tellers per sleutel, één keer per minuut opgeruimd): ±40 regels, geen dependency. Het IP komt uit `X-Forwarded-For` (eerste hop van de proxy), met `app.set('trust proxy', 'loopback')`. Bij socket.io via `socket.handshake.headers`.

| Wat | Grens (startwaarde, bijstellen na meting) | Waarom zo |
|---|---|---|
| Nieuwe verbindingen per IP | 120 per minuut | Schoolwifi en 4G (carrier-grade NAT): veel spelers delen één IP |
| Sockets tegelijk per IP | 300 | Zelfde reden; 1 IP = 1 klas |
| Kamers aanmaken per IP | 5 per uur | Kamers kosten geheugen |
| Verkeerde kamercode per IP | 20 per 10 min, daarna 10 min blokkeren | Tegen raden van codes |
| Verkeerde code per socket | 5 → verbinding dicht | |
| Berichten per socket | 20 per seconde (`answer`, `draft`, `join`); erboven → verbinding dicht | `draft` komt bij elke toetsaanslag |
| `maxHttpBufferSize` (socket.io) | 16 KB (nu standaard 1 MB) | Antwoorden zijn al ≤ 2 KB |
| `MAX_ROOMS`, `MAX_SOCKETS` per proces | Uit de meting (§3) | Netjes "Het is nu te druk, probeer het over een paar minuten" in plaats van omvallen |
| Wachtende tv's per IP | 3 | Nu 20 voor iedereen samen |
| `MAX_PLAYERS` per kamer | 200 (blijft) | Getest |

**Raden van kamercodes:** nu 4 letters uit 24 = 331.776 codes. Bij 1.000 actieve kamers raakt één gok op de 330 een kamer. Wie dan meedoet, zet een scheldnaam op de tv van een ander. Daarom:

- **6 tekens** (24⁶ ≈ 191 miljoen). Met 1.000 kamers en 20 gokken per 10 min per IP kost één treffer gemiddeld ±10.000 uur per IP. Spelers typen de code bijna nooit zelf (QR, link).
- De host kan de kamer **op slot** zetten na de start (nieuwe namen geweigerd, terugkomen met dezelfde ID mag nog). `kick` bestaat al.
- Namen: al zonder stuurtekens (`\p{C}`). Een woordfilter kun je later toevoegen. Toon op de tv bij aanmelden alleen de naam, niets anders van de speler.

**Voor de proxy:** Cloudflare (gratis laag, websockets werken) tegen DDoS en om de statische bestanden en mp3's te cachen. Gebruik je nginx (`deploy/nginx.conf`), dan vangen `limit_req` en `limit_conn` het meeste al af vóór Node. Caddy heeft voor rate limiting een plugin nodig.

**Ook doen bij een publieke release:**

- Privacyverklaring (AVG): spelersnamen en IP's in logs, bewaartermijn 24 uur (§2).
- Een contactadres voor misbruik.

## 6. Stap voor stap, zonder de huidige opzet te breken

Elke fase is een eigen commit of PR; `npm test` blijft groen en jouw huidige feestjes-opzet werkt na elke fase gewoon door.

**Fase 1: kamers in de code, gedrag gelijk (±1 dag)**

- `server/game.ts` → `createGame()`; tests aanpassen.
- `server/rooms.ts` met één **standaardkamer**: die laadt `data/game.json` en gebruikt `data/host-key.txt`. Een handshake zonder `room` = de standaardkamer. Bestaande links (`#/host?key=…`, `#/tv?key=…`), `muziekquiz links` en de README blijven kloppen.
- `server/index.ts`: alles per kamer (§1), maar `POST /api/rooms` bestaat nog niet.
- `server/spotify.ts`: token per kamer; de standaardkamer gebruikt het bestaande `data/spotify-token.json`. Plus de OAuth-`state` (lost ook de verifier-race op).

**Fase 2: meerdere kamers achter een vlag (±1–2 dagen)**

- `MULTI_ROOM=1` in `.env`: `POST /api/rooms`, 6-tekencodes, `data/rooms/<CODE>.json`, uit het geheugen halen en opruimen, de grenzen uit §5, en `MAX_ROOMS`.
- Client: *Nieuwe kamer*, sleutels per kamer, `room` in de handshake en in de query.
- Belastingtest met meerdere kamers op de VPS (§3), en de uitkomst in de README.
- Zonder de vlag: precies fase 1.

**Fase 3: publieke modus (±2–4 dagen)**

- `PUBLIC_MODE=1`: geen Spotify (geen login- en token-routes), geen `edit`-kanaal, geen prep/ffmpeg/Claude-taken, geen `data/settings.json`. De catalogus is alleen te lezen (`quizzes/publiek/`).
- Audio: Deezer op de tv + de modus "host speelt zelf af" (§4). Catalogus opnieuw opbouwen met `deezerId` en medleys die vooraf gemixt zijn.
- Kamer op slot, privacyverklaring, en de melding "het is druk".

**Fase 4: opschalen (±1 dag)**

- Systemd-template met meerdere processen, Caddy `lb_policy query room` (of nginx `hash $arg_room consistent`), Cloudflare ervoor.
- Monitoring: aantal kamers en sockets per proces en de vertraging van de event loop op `/api/health` (met sleutel), plus een melding bij hoog geheugen.

## 7. Wat er móét zijn vóór een lancering voor 100k gebruikers

| # | Onderdeel | Fase | Zonder dit |
|---|---|---|---|
| 1 | Geen Spotify en geen Claude Code in publieke modus | 3 | Spotify blokkeert je app (ook voor jouw eigen feestjes), en je abonnement betaalt voor onbekenden |
| 2 | Audio die mag en schaalt (Deezer op de tv / host speelt zelf af) | 3 | Geen geluid voor 99,99% van de gebruikers |
| 3 | Kamers met eigen staat en sleutel | 1–2 | Alle hosts zitten in dezelfde quiz |
| 4 | 6-tekencodes + grenzen per IP en socket + `maxHttpBufferSize` | 2 | Codes raden, scheldnamen op tv's, één script legt de server plat |
| 5 | `MAX_ROOMS` met nette melding | 2 | Server loopt vol en valt om voor iedereen |
| 6 | Belastingtest met meerdere kamers op de echte machine | 2 | Je weet niet waar de grens ligt |
| 7 | Grotere VPS of meerdere processen + Cloudflare | 4 | ±2.000–3.000 spelers is het plafond (schatting) |
| 8 | Privacyverklaring, opruimen na 24 uur, contact voor misbruik | 3 | AVG-risico |

Kan wachten: accounts, eigen quizzes per host, SQLite, Redis-adapter, meerdere machines, Claude via de API met eigen budget per host.

## Risico's

- **Juridisch (groot):** ook met Deezer-fragmenten is commercieel gebruik niet zeker toegestaan. Vraag het na vóórdat er geld of reclame bij komt. Spotify blijft ook voor je privé-installatie formeel tegen de policy (staat al in de README).
- **`createGame()`-refactor:** groot maar mechanisch. Het echte risico is gedeelde staat op moduleniveau die je over het hoofd ziet (bijvoorbeeld `defaults` in `game.ts`, `verifier` in `spotify.ts`, `recent` in `jobs.ts`). Zoek alle `^let |^const .*= new Map` op moduleniveau na.
- **Schatting ≠ meting:** de getallen in §3 komen van één kamer op de laptop. Er kan iets zijn dat niet lineair groeit (GC-pauzes bij veel kamers, kopieën van `state.quiz`). Daarom is de test in fase 2 verplicht.
- **Deezer-limiet:** gaan de verzoeken toch via de server (bijvoorbeeld als CORS/JSONP niet werkt), dan loopt de server bij ±50 verzoeken per 5 s vast. Dan is een cache nodig (`deezerId` → URL, kort geldig) of de fragmenten vooraf in `/media`.
- **NAT bij scholen en 4G:** te strenge grenzen per IP blokkeren een hele klas. Begin ruim en kijk in de logs.

## Bronnen

- Spotify Developer Policy: <https://developer.spotify.com/policy/>
- Spotify toegangslagen (Personal/Business): <https://developer.spotify.com/documentation/web-api/concepts/access-tiers>
- Web Playback SDK (Premium, commercieel): <https://developer.spotify.com/documentation/web-playback-sdk>
- Eisen voor extended quota volgens anderen (niet van Spotify): <https://community.spotify.com/t5/Spotify-for-Developers/Clarification-on-Extended-Quota-Mode-Eligibility/td-p/7503072>
- Deezer FAQ voor ontwikkelaars (commercieel → partnerformulier): <https://support.deezer.com/hc/en-gb/articles/360011538897-Deezer-FAQs-For-Developers>
- Deezer-limiet 50 per 5 s (externe bron): <https://guiepi.github.io/deezer-ts/documents/Usage.html>
- YouTube Required Minimum Functionality (speler ≥ 200×200): <https://developers.google.com/youtube/terms/required-minimum-functionality>
- YouTube Developer Policies (niet verbergen, geen losse audio): <https://developers.google.com/youtube/terms/developer-policies>
