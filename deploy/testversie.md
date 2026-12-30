# Testversie met meerdere kamers op test.quiz.ttenwolde.nl

Een tweede installatie naast quiz.ttenwolde.nl. Het is dezelfde code, maar met `MULTI_ROOM=1` en een eigen map, poort, service, spelstand en `.env`. quiz.ttenwolde.nl blijft precies zoals hij is.

**Wat iedereen op de testsite kan:**

- op de startpagina een eigen kamer maken (*Nieuwe kamer*), met een kamercode van 6 letters en een eigen host-sleutel;
- een quiz uit de catalogus (`quizzes-publiek/`) spelen;
- een tv koppelen met een code van 6 cijfers;
- inloggen bij Spotify met het eigen account. Dat werkt alleen voor wie je in het Spotify-dashboard hebt toegevoegd, hooguit 5 mensen. Zonder login speelt de tv geen muziek.

Bewerken, quizzes maken en Claude kunnen alleen in de **eigen kamer** van de testsite. Die open je met de sleutel uit `~/muziekquiz-test/data/host-key.txt`.

Alles hieronder draai je als `thattygo` op de VPS (`ssh ttt`), behalve stap 1, 2 en 6. Bij `sudo` vraagt de VPS je wachtwoord.

## 1. DNS (bij TransIP)

Maak een record aan voor `test.quiz.ttenwolde.nl`:

- `CNAME` naar `ttenwolde.nl.`, net als `quiz`, of
- `A` naar `141.138.137.153`.

Controleer daarna (kan even duren):

```bash
dig +short test.quiz.ttenwolde.nl
```

Je moet `141.138.137.153` zien, eventueel met `ttenwolde.nl.` erboven.

## 2. Spotify-dashboard

Open je app op <https://developer.spotify.com/dashboard> en ga naar *Edit settings*.

- Voeg bij **Redirect URIs** toe: `https://test.quiz.ttenwolde.nl/auth/callback`. Laat de bestaande staan.
- Voeg bij **User Management** de mensen toe die als host willen testen, met naam en e-mail van hun Spotify-account (hooguit 5).

## 3. Code en installatie

Werk eerst de echte quiz bij (zie *Bijwerken* in de README). Dan hebben beide mappen dezelfde code en dezelfde pakketten, en kun je `node_modules` gewoon kopiëren. Dat scheelt een zware `npm ci` op de kleine VPS:

```bash
git clone git@github.com:ThatTygo/muziekquiz.git ~/muziekquiz-test
```

```bash
cd ~/muziekquiz-test && cp -a ~/muziekquiz/node_modules . && npx vite build && mkdir -p quizzes-publiek media
```

Maak `~/muziekquiz-test/.env`. Neem de `SPOTIFY_CLIENT_ID` over uit `~/muziekquiz/.env`:

```bash
cat > .env <<EOF
SPOTIFY_CLIENT_ID=$(grep ^SPOTIFY_CLIENT_ID ~/muziekquiz/.env | cut -d= -f2)
PORT=3002
PUBLIC_URL=https://test.quiz.ttenwolde.nl
HOST=172.17.0.1
MULTI_ROOM=1
MAX_ROOMS=50
CONTACT_EMAIL=
EOF
```

`CONTACT_EMAIL` komt op de privacypagina. Laat je het leeg, dan staat daar "vraag het aan de host".

## 4. Quizzes in de catalogus

Alleen wat in `~/muziekquiz-test/quizzes-publiek/` staat, kunnen gastkamers spelen. Begin met de demo. Die staat alleen op je laptop, dus draai dit **op de laptop**, vanuit de projectmap:

```bash
scp quizzes/demo.json ttt:muziekquiz-test/quizzes-publiek/
```

```bash
scp -r media/demo ttt:muziekquiz-test/media/
```

Een eigen quiz toevoegen gaat op de VPS. Kopieer hem; verplaats hem niet:

```bash
cp ~/muziekquiz/quizzes/NAAM.json ~/muziekquiz-test/quizzes-publiek/ && cp -a ~/muziekquiz/media/NAAM ~/muziekquiz-test/media/ 2>/dev/null
```

Een nieuwe quiz verschijnt in het host-paneel zodra de host de pagina herlaadt. Herstarten is niet nodig.

## 5. Service

Gebruik dezelfde service als de echte quiz, maar met een andere naam en kleinere geheugengrenzen. Er draaien er dan twee op de VPS van 848 MB:

```bash
cd ~/muziekquiz-test && sed -e "s#/opt/muziekquiz#$PWD#" -e "s#JOUW-GEBRUIKER#$USER#" -e "s#JOUW-HOME#$HOME#" -e "s#^Description=.*#Description=Muziekquiz (test)#" -e "s#MemoryHigh=500M#MemoryHigh=200M#" -e "s#MemoryMax=650M#MemoryMax=300M#" deploy/muziekquiz.service | sudo tee /etc/systemd/system/muziekquiz-test.service
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now muziekquiz-test
```

```bash
journalctl -u muziekquiz-test -n 20 --no-pager
```

In het log moet staan: `Muziekquiz draait (meerdere kamers)`. De host-link van de eigen kamer staat er ook in.

## 6. Caddy

Zet onderaan `~/ttt/frontend/Caddyfile`, onder het blok van `quiz.ttenwolde.nl`:

```caddy
test.quiz.ttenwolde.nl {
    reverse_proxy 172.17.0.1:3002
}
```

Laad het in de draaiende container. Dan hoef je niets opnieuw te bouwen; bij de volgende `docker compose up --build` gaat het bestand vanzelf mee:

```bash
docker cp ~/ttt/frontend/Caddyfile ttt-web-1:/etc/caddy/Caddyfile && docker exec ttt-web-1 caddy reload --config /etc/caddy/Caddyfile
```

Caddy haalt zelf een https-certificaat, maar alleen als stap 1 klaar is.

## 7. Controleren

```bash
curl -sI https://test.quiz.ttenwolde.nl | head -1
```

Je moet `HTTP/2 200` zien. Daarna in de browser:

1. Open `https://test.quiz.ttenwolde.nl`, kies *Nieuwe kamer* en laad *demo.json*.
2. Open op een tweede apparaat *Tv-scherm*: dat toont een code van 6 cijfers. Typ die in het host-paneel bij *Tv-scherm → Koppel*.
3. Doe mee met een telefoon via de QR-code.
4. Klik in de bovenbalk op *Spotify inloggen*, met een account dat in User Management staat.

## 8. Belastingtest op de VPS (één keer, buiten speeltijden)

Dit test hoeveel kamers de VPS echt aankan. Het script maakt testkamers op de testsite. Die verdwijnen vanzelf na 24 uur, of meteen met `rm -rf ~/muziekquiz-test/data/rooms` gevolgd door een herstart.

```bash
cd ~/muziekquiz-test && node deploy/belastingtest.mjs http://172.17.0.1:3002 40 10 $(systemctl show -p MainPID --value muziekquiz-test) 60
```

Daarna kun je het verhogen, bijvoorbeeld naar `80 10` en `20 50`. Let op `free -m` en of quiz.ttenwolde.nl gewoon blijft werken. Zet `MAX_ROOMS` (en eventueel `MAX_SOCKETS`) in `.env` net onder het punt waar de vertraging oploopt (p95 boven ±200 ms) of het geheugen bij `MemoryHigh` komt. Herstart daarna: `sudo systemctl restart muziekquiz-test`.

Ter vergelijking, op de laptop: 200 kamers × 10 spelers gaf 39% CPU van één kern, 192 MB geheugen en een p95 van 12 ms. De VPS is trager, dus de grens ligt daar lager.

## Bijwerken

```bash
cd ~/muziekquiz-test && git pull && npm ci && npx vite build && sudo systemctl restart muziekquiz-test
```

Kamers die nog lopen, bewaart de server bij het herstarten, en spelers komen vanzelf terug.

## Weer weghalen

```bash
sudo systemctl disable --now muziekquiz-test && sudo rm /etc/systemd/system/muziekquiz-test.service
```

Haal daarna het blok uit de Caddyfile, laad Caddy opnieuw zoals in stap 6 en verwijder `~/muziekquiz-test`. quiz.ttenwolde.nl merkt hier niets van.
