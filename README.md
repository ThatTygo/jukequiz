# 🎵 Muziekquiz

Muziekquiz op basis van je eigen Spotify-playlist, voor een avond samen in één ruimte.
De laptop van de host draait de server en is aangesloten op de tv. Spelers (of teams) antwoorden op hun telefoon.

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
4. **Claude Code inloggen** (voor rebussen, vertalingen, parodieën en de jaartal-check). Start `claude` in een terminal en typ `/login`. Dit gebruikt je eigen Pro-abonnement.

> ⚠ Spotify verbiedt in zijn Developer Policy quizzen en games via de API. Dit project is alleen voor privégebruik. Spotify kan een app blokkeren.
> In development mode mag je maximaal 5 gebruikers toevoegen; hier gebruikt alleen de host de app.

## Een quiz voorbereiden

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

   Vraagtypes: `title_artist`, `year_exact`, `year_decade`, `year_order`, `timeline`, `lyrics_finish`, `rebus`, `translated`, `medley`, `parody`.
   Standaard: 9 rondes, ongeveer een uur.
3. Controleer `quizzes/<naam>.json`. Lees de waarschuwingen in de terminal (aangepaste jaartallen, YouTube-parodieën). Je kunt alles in het bestand aanpassen of weghalen.
   Een bestaand bestand wordt nooit overschreven.

### Medley-mixen

Medleys zijn echte mixen: 9 seconden per nummer met 2 seconden overlap, gemaakt van de fragmenten van 30 sec van Deezer. Met ffmpeg wordt dat bij het voorbereiden één mp3 in `media/`. Zonder ffmpeg mixt de tv de nummers live. Staat een nummer niet bij Deezer, dan speelt die medley de nummers na elkaar via Spotify. Het host-paneel laat zien welke van de drie het is.

Voor een bestaande quiz (bijvoorbeeld nadat je ffmpeg hebt geïnstalleerd):
```bash
npm run remix -- quizzes/<naam>.json
```

## Spelen

```bash
npm start
```

De terminal toont de links:

| Scherm | Waar | Link |
|---|---|---|
| Tv | Laptop, op de tv (moet `127.0.0.1` zijn voor Spotify) | `http://127.0.0.1:3000/#/tv` |
| Host-paneel | Laptop of telefoon | Geheime link uit de terminal (`…/#/host?key=…`) |
| Spelers | Telefoon, zelfde wifi | `http://<laptop-ip>:3000`, daarna de kamercode intypen |

Kunnen telefoons de pagina niet openen? Dan blokkeert de firewall poort 3000. Op Ubuntu zet je hem zo open voor je thuisnetwerk:
```bash
sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
```

1. Klik op het tv-scherm op **Start tv-scherm**. Lukt Spotify niet, kies dan *Zonder Spotify verder*.
2. Kies in het host-paneel een quiz, kies *Individueel* of *Teams* (één telefoon per team) en klik **Laden**.
3. Spelers doen mee met de kamercode. Klik daarna **Start quiz**.
4. Per vraag klik je: **volgende vraag**, dan **Sluit vraag**, dan **Onthul**, dan **Volgende**. Er is geen timer; jij bepaalt het tempo. Met **◀ Terug** ga je een stap terug (een gesloten vraag gaat dan weer open en de punten daarvan vervallen tot je opnieuw sluit).
5. Na het sluiten zie je per speler het antwoord met ✓/✗. Twijfelgevallen (❓) tellen als fout tot jij ze goedkeurt. Met **+1/−1** geef je extra punten. Elke wijziging is meteen zichtbaar op de tv en de telefoons.

De spelstatus staat in `data/game.json`. Na een crash of herstart gaat het spel verder waar het was.

## Punten

| Vraag | Punten |
|---|---|
| Titel/artiest, rebus, vertaald, parodie | 1 titel + 1 artiest |
| Jaartal | 3 exact, 2 bij ±1 jaar, 1 bij ±3 jaar |
| Decennium | 1 |
| Oud of nieuw (volgorde) | 2 als alles goed is |
| Tijdlijn | 1 per goede plek (en de kaart komt erbij) |
| Finish the lyrics | 2 |
| Medley | per nummer 1 titel + 1 artiest |

Nakijken is vergevingsgezind: tikfouten, hoofdletters, "The", leestekens en "(Remastered)" tellen niet mee.

## Op een VPS zetten

Quizzes voorbereiden doe je thuis (daar is Claude Code ingelogd). De VPS draait alleen het spel. Spelers kunnen dan ook van buiten je wifi meedoen. De muziek klinkt alleen op het tv-scherm.

1. **DNS:** maak een A-record `quiz.mijndomein.nl` dat naar het IP van je VPS wijst.
2. **Spotify:** voeg in je app op developer.spotify.com een tweede redirect URI toe: `https://quiz.mijndomein.nl/auth/callback`. Laat de 127.0.0.1-URI staan voor thuis.
3. **Node 22 en een map op de VPS:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs rsync
   sudo mkdir -p /opt/muziekquiz && sudo chown $USER /opt/muziekquiz
   ```
4. **Uploaden, vanaf je laptop:**
   ```bash
   deploy/upload.sh gebruiker@mijn-vps
   ```
5. **`.env` op de VPS** (`/opt/muziekquiz/.env`):
   ```
   SPOTIFY_CLIENT_ID=<zelfde als thuis>
   PORT=3000
   PUBLIC_URL=https://quiz.mijndomein.nl
   ```
   Met `PUBLIC_URL` luistert de server alleen op de VPS zelf (achter de proxy), en vragen tv, login en fragmenten om de geheime sleutel.
6. **Service installeren:**
   ```bash
   sudo cp /opt/muziekquiz/deploy/muziekquiz.service /etc/systemd/system/
   sudo nano /etc/systemd/system/muziekquiz.service    # JOUW-GEBRUIKER invullen
   sudo systemctl daemon-reload && sudo systemctl enable --now muziekquiz
   ```
7. **Welke webserver draait er al?**
   ```bash
   sudo ss -ltnp | grep -E ':(80|443) '
   ```
   - **nginx:** kopieer `deploy/nginx.conf` naar `/etc/nginx/sites-available/muziekquiz` en vul je domein in. Daarna:
     ```bash
     sudo ln -s /etc/nginx/sites-available/muziekquiz /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
     sudo certbot --nginx -d quiz.mijndomein.nl
     ```
   - **Caddy:** zet het blok uit `deploy/Caddyfile` in `/etc/caddy/Caddyfile` en draai `sudo systemctl reload caddy`.
   - **Niets op 80/443:** installeer Caddy (`sudo apt install caddy`) en doe hetzelfde.
   - **`docker-proxy`:** de proxy draait in een container en kan `127.0.0.1` van de VPS niet bereiken. Zet `HOST=172.17.0.1` in `.env` (het adres van `docker0`, zie `ip -4 addr show docker0`) en gebruik in de proxy `reverse_proxy 172.17.0.1:3000`.
8. **Links ophalen:**
   ```bash
   journalctl -u muziekquiz -n 20
   ```
   Daar staan de tv-link, de host-link en de Spotify-login (allemaal met `?key=…`). Open de login één keer en log in bij Spotify.
9. **Spelen:** open de tv-link in Chrome op de laptop aan de tv. Spelers gaan naar `https://quiz.mijndomein.nl`.

   **Extern tv-scherm** (geen lange link intypen): zet in het host-paneel *Tv-scherm* op **Extern**. Open op het scherm `https://quiz.mijndomein.nl/#/tv`; dat toont een koppelcode van 4 cijfers. Typ die in het host-paneel en klik **Koppel**. Het scherm onthoudt de koppeling. Met **Intern** werkt alleen de tv-link met sleutel (zoals hiervoor). Spotify speelt alleen in een browser die het ondersteunt (Chrome, Edge, Firefox op een computer); de browser van een smart-tv kan dat meestal niet.

**Snel een quiz online zetten** (met de code via git op de VPS): zet in je laptop-`.env` `VPS=<ssh-naam of gebruiker@server>` (en `VPS_DIR=` als de map niet `~/muziekquiz` is) en koppel het commando één keer: `ln -s "$PWD/bin/muziekquiz" ~/.local/bin/`. Daarna:
```bash
muziekquiz upload "https://open.spotify.com/playlist/…" --name "Kerstquiz"   # maken, committen, pushen, git pull op de VPS, mixen erbij
muziekquiz sync                                                             # na het aanpassen van een quiz-bestand
```

Nieuwe quizzes of code? Draai thuis `npm run prep …` of `npm run remix …` en daarna opnieuw `deploy/upload.sh gebruiker@mijn-vps`. De spelstatus, Spotify-login en sleutel (`data/`) blijven op de VPS staan.

## Ontwikkelen

```bash
npm run dev     # bouwt de frontend en herstart de server bij wijzigingen
npm test        # tests voor nakijken, punten en prep
npm run check   # typecheck
```

- `server/`: Express + Socket.IO, spelstatus (`game.ts`), nakijken (`grading.ts`, `scoring.ts`), Spotify-login (`spotify.ts`)
- `prep/`: maakt quiz-bestanden (Spotify, MusicBrainz, LRCLIB, `claude -p`)
- `web/`: Svelte-schermen `Tv`, `Host`, `Play`
- `shared/types.ts`: het quiz-formaat
