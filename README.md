# 🎵 JukeQuiz

JukeQuiz: een muziekquiz op basis van je eigen Spotify-playlist, voor een avond samen in één ruimte.
De server draait op de laptop van de host of op een VPS (zie [Op een VPS zetten](#op-een-vps-zetten)). Een laptop of computer met Chrome is het tv-scherm; spelers (of teams) antwoorden op hun telefoon. Quizzes maak en bewerk je in de browser (de editor) of met `npm run prep`.

Nieuw? Op de startpagina staat **Uitleg** (`/#/uitleg`): met voorbeelden hoe meedoen, hosten, de vraagsoorten en een quiz maken werken. Spelers vinden hem ook via *Eerste keer? Zo werkt het* op het meedoen-scherm.

Alle commando's op een rij: zie [Alle commando's](#alle-commandos) onderaan.

## Eenmalig instellen

1. **Node 22** en de dependencies installeren:
   ```bash
   npm install
   ```
2. **Spotify-app aanmaken** op <https://developer.spotify.com/dashboard> (je hebt Spotify Premium nodig):
   - Redirect URI: `http://127.0.0.1:3000/auth/callback`
   - Vink *Web API* en *Web Playback SDK* aan
   - Kopieer `.env.example` naar `.env` en vul je Client ID in bij `SPOTIFY_CLIENT_ID`
3. **ffmpeg** (voor kant-en-klare medley-mixen; zonder ffmpeg mixt de tv de medley live):
   ```bash
   sudo apt install ffmpeg
   ```
4. **Claude Code inloggen** (voor rebussen, vertalingen, parodieën, de zinnen bij *Finish the lyrics*, de jaartal-check en de Claude-knoppen in de editor). Start `claude` in een terminal en typ `/login`. Dit gebruikt je eigen Pro-abonnement.

> ⚠ Spotify verbiedt in zijn Developer Policy quizzen en games via de API. Dit project is alleen voor privégebruik. Spotify kan een app blokkeren.
> In development mode mag je maximaal 5 gebruikers toevoegen; hier gebruikt alleen de host de app.

## Een quiz voorbereiden

Dit kan in de editor (*Nieuwe quiz* op de startpagina, zie [Quiz-editor](#quiz-editor)) of op de commandoregel:

1. Start de server en log één keer in bij Spotify:
   ```bash
   npm start
   ```
   Open daarna <http://127.0.0.1:3000/auth/login>.
2. Maak de quiz van een playlist **uit je eigen account**. Een playlist van iemand anders kopieer je eerst naar je eigen account, want Spotify geeft alleen de inhoud van je eigen playlists vrij.
   ```bash
   npm run prep -- "https://open.spotify.com/playlist/…" --name "Kerstquiz"
   ```
   Opties:
   - `--rounds title_artist,year_exact,…`: welke rondes, in die volgorde
   - `--per-round 5`: aantal vragen per ronde
   - `--no-claude`: zonder Claude (rondes met vertalingen en parodieën vallen dan af)

   Vraagtypes: `title_artist`, `year_exact`, `year_decade`, `year_order`, `timeline`, `lyrics_finish`, `rebus`, `translated`, `medley`, `intro`, `outro` (de laatste 20 seconden), `parody`.
   Zelf in te vullen (geen AI nodig): `artist_photo` (artiest herkennen aan een foto; je kunt een bandlid zwart afdekken), `video_still` (screenshot uit een videoclip), `connection` (de rode draad tussen 3–6 nummers), `trivia` (eigen kennisvraag, open of meerkeuze) en `soundtrack` (film, serie of game). Vink ze aan bij **Nieuwe quiz van playlist** (foto- en clipvragen krijgen dan nummers uit de playlist, de rest lege vragen) of kies het type in de editor bij **Ronde toevoegen**; foto's upload of plak je in de vraag.
   Standaard: 9 rondes, ongeveer een uur (met een intro-ronde; de parodie-ronde kies je er zelf bij met `--rounds` of in het formulier).

   **Intro-ronde:** spelers horen een nummer vanaf 0:00 tot de zang begint (max 30 sec) en raden titel en artiest. Het eindpunt komt uit de gesynchroniseerde lyrics; nummers met een echte intro (zang pas na 5 sec) krijgen voorrang. Wordt er meteen gezongen, dan speelt het tot de tweede regel (max 10 sec) en krijg je een waarschuwing: stel het eindpunt dan in de editor bij (met ▶ luisteren, of *Eindpunt uit lyrics*).
3. Controleer `quizzes/<naam>.json`. Lees de waarschuwingen in de terminal (aangepaste jaartallen, YouTube-parodieën). Je kunt alles in het bestand aanpassen of weghalen.
   Een bestaand bestand wordt nooit overschreven.

### Medley-mixen

Medleys zijn echte mixen: 9 seconden per nummer met 2 seconden overlap, gemaakt van de fragmenten van 30 sec van Deezer. Met ffmpeg wordt dat bij het voorbereiden één mp3 in `media/`. Zonder ffmpeg rekent de tv de mix vlak voor het afspelen zelf uit (volume per nummer gelijkgetrokken, begrensd tegen kraken) en speelt hem dan als één bestand; een ffmpeg-mix klinkt nog net wat beter (luidheid per nummer echt genormaliseerd). Staat ffmpeg er later wel, dan maakt de editor bij opslaan van de quiz alsnog mix-bestanden van de live mixen. Staat een nummer niet bij Deezer, dan speelt die medley de nummers na elkaar via Spotify. Het host-paneel laat zien welke van de drie het is.

Voor een bestaande quiz (bijvoorbeeld nadat je ffmpeg hebt geïnstalleerd):
```bash
npm run remix -- <naam>
```

## Spelen

```bash
npm start
```

De terminal toont de links. Het adres zelf (`http://<laptop-ip>:3000`, of je domein op een VPS) opent een **startpagina** met de keuzes *Spelen*, *Hosten*, *Nieuwe quiz*, *Bewerken* en *Tv-scherm*.

| Scherm | Waar | Link |
|---|---|---|
| Tv | Laptop, op de tv (moet `127.0.0.1` zijn voor Spotify) | `http://127.0.0.1:3000/#/tv` |
| Host-paneel | Laptop of telefoon | Geheime link uit de terminal (`…/#/host?key=…`), of *Hosten* op de startpagina |
| Spelers | Telefoon, zelfde wifi | `http://<laptop-ip>:3000`, kies *Spelen* en typ de kamercode |

**Host-sleutel:** *Hosten*, *Nieuwe quiz*, *Bewerken* en het tv-scherm hebben de geheime sleutel nodig (anders kan elke speler quizzes aanpassen). Op de startpagina vul je hem op elk apparaat één keer in (de sleutel zelf of de hele host-link plakken); daarna onthoudt dat apparaat hem. Opnieuw opvragen: `jukequiz links` (of `jukequiz links --vps`).

Kunnen telefoons de pagina niet openen? Dan blokkeert de firewall poort 3000. Op Ubuntu zet je hem zo open voor je thuisnetwerk:
```bash
sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
```

1. Klik op het tv-scherm op **Start tv-scherm**. Lukt Spotify niet, kies dan *Zonder Spotify verder*.
2. Kies in het host-paneel een quiz, kies *Individueel* of *Teams* (één telefoon per team) en klik **Laden**.
3. Spelers doen mee met de kamercode. Klik daarna **Start quiz**.
4. Bij een ronde klik je **Eerste vraag**, daarna per vraag **Sluit vraag**, **Onthul antwoord** en **Volgende**. Na de laatste vraag van een ronde zie je de tussenstand (**Volgende ronde**); aan het eind **Klaar: terug naar de lobby**. Er is geen timer; jij bepaalt het tempo. Met **Opnieuw beginnen** (rechts in de bediening, tijdens het spel) stop je het spel: terug naar de lobby, scores en kaarten gewist, spelers blijven verbonden met dezelfde kamercode; daarna kies je dezelfde of een andere quiz. Met **Terug** ga je een stap terug (een gesloten vraag gaat dan weer open en de punten daarvan vervallen tot je opnieuw sluit).
   Spelers die het niet weten tikken **Pas** (telt als geen antwoord, 0 punten; ze kunnen tot het sluiten alsnog antwoorden).
   Vergeet een speler op **Insturen** te drukken, dan telt wat hij heeft ingevuld automatisch mee als de vraag sluit (in het host-paneel staat er *(automatisch)* achter). Heeft hij al iets ingestuurd, dan telt een latere wijziging pas na **Wijzig antwoord**; de telefoon waarschuwt als dat nog niet is gebeurd.
5. Na het sluiten zie je per speler het antwoord met ✓/✗. Twijfelgevallen (label *twijfel*) tellen als fout tot jij ze goedkeurt. Met **+1/−1** geef je extra punten, met het gele kaartje een waarschuwing (zie *Gele kaarten*). De punten van een vraag verschijnen op de tv en de telefoons zodra je onthult; aanpassingen daarna zijn meteen zichtbaar.

**QR-code:** in de tv-lobby staat een QR-code. Spelers scannen hem met hun camera en komen direct op het meedoen-scherm met de kamercode al ingevuld; ze typen alleen hun naam. Uitzetten kan met het vinkje *QR-code om mee te doen op de tv* in het host-paneel. (Thuis werkt dit voor telefoons op hetzelfde wifi; op een VPS overal.)

**Stijl:** in het host-paneel kies je onder *Stijl* het uiterlijk: *Top 2000* (rood, standaard), *Kerst*, *Oranje*, *Nacht*, *Strak* (licht en minimalistisch) of *Disco*. De keuze geldt meteen voor alle schermen (tv, telefoons, startpagina, editor) en blijft bewaard. **Eigen stijl ontwerpen:** met de knop daaronder ontwerp je je eigen stijl: achtergrond van de tv (banen, verloop of effen, met twee kleuren), tekstkleur daarop (automatisch, licht of donker), kleuren van knoppen, bovenbalk, donkere tint en werkschermen, lettertype en afronding. Je ziet het meteen in het host-paneel en in een klein voorbeeld van tv en telefoon; pas na *Opslaan en gebruiken* gaan de tv en telefoons mee. Daarna staat *Eigen stijl* tussen de stijlen en kun je hem met *Eigen stijl aanpassen* verder bijwerken. (Een vaste stijl toevoegen in de code: zet hem in `shared/styles.ts` en de kleuren in `web/style.css` onder `html[data-style='…']`.)

**Tijdlijnen bekijken:** in een tijdlijn-ronde zijn de namen in de spelerslijst van het host-paneel klikbaar. Je ziet dan de tijdlijn van die speler (oud → nieuw, met de startkaart), en waar hij het huidige nummer heeft neergelegd (goed of fout). Bovenin wissel je snel naar een andere speler.

**Gele kaarten:** in de spelerslijst van het host-paneel geef je met het gele kaartje een waarschuwing, met een korte reden (zelf typen of een snelkeuze zoals *Spieken*). De tweede gele kaart wordt automatisch rood: −3 punten (aan te passen in *Instellingen*) (elke 2 volgende gele kaarten weer een rode). De kaart verschijnt groot op de tv en op de telefoon van die speler, en als kaartje achter de naam op alle schermen. Onder de spelerslijst staat *Gegeven kaarten*: alle kaarten op volgorde, met tijd, speler, geel/rood en de reden. Vergist? Met het pijltje naast het kaartje trek je de laatste kaart in (de strafpunten vervallen dan ook). Bij een nieuw spel (*Klaar: terug naar de lobby* of een andere quiz laden) beginnen alle spelers zonder kaarten.

**Indeling van het host-paneel:** het host-paneel bestaat uit blokken (Bediening, Afspeelbalk, Opties, Quiz kiezen, Stijl, Tv-scherm, Antwoord, Spelers, Gegeven kaarten, Overzicht). Met *Indeling* in de bovenbalk zet je blokken aan of uit, kies je de kolom (links breed, rechts smal) en de volgorde. Je ziet het meteen; elk apparaat onthoudt zijn eigen indeling (*Standaardindeling* zet alles terug). Bediening staat altijd aan. Op een smal scherm staan de blokken onder elkaar (eerst links, dan rechts) en opent het overzicht via de knop in de bovenbalk.

**Afspeelbalk:** onder de knoppen zie je wat de tv speelt (of zou spelen): titel, positie en het standaardfragment (rood gemarkeerd). Klik op de balk om vanaf dat punt te spelen; de muziek speelt dan door tot je pauzeert (▶/⏸ links, of spatie en pijltjes als de balk geselecteerd is). Zo laat je een nummer na het fragment doorlopen, stop je eerder of kies je zelf een ander stuk.

**Timer:** vink *Timer* aan in het host-paneel en kies het aantal seconden per vraag. De timer start zodra een vraag opengaat en telt af op de tv, de telefoons en in het host-paneel; met *+15 sec* geef je extra tijd. Met *daarna automatisch sluiten* sluit de vraag vanzelf als de tijd om is; zonder dat vinkje verschijnt "Tijd is om!" en sluit je zelf (tot dan kunnen spelers nog antwoorden).

**Instellingen:** met *Instellingen* in de bovenbalk (of *Alle instellingen en opslaan* onder Opties) pas je alles van de geladen quiz aan en sla je het op:
- *Quiz*: titel, en per ronde de titel, de volgorde en aan/uit (een uitgezette ronde wordt overgeslagen).
- *Tijdens het spel*: timer (seconden, automatisch sluiten), QR-code, antwoorden op de tv, stijl, en een vaste fragmentlengte voor gewone vragen (niet bij intro, finish the lyrics en medley).
- *Punten en kaarten*: per vraagtype normaal, geen punten of × 2 tot × 5, en hoeveel punten een rode kaart kost.

*Opslaan voor deze quiz* bewaart ze in het quizbestand (met een versie in de geschiedenis); bij het laden van die quiz staan ze meteen goed. *Opslaan als standaard* geldt voor alle quizzes zonder eigen instellingen (bewaard in `data/settings.json`). *Standaard gebruiken* haalt de eigen instellingen van een quiz weer weg. De vinkjes onder *Opties* en de stijlknoppen wijzigen alleen het spel van nu.

**Antwoorden tonen:** zet *Antwoorden van spelers op de tv tonen bij het onthullen* aan om bij het onthullen per speler het antwoord en de punten op de tv te laten zien (ook "Gepast"). De keuze blijft staan tot je hem uitzet.

**Overzicht:** rechts in het host-paneel (op een smal scherm via *Overzicht* in de bovenbalk) staat de hele quiz: per ronde een bolletje per vraag (gespeeld, nu, overgeslagen, straks), de huidige ronde opengeklapt. Per vraag zie je het antwoord, type, bron, waarschuwingen en na afloop hoeveel spelers het goed hadden; klik een vraag aan voor details en om het fragment of de onthulling op de tv te spelen (tijdens het spel met waarschuwing: spelers horen het ook). Bij gespeelde rondes staan het gemiddelde, de makkelijkste en moeilijkste vraag en de beste speler. Bovenaan staat een tijdsschatting (fragmenten + ±45 sec per vraag + 1 min per ronde); met het oogje verberg je de antwoorden van komende vragen.

De spelstatus staat in `data/game.json`. Na een crash of herstart gaat het spel verder waar het was.

## Punten

| Vraag | Punten |
|---|---|
| Titel/artiest, intro, rebus, vertaald, parodie | 1 titel + 1 artiest |
| Jaartal | 3 exact, 2 bij ±1 jaar, 1 bij ±3 jaar |
| Decennium | 1 |
| Oud of nieuw (volgorde) | 2 als alles goed is |
| Tijdlijn | 1 per goede plek (en de kaart komt erbij) |
| Finish the lyrics | 2 |
| Medley | per nummer 1 titel + 1 artiest |

Met *Instellingen* zet je per vraagtype de punten op × 2 tot × 5 of op 0.

Nakijken is vergevingsgezind: tikfouten, hoofdletters, "The", leestekens en "(Remastered)" tellen niet mee. Een antwoord wordt meteen bij insturen nagekeken, dus de host kan al nakijken terwijl de vraag open staat (de punten tellen pas na sluiten mee op tv en telefoons). Stuurt een speler daarna een ander antwoord in, dan meldt het host-paneel *gewijzigd: opnieuw nakijken*.

## Op een VPS zetten

Op de VPS draait het spel én de quiz-editor: quizzes maken, bewerken en spelen kan allemaal in de browser. Spelers kunnen dan ook van buiten je wifi meedoen. De muziek klinkt alleen op het tv-scherm. De stappen gaan uit van de map `~/jukequiz` en `quiz.mijndomein.nl` als adres.

1. **DNS:** maak bij je domein een record `quiz` dat naar je VPS wijst: een `CNAME` naar `@` als je hoofddomein al naar de VPS wijst, anders een `A`-record met het IP van de VPS. Controleer met `dig +short quiz.mijndomein.nl`.
2. **Spotify:** voeg in je app op developer.spotify.com een tweede redirect URI toe: `https://quiz.mijndomein.nl/auth/callback`. Laat de 127.0.0.1-URI staan voor thuis.
3. **Node 22, git en ffmpeg op de VPS:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs git ffmpeg
   ```
4. **Code ophalen.** Is de repo privé, geef de VPS dan een sleutel met alleen leesrechten:
   ```bash
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519 && cat ~/.ssh/id_ed25519.pub
   ```
   Plak die regel in de repo bij **Settings → Deploy keys → Add deploy key** (zonder schrijfrechten). Daarna (bij de vraag over github.com: `yes`):
   ```bash
   git clone git@github.com:ThatTygo/jukequiz.git ~/jukequiz && cd ~/jukequiz && npm ci && npx vite build
   ```
   Na de laatste stap meld je je aan op de site en maak je jezelf admin (zie [Accounts en beheer](#accounts-en-beheer)).
5. **`.env`** (`nano ~/jukequiz/.env`):
   ```
   SPOTIFY_CLIENT_ID=<zelfde als thuis>
   PORT=3000
   PUBLIC_URL=https://quiz.mijndomein.nl
   ```
   Met `PUBLIC_URL` luistert de server alleen op de VPS zelf (achter de webserver), en vragen tv, login, editor en fragmenten om de geheime sleutel. Is poort 3000 al bezet (`sudo ss -ltnp | grep ':3000 '`), kies dan een andere en gebruik die ook in stap 8.
6. **Claude Code** (voor quizzes met Claude en de Claude-knoppen in de editor):
   ```bash
   curl -fsSL https://claude.ai/install.sh | bash
   ```
   Start daarna `claude`, typ `/login` en log in met je Pro-account (open de link die verschijnt; plak de code terug). Sluit af met `/exit`.
7. **Service installeren** (vult map, gebruiker en home-map zelf in):
   ```bash
   cd ~/jukequiz && sed -e "s#/opt/jukequiz#$PWD#" -e "s#JOUW-GEBRUIKER#$USER#" -e "s#JOUW-HOME#$HOME#" deploy/jukequiz.service | sudo tee /etc/systemd/system/jukequiz.service
   sudo systemctl daemon-reload && sudo systemctl enable --now jukequiz
   ```
   `enable` zorgt dat de quiz na een herstart van de VPS vanzelf weer start. Controleer met `systemctl is-enabled jukequiz` (moet `enabled` zijn).

   De service heeft geheugengrenzen (`MemoryHigh=500M`, `MemoryMax=650M`, `MemorySwapMax=300M`): de quiz, inclusief ffmpeg, quiz maken en Claude, kan de VPS dus nooit laten vastlopen. Wordt het krap, dan stopt alleen de zware taak (die draait met lagere prioriteit en gaat als eerste), niet het spel. Heb je de service al eerder geïnstalleerd, installeer hem dan opnieuw met dezelfde twee regels hierboven en daarna `sudo systemctl restart jukequiz`. Op een VPS met 1 GB is een swapbestand van 1 GB aan te raden:
   ```bash
   sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   ```
8. **Welke webserver draait er al?**
   ```bash
   sudo ss -ltnp | grep -E ':(80|443) '
   ```
   - **nginx:** kopieer `deploy/nginx.conf` naar `/etc/nginx/sites-available/jukequiz` en vul je domein in. Daarna:
     ```bash
     sudo ln -s /etc/nginx/sites-available/jukequiz /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
     sudo certbot --nginx -d quiz.mijndomein.nl
     ```
   - **Caddy:** zet het blok uit `deploy/Caddyfile` in `/etc/caddy/Caddyfile` en draai `sudo systemctl reload caddy`.
   - **Niets op 80/443:** installeer Caddy (`sudo apt install caddy`) en doe hetzelfde.
   - **`docker-proxy`** (de webserver draait in een container, bv. Caddy): die kan `127.0.0.1` van de VPS niet bereiken. Zet `HOST=172.17.0.1` in `.env` (het adres van `docker0`, zie `ip -4 addr show docker0`), herstart de service en zet in de Caddyfile van die container:
     ```
     quiz.mijndomein.nl {
         reverse_proxy 172.17.0.1:3000
     }
     ```
     Staat `ufw` aan (`sudo ufw status`), sta dan verkeer van containers naar de quiz toe: `sudo ufw allow from 172.16.0.0/12 to 172.17.0.1 port 3000 proto tcp`.
9. **Links ophalen:**
   ```bash
   cd ~/jukequiz && bin/jukequiz links
   ```
   (Of `sudo journalctl -u jukequiz -n 20 --no-pager`.) Je ziet de tv-link, de host-link en de Spotify-login, allemaal met `?key=…`. Open de login één keer en log in bij Spotify. Test met `curl -sI https://quiz.mijndomein.nl | head -1` (moet `200` geven).
10. **Spelen:** open de tv-link in Chrome op de laptop aan de tv (of `https://quiz.mijndomein.nl` → *Tv-scherm*). Spelers gaan naar `https://quiz.mijndomein.nl` en kiezen *Spelen*.

   **Extern tv-scherm** (geen lange link intypen): zet in het host-paneel *Tv-scherm* op **Extern**. Open op het scherm `https://quiz.mijndomein.nl/#/tv`; dat toont een koppelcode van 6 cijfers. Typ die in het host-paneel en klik **Koppel**. Het scherm onthoudt de koppeling. Met **Intern** werkt alleen de tv-link met sleutel (zoals hiervoor). Spotify speelt alleen in een browser die het ondersteunt (Chrome, Edge, Firefox op een computer); de browser van een smart-tv kan dat meestal niet.

### Quiz-editor

Open de editor via *Nieuwe quiz* of *Bewerken* op de startpagina, of via **Bewerken** in de bovenbalk van het host-paneel (`/#/edit?key=…`).

- **Nieuwe quiz:** *Nieuwe quiz* op de startpagina opent meteen het formulier. In de editor: *Nieuwe quiz van playlist* (alleen admins) (link plakken, naam, rondes en aantal vragen kiezen, met of zonder Claude; je ziet de voortgang onderin en daarna opent de quiz) of *Nieuwe lege quiz* (zelf rondes en vragen toevoegen). Is er geen quiz open, dan staan beide keuzes groot in het midden.
- **Bewerken:** klik een vraag open. Per vraagtype een formulier (titel, artiest, jaar, fragment, rebus, regels, …) of de JSON-tab. Met de pijltjes verschuif je vragen en rondes, *Naar andere ronde…* (in een opengeklapte vraag) verplaatst, de prullenbak verwijdert. *Vraag toevoegen* zoekt een nummer op Spotify, uit de playlist van de quiz of via een YouTube-link en vult jaar, startmoment en lyrics zelf in. Bij *Finish the lyrics* kies je de zin uit de lyrics.
- **Afspelen** (driehoekje) speelt een fragment af in de editor (Chrome/Edge/Firefox). Is er een spel bezig, dan vraagt de editor eerst of de tv mag stoppen.
- **Claude** (sterretjes-icoon, alleen voor admins): pas een vraag aan, laat vragen bij een ronde maken (*Vragen erbij*) of laat een ronde of de hele quiz herzien. Je ziet eerst wat er verandert; pas na *Toepassen* staat het in de editor.
- **Opslaan** (of Ctrl+S) maakt een versie; *Versies* toont de oude en zet er een terug. Ongedaan maken en opnieuw (pijltjes bovenaan, Ctrl+Z/Ctrl+Y) werkt vóór het opslaan.
- Speelt de quiz nu? Dan gaat opslaan direct door in het spel; antwoorden blijven bij hun vraag. Medley-mixen worden na het opslaan vanzelf opnieuw gemaakt.

Quizzes staan in de database (`data/jukequiz.db`), per account, met de laatste 30 versies per quiz.

### Accounts en beheer

JukeQuiz is een besloten beta: iedereen kan zich aanmelden via *Inloggen → Aanmelden* op de startpagina, en een admin keurt de aanmelding goed in **Beheer** (`/#/beheer`). Na goedkeuring krijgt het account een eigen kamer (eigen kamercode, eigen tv-koppeling en Spotify-login) en een editor met alleen de eigen quizzes. Ingelogd hoef je geen host-sleutel meer in te typen.

- **Admins** kunnen daarnaast aanmeldingen goedkeuren, accounts blokkeren, andere admins aanwijzen, een link voor een nieuw wachtwoord maken (24 uur geldig, zelf doorsturen: er is nog geen mail) en Claude en *Quiz van playlist* gebruiken (die draaien op de Claude-limiet van de server).
- **Eerste admin** (eenmalig): meld je aan op de site en draai dan op de VPS `bin/jukequiz account admin <jouw e-mail>`. Dat maakt je account actief en admin, koppelt de eigen kamer van de server (de bestaande host-link blijft werken) en neemt alle quizzes uit `quizzes/` over. De map `quizzes/` zelf blijft ongewijzigd staan.
- `bin/jukequiz account lijst` toont alle accounts; `bin/jukequiz account nieuwe-sleutel` maakt een nieuwe host-sleutel van 256 bit voor de eigen kamer (oude host- en tv-links stoppen; herstart daarna de service).

### Back-up van de database

De server maakt elke dag een kopie van de database in `~/jukequiz-backups` (ander pad: `BACKUP_DIR=` in `.env`) en bewaart de laatste 14 dagen. De bestanden zijn alleen leesbaar voor jouw gebruiker (er staan e-mailadressen en wachtwoord-hashes in). Haal de nieuwste naar je laptop met `jukequiz backup` (komt in `backups/`). Foto's bij vragen staan niet in de database maar in `data/img/`; `jukequiz backup` kopieert ook die (naar `backups/img/`, alleen nieuwe). Terugzetten: de map terugkopiëren naar `~/jukequiz/data/img/`.

Terugzetten: `sudo systemctl stop jukequiz && cp ~/jukequiz-backups/jukequiz-JJJJ-MM-DD.db ~/jukequiz/data/jukequiz.db && rm -f ~/jukequiz/data/jukequiz.db-wal ~/jukequiz/data/jukequiz.db-shm && sudo systemctl start jukequiz`.

### Beveiliging (ook tegen quantumcomputers)

- **Verbinding:** Caddy (vanaf 2.10, gebouwd met Go 1.24 of nieuwer) gebruikt standaard de hybride post-quantum sleuteluitwisseling `X25519MLKEM768`. Zet daarom **geen** `curves`- of `protocols`-regel in de Caddyfile; die zou dat uitzetten. ssh (laptop ↔ VPS, OpenSSH 9.0+) gebruikt standaard `sntrup761x25519`, ook post-quantum.
- **In de app** alleen symmetrische cryptografie: sessies, wachtwoord-links en kamersleutels zijn 256 bit willekeur, en in de database staat alleen hun SHA-256. Wachtwoorden gaan door scrypt (N=2¹⁵, r=8, p=3). Er zitten geen RSA, ECDSA of JWT in de app.
- **Niet in onze hand:** de certificaat-handtekening (Let's Encrypt, nog geen post-quantum certificaten in browsers) en de verbindingen van Spotify, YouTube en Deezer.

### Van git naar de database (eenmalig, bestaande installatie)

Tot nu toe stonden de quizzes als bestanden in `quizzes/` (een eigen git-repo). Nu staan ze in de database. `quizzes/` en `~/quizzes-backup` worden niet aangeraakt; ze blijven als archief staan.

1. **VPS, nieuwe code:**
   ```bash
   cd ~/jukequiz && git pull && npm ci && npx vite build && sudo systemctl restart jukequiz
   ```
2. **Aanmelden:** open de site → *Inloggen* → *Aanmelden*, met je eigen e-mailadres.
3. **VPS, jezelf admin maken** (neemt ook de quizzes over):
   ```bash
   cd ~/jukequiz && bin/jukequiz account admin <jouw e-mail>
   ```
4. **Inloggen** op de site en in de editor controleren dat je quizzes er zijn.
5. **Optioneel:** de GitHub-repo voor de quiz-back-up en zijn deploy key zijn niet meer nodig. Verwijder ze op GitHub als je wilt, en het blok `github-quizzes` in `~/.ssh/config` op de VPS.

### Van Muziekquiz naar JukeQuiz (eenmalig, bestaande installatie)

De service, de map en het commando heten nu `jukequiz` in plaats van `muziekquiz`. Spelstand, host-sleutel, Spotify-login en quizzes gaan gewoon mee. Browsers zetten hun opgeslagen sleutels, stijlen en speler-ID's de eerste keer vanzelf om.

1. **GitHub (optioneel):** hernoem de repo naar `jukequiz` via *Settings → General*. Oude links blijven doorverwijzen. Zet daarna op de laptop en de VPS het nieuwe adres:

   ```bash
   git remote set-url origin git@github.com:ThatTygo/jukequiz.git
   ```

2. **VPS, nieuwe code:** de quiz blijft gewoon draaien.

   ```bash
   cd ~/muziekquiz && git pull && npm ci && npx vite build
   ```

3. **VPS, oude service stoppen en de map hernoemen.** Vanaf hier is de quiz ±1 minuut offline:

   ```bash
   sudo systemctl disable --now muziekquiz && mv ~/muziekquiz ~/jukequiz
   ```

4. **VPS, nieuwe service installeren:**

   ```bash
   cd ~/jukequiz && sed -e "s#/opt/jukequiz#$PWD#" -e "s#JOUW-GEBRUIKER#$USER#" -e "s#JOUW-HOME#$HOME#" deploy/jukequiz.service | sudo tee /etc/systemd/system/jukequiz.service
   ```

   ```bash
   sudo rm /etc/systemd/system/muziekquiz.service && sudo systemctl daemon-reload && sudo systemctl enable --now jukequiz
   ```

   Controleer met `systemctl is-active jukequiz` (moet `active` zijn). De poort blijft hetzelfde, dus aan Caddy of nginx hoeft niets te veranderen.

5. **Laptop:** koppel het commando opnieuw, vanuit de projectmap:

   ```bash
   rm -f ~/.local/bin/muziekquiz && ln -s "$PWD/bin/jukequiz" ~/.local/bin/
   ```

   Hernoem je de projectmap op de laptop, doe dat dan vóór deze stap. Heet de map op de VPS nog `muziekquiz`, zet dan `VPS_DIR=muziekquiz` in je laptop-`.env`.

### Al eerder geïnstalleerd (vóór de editor)? Eenmalig bijwerken

In oudere versies zaten de quizzes in de code-repo. Een gewone `git pull` haalt ze dan weg, dus:

1. **Code bijwerken en de quizzes bewaren:**
   ```bash
   cd ~/jukequiz && cp -a quizzes ~/quizzes-backup && git pull && mkdir -p quizzes && cp -a ~/quizzes-backup/. quizzes/ && npm ci && npx vite build
   ```
2. **ffmpeg en Claude Code:** `sudo apt install -y ffmpeg`, daarna stap 6 hierboven.
3. **Service opnieuw installeren** (zodat de quiz `claude` kan vinden): stap 7 hierboven (ook `enable --now`, anders start de quiz niet na een herstart van de VPS).
4. Daarna [van git naar de database](#van-git-naar-de-database-eenmalig-bestaande-installatie).

### Vanaf je laptop een quiz sturen

Zet in je laptop-`.env` `VPS=<ssh-naam of gebruiker@server>` (en `VPS_DIR=` als de map niet `~/jukequiz` is) en koppel het commando één keer: `ln -s "$PWD/bin/jukequiz" ~/.local/bin/`. Daarna:
```bash
jukequiz upload "https://open.spotify.com/playlist/…" --name "Kerstquiz"   # hier maken en naar de VPS sturen
jukequiz send quizzes/kerstquiz.json                                       # een bestaand bestand sturen
```
Op de VPS komt de quiz in de database bij het account van de eigen kamer: een nieuwe versie (bestaat de quiz al, dan blijft de oude in de geschiedenis). `npm run remix` werkt op de bestanden in `quizzes/` op je laptop; stuur ze daarna met `jukequiz send`.

Nieuwe code? Push vanaf je laptop en draai op de VPS `git pull && npm ci && npx vite build && sudo systemctl restart jukequiz`. De spelstatus, Spotify-login, sleutel en database (`data/`) blijven op de VPS staan.

**Hoeveel spelers?** Getest met een stresstest van 30, 100 en 150 spelers tegelijk (aanmelden, typen, antwoorden, wifi die even wegvalt): ook bij 150 spelers ~7% CPU, ~140 MB geheugen en vertraging onder 0,1 sec. Het maximum per kamer is 200. Bij veel antwoorden tegelijk stuurt de server hooguit 4 keer per seconde een nieuwe stand, en telefoons krijgen alleen hun eigen stand.

### Meerdere kamers (`MULTI_ROOM=1`)

Met `MULTI_ROOM=1` in `.env` staat op de startpagina de knop *Nieuwe kamer*. Daarmee kan iedereen een eigen kamer maken, met een kamercode van 6 letters en een eigen host-sleutel.

**Wat gastkamers wel en niet kunnen:**

- Ze spelen alleen quizzes uit `quizzes-publiek/` (`CATALOG_DIR`), en kunnen die niet bewerken.
- Bewerken, quizzes maken en Claude kunnen alleen in jouw eigen kamer, met de sleutel uit `data/host-key.txt`.
- Een tv koppelen gaat met een code van 6 cijfers.
- Een lege kamer gaat na 10 minuten uit het geheugen. Een kamer die 24 uur niet gebruikt is, wordt verwijderd.
- Er zijn grenzen per IP: kamers maken, verbinden, foute kamercodes en berichten per seconde. Directe verbindingen van de machine zelf (zonder proxy) tellen niet mee.

**Belastingtest op deze VPS** (30-12-2026, 1 vCPU, 848 MB). De testserver en `deploy/belastingtest.mjs` draaiden samen op de VPS, naast de echte quiz:

| Kamers × spelers | Verbindingen | Vertraging naar alle telefoons (mediaan / p95) | CPU server | Geheugen server |
|---|---|---|---|---|
| 20 × 10 | 220 | 14 / 33 ms | 14% | 115 MB |
| 50 × 10 | 550 | 15 / 96 ms | 27% | 119 MB |
| 100 × 10 | 1.100 | 52 / 310 ms | 41% | 141 MB |
| 20 × 50 | 1.020 | 35 / 270 ms | 35% | 125 MB |

Er waren geen fouten en geen verbroken verbindingen. quiz.ttenwolde.nl bleef de hele tijd snel (mediaan ±65 ms, max 0,2 s).

**Wat de cijfers betekenen:**

- Het geheugen is hier niet de grens, de CPU wel. Rond de 1.000 verbindingen loopt de vertraging op naar ±0,3 s.
- Het testprogramma gebruikte zelf ook CPU. Echte spelers zitten op hun eigen telefoon, dus de echte grens ligt wat hoger.

**Advies voor deze VPS:** `MAX_ROOMS=60` en `MAX_SOCKETS=800`. Dat zijn ook de standaardwaarden. Daarboven krijgen nieuwe hosts en spelers de melding "het is druk", en loopt de server niet vol.

Bij een grotere VPS draai je de test opnieuw, met een server met `MULTI_ROOM=1` en een quiz in `quizzes-publiek/`:

```bash
node deploy/belastingtest.mjs http://127.0.0.1:PORT KAMERS SPELERS PID SECONDEN
```

Kies de waarden net onder het punt waar de p95 boven ±200 ms komt.

## Ontwikkelen

```bash
npm run dev     # bouwt de frontend en herstart de server bij wijzigingen
npm test        # tests voor nakijken, punten, prep, editor-opslag en live bijwerken
npm run check   # typecheck
```

- `server/`: Express + Socket.IO, spelstatus (`game.ts`), nakijken (`grading.ts`, `scoring.ts`), Spotify-login (`spotify.ts`)
- `prep/`: maakt quiz-bestanden (Spotify, MusicBrainz, LRCLIB, `claude -p`)
- `web/`: Svelte-schermen `Home` (startpagina), `Tv`, `Host`, `Play`, `Edit` (editor, onderdelen in `web/edit/`); `TopBar` en `Icon` (Tabler-iconen) worden gedeeld
- `server/db.ts`: SQLite-database (ingebouwd in Node) en dagelijkse back-up; `server/accounts.ts` + `accounts-api.ts`: accounts, sessies en beheer; `server/accounts-cli.ts`: `jukequiz account …`
- `server/quizzes.ts`: quizzes per account met versies (database); `server/edit.ts`: editor-acties; `server/claudeEdit.ts`: Claude in de editor; `server/jobs.ts`: taken op de achtergrond
- `shared/types.ts`: het quiz-formaat

## Alle commando's

### Op je laptop (in de projectmap)

| Commando | Wat het doet |
|---|---|
| `npm install` | Dependencies installeren (eenmalig, en na een `git pull` met nieuwe packages) |
| `npm start` | Frontend bouwen en de server starten. De terminal toont de links voor tv, host en spelers |
| `npm run prep -- <playlist-link> --name "Naam"` | Quiz maken van een eigen Spotify-playlist. Schrijft `quizzes/<naam>.json` (en mixen in `media/`) |
| &nbsp;&nbsp;`--rounds title_artist,year_exact,…` | Welke rondes, in die volgorde |
| &nbsp;&nbsp;`--per-round 5` | Aantal vragen per ronde |
| &nbsp;&nbsp;`--no-claude` | Zonder Claude: vertaal- en parodie-rondes vallen af |
| `npm run remix -- <naam>` | Medley-mixen van een bestaande quiz opnieuw maken (bv. na het installeren van ffmpeg); zonder naam: lijst van quizzes |
| `npm run remix -- <naam> --parody` | Parodie-ronde van een bestaande quiz opnieuw laten maken door Claude |
| `jukequiz upload <playlist-link> --name "Naam"` | Quiz hier maken (zelfde opties als `prep`) en naar de VPS sturen, mixen erbij; daar een nieuwe versie |
| `jukequiz send quizzes/<naam>.json` | Een quiz-bestand (en zijn mixen) naar de VPS sturen; daar een nieuwe versie |
| `jukequiz links` | De tv-, host-, speler- en loginlinks van de quiz op deze computer opnieuw tonen |
| `jukequiz links --vps` | Dezelfde links van de quiz op de VPS (via ssh) |
| `jukequiz backup` | De nieuwste database-back-up van de VPS naar `backups/` halen (en nieuwe foto's naar `backups/img/`) |
| `npm run dev` | Ontwikkelen: bouwt de frontend en herstart de server bij elke wijziging |
| `npm test` | Tests voor nakijken, punten, prep, editor-opslag en live bijwerken |
| `npm run check` | Typecheck van de code |

`jukequiz upload/send/links --vps` gebruiken `VPS=` (en eventueel `VPS_DIR=`) uit je `.env`. Koppel het commando één keer met `ln -s "$PWD/bin/jukequiz" ~/.local/bin/`.

### Op de VPS

| Commando | Wat het doet |
|---|---|
| `cd ~/jukequiz && git pull && npm ci && npx vite build && sudo systemctl restart jukequiz` | Nieuwe code binnenhalen, bouwen en de quiz herstarten (eerst eenmalig bijwerken als je van vóór de editor komt) |
| `sudo systemctl status jukequiz` | Draait de quiz? |
| `sudo systemctl restart jukequiz` | Quiz herstarten (bv. na het aanpassen van `.env`) |
| `bin/jukequiz links` | De tv-, host-, speler- en loginlinks tonen (in `~/jukequiz`) |
| `bin/jukequiz account admin <e-mail>` | Account (eerst aanmelden op de site) actief en admin maken; de eerste krijgt de eigen kamer en de quizzes uit `quizzes/` |
| `bin/jukequiz account lijst` | Alle accounts met hun status |
| `bin/jukequiz account import <bestand.json> [e-mail]` | Een quiz-bestand in de database zetten (standaard bij de eigenaar van de eigen kamer) |
| `bin/jukequiz account nieuwe-sleutel` | Nieuwe host-sleutel (256 bit) voor de eigen kamer; daarna de service herstarten |
| `sudo journalctl -u jukequiz -n 20 --no-pager` | Laatste logregels |
| `sudo journalctl -u jukequiz -f` | Logs live volgen (stoppen met Ctrl+C) |

Nieuwe quizzes hebben geen herstart nodig: ververs het host-paneel of de editor.

### In de browser

| Adres | Wat het is |
|---|---|
| `/` | Startpagina: Spelen, Inloggen, Hosten, Nieuwe quiz, Bewerken, Tv-scherm of Beheer |
| `/#/account` | Inloggen, aanmelden (beta), wachtwoord wijzigen |
| `/#/beheer` | Admins: aanmeldingen goedkeuren en accounts beheren |
| `/#/play` | Spelers: kamercode en naam invullen |
| `/#/tv?key=…` | Tv-scherm (intern), link uit de terminal of log |
| `/#/tv` | Tv-scherm (extern): toont een koppelcode als *Tv-scherm* op Extern staat |
| `/#/host?key=…` | Host-paneel |
| `/#/edit?key=…` | Quiz-editor (ook via *Bewerken* in de bovenbalk) |
| `/#/edit?key=…&new=1` | Editor met meteen het formulier voor een nieuwe quiz |
| `/auth/login?key=…` | Eenmalig inloggen bij Spotify |
