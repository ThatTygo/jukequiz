import express from 'express';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { Server, type Socket } from 'socket.io';
import type { PlayCommand, PlayerPos } from '../shared/types.ts';
import * as game from './game.ts';
import { handleEdit } from './edit.ts';
import { jobs, onJob } from './jobs.ts';
import { accessToken, handleCallback, hasLogin, loginUrl } from './spotify.ts';

const PORT = Number(process.env.PORT ?? 3000);

mkdirSync('data', { recursive: true });
const HOST_KEY = existsSync('data/host-key.txt') ? readFileSync('data/host-key.txt', 'utf8').trim() : randomBytes(6).toString('hex');
writeFileSync('data/host-key.txt', HOST_KEY);

// Op een server (achter een https-proxy) is PUBLIC_URL gezet, bv. https://quiz.mijndomein.nl
const PUBLIC_URL = process.env.PUBLIC_URL?.replace(/\/$/, '');
const lanIp = Object.values(networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal)?.address ?? '127.0.0.1';
const lanUrl = PUBLIC_URL ?? `http://${lanIp}:${PORT}`;
const localUrl = PUBLIC_URL ?? `http://127.0.0.1:${PORT}`;

// Intern: tv-scherm alleen via de tv-link met sleutel. Extern: een scherm zonder sleutel toont een koppelcode die de host intypt.
type Screen = 'intern' | 'extern';
let screen: Screen = existsSync('data/screen.txt') && readFileSync('data/screen.txt', 'utf8').trim() === 'extern' ? 'extern' : 'intern';
const pending = new Map<string, Socket>(); // koppelcode → wachtend tv-scherm

const app = express();
const isLocal = (addr?: string) => !!addr && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr);
/**
 * Mag dit verzoek bij Spotify-token, login en fragmenten? Met de host-sleutel altijd.
 * Zonder sleutel alleen thuis vanaf de laptop zelf; achter een proxy (PUBLIC_URL) komt alles van 127.0.0.1, dus dan niet.
 */
const trusted = (req: express.Request) =>
  req.query.key === HOST_KEY || req.get('x-host-key') === HOST_KEY || (!PUBLIC_URL && isLocal(req.socket.remoteAddress));

app.get('/auth/login', (req, res) => {
  if (!trusted(req)) return res.status(403).send('Open de login via het host-paneel (link met sleutel).');
  try {
    res.redirect(loginUrl());
  } catch (e) {
    res.status(500).send(e instanceof Error ? e.message : String(e));
  }
});
app.get('/auth/callback', async (req, res) => {
  try {
    await handleCallback(String(req.query.code));
    res.redirect(`/#/tv?key=${HOST_KEY}`);
  } catch (e) {
    res.status(500).send(String(e));
  }
});
// Alleen het tv-scherm krijgt het Spotify-token, niet de telefoons.
app.get('/api/spotify-token', async (req, res) => {
  if (!trusted(req)) return res.status(403).end();
  try {
    res.json({ token: await accessToken() });
  } catch (e) {
    res.status(401).json({ error: String(e) });
  }
});
app.get('/api/info', (_req, res) => res.json({ lanUrl, style: game.currentStyle(), customStyle: game.currentStyle() === 'custom' ? game.state.customStyle : undefined }));
// Deezer-fragment via de server (zelfde origin, zodat de tv het kan mixen). Alleen voor het tv-scherm.
app.get('/api/preview/:id', async (req, res) => {
  if (!trusted(req) || !/^\d+$/.test(req.params.id)) return res.status(403).end();
  try {
    const track = await fetch(`https://api.deezer.com/track/${req.params.id}`).then((r) => r.json());
    if (!track.preview) return res.status(404).end();
    const audio = await fetch(track.preview);
    if (!audio.ok) return res.status(502).end();
    res.type('audio/mpeg').send(Buffer.from(await audio.arrayBuffer()));
  } catch {
    res.status(502).end();
  }
});
app.use('/media', (req, res, next) => (trusted(req) ? next() : res.status(403).end()), express.static('media'));
app.use(express.static('dist'));

const http = createServer(app);
const io = new Server(http);
onJob((job) => io.to('host').emit('job', job));

// Timer met automatisch sluiten: bij elke wijziging opnieuw plannen.
let autoClose: ReturnType<typeof setTimeout> | undefined;
function scheduleAutoClose() {
  clearTimeout(autoClose);
  const { phase, deadline } = game.state;
  if (phase !== 'open' || !deadline || !game.timerSettings().autoClose) return;
  const qid = game.question()?.id;
  autoClose = setTimeout(() => {
    if (game.state.phase === 'open' && game.state.deadline === deadline && game.question()?.id === qid) {
      game.next(); // sluiten = nakijken
      broadcast();
    }
  }, Math.max(0, deadline - Date.now()));
}

let soon: ReturnType<typeof setTimeout> | undefined;
/** Drukte van spelers (antwoorden, aanmelden, wifi die wegvalt): gebundeld, hooguit 4× per seconde een nieuwe stand. */
const broadcastSoon = () => void (soon ??= setTimeout(broadcast, 250));

function broadcast() {
  clearTimeout(soon);
  soon = undefined;
  scheduleAutoClose();
  saveSoon();
  io.to('host').emit('state', { ...game.viewFor('host'), lanUrl, spotify: hasLogin(), playing, screen });
  io.to('tv').emit('state', { ...game.viewFor('tv'), lanUrl });
  for (const [id, v] of game.playerViews()) io.to(`p:${id}`).emit('state', { ...v, playing });
}

let playing = false; // gemeld door de tv
let lastPos: PlayerPos | null = null; // afspeelbalk: laatst gemelde positie van de tv
const play = (cmd?: PlayCommand, qid = game.question()?.id) => cmd && io.to('tv').emit('play', { ...cmd, qid });
function syncConnected() {
  const rooms = io.sockets.adapter.rooms;
  game.state.players.forEach((p) => (p.connected = !!rooms.get(`p:${p.id}`)?.size));
}

io.on('connection', (socket: Socket) => {
  const { role, key } = socket.handshake.auth as { role?: string; key?: string };

  if (role === 'host') {
    if (key !== HOST_KEY) return socket.emit('fatal', 'Verkeerde host-sleutel'), socket.disconnect();
    socket.join('host');
    if (lastPos) socket.emit('pos', lastPos);
    for (const job of [...jobs()].reverse()) socket.emit('job', job);
    socket.on('host', (msg: { action: string; [k: string]: any }, ack?: (r: { error?: string }) => void) => {
      try {
        switch (msg.action) {
          case 'load': game.loadQuiz(msg.file); break;
          case 'mode': game.setMode(msg.mode); break;
          case 'newRoom': {
            // Telefoons van de oude kamer terug naar het meedoen-scherm (anders blijven ze de oude stand tonen).
            const rooms = game.state.players.map((p) => `p:${p.id}`);
            if (rooms.length) io.to(rooms).emit('kicked'), io.socketsLeave(rooms);
            game.newRoom();
            break;
          }
          case 'next':
          case 'skip': {
            const cmd = msg.action === 'next' ? game.next() : game.skip();
            play(cmd);
            // Nieuwe vraag zonder eigen fragment (rebus, vertaald): de onthulling van de vorige vraag stoppen.
            if (!cmd && game.state.phase === 'open') io.to('tv').emit('pause');
            break;
          }
          case 'back': game.back(); io.to('tv').emit('pause'); break;
          case 'finish': game.finish(); break;
          case 'restart': game.restart(); io.to('tv').emit('pause'); break;
          case 'override': game.override(msg.qKey, msg.playerId, msg.part, msg.points); break;
          case 'adjust': game.adjust(msg.playerId, msg.delta); break;
          case 'kick': io.to(`p:${msg.playerId}`).emit('kicked'); game.kick(msg.playerId); break;
          case 'play': {
            // qid: een vraag uit het overzicht (fragment vooraf beluisteren), anders de huidige vraag
            const q = msg.qid ? game.findQuestion(String(msg.qid)) : game.question();
            if (q) play(msg.what === 'reveal' ? game.revealAudio(q) : game.questionAudio(q), q.id);
            break;
          }
          case 'pause': io.to('tv').emit('pause'); break;
          case 'resume': io.to('tv').emit('resume'); break;
          // Afspeelbalk: vanaf een punt spelen (zonder automatisch stoppen). De tv speelt verder wat hij al had,
          // of anders het standaardfragment van de huidige vraag.
          case 'seek': io.to('tv').emit('seek', { positionMs: Math.max(0, Number(msg.positionMs) || 0), fallback: game.defaultAudio() }); break;
          case 'showAnswers': game.setShowAnswers(!!msg.on); break;
          case 'style': game.setStyle(msg.style); break;
          case 'customStyle': game.setCustomStyle(msg.style); break;
          case 'showQr': game.setShowQr(!!msg.on); break;
          case 'timer': game.setTimer(msg.timer ?? {}); break;
          case 'addTime': game.addTime(15_000); break;
          case 'card': {
            const ev = game.giveCard(String(msg.playerId), msg.reason);
            if (ev) io.to('tv').emit('card', ev), io.to(`p:${ev.playerId}`).emit('card', ev);
            break;
          }
          case 'uncard': game.removeCard(String(msg.playerId)); break;
          case 'screen':
            screen = msg.screen === 'extern' ? 'extern' : 'intern';
            writeFileSync('data/screen.txt', screen);
            if (screen === 'intern') for (const s of pending.values()) s.emit('fatal', 'Koppelen staat uit'), s.disconnect();
            break;
          case 'pair': {
            const code = String(msg.code ?? '').trim();
            const tv = pending.get(code);
            if (!tv) throw new Error(`Geen wachtend tv-scherm met code ${code}`);
            pending.delete(code);
            tv.emit('paired', HOST_KEY); // tv onthoudt de sleutel en herlaadt
            break;
          }
        }
        // Geen vraag in beeld (stand, intro, eind, lobby): muziek van de onthulling stoppen.
        if (['next', 'skip'].includes(msg.action) && ['scores', 'intro', 'end', 'lobby'].includes(game.state.phase)) io.to('tv').emit('pause');
        broadcast();
        ack?.({});
      } catch (e) {
        ack?.({ error: e instanceof Error ? e.message : String(e) });
      }
    });
    socket.on('edit', async (msg: { action: string; [k: string]: any }, ack?: (r: { result?: unknown; error?: string }) => void) => {
      try {
        const result = await handleEdit(msg, {
          gameChanged: (pause) => {
            if (pause) io.to('tv').emit('pause');
            broadcast();
          },
        });
        ack?.({ result });
      } catch (e) {
        ack?.({ error: e instanceof Error ? e.message : String(e) });
      }
    });
  } else if (role === 'tv') {
    if (key !== HOST_KEY && (PUBLIC_URL || !isLocal(socket.handshake.address))) {
      if (screen === 'intern' || pending.size >= 20) {
        socket.emit('fatal', 'Dit tv-scherm heeft geen sleutel. Gebruik de tv-link uit de terminal, of zet in het host-paneel Tv-scherm op extern en herlaad deze pagina');
        return socket.disconnect();
      }
      let code: string;
      do code = String(randomInt(1000, 10000)); while (pending.has(code));
      pending.set(code, socket);
      socket.on('disconnect', () => pending.get(code) === socket && pending.delete(code));
      return socket.emit('pair', code);
    }
    socket.join('tv');
    socket.on('tvlog', (m) => console.log('[tv]', JSON.stringify(m)));
    socket.on('tvpos', (p: PlayerPos | null) => {
      lastPos = p;
      io.to('host').emit('pos', p);
    });
    socket.on('tvplaying', (p) => {
      if (playing !== !!p) (playing = !!p), broadcast();
    });
  } else {
    // Herverbinding van een bekende speler: meteen koppelen, vóór de berichten die de telefoon tijdens de hapering bewaarde.
    const pid = (socket.handshake.auth as { id?: unknown }).id;
    if (typeof pid === 'string' && game.state.players.some((p) => p.id === pid)) {
      socket.join(`p:${pid}`);
      socket.data.playerId = pid;
      syncConnected();
    } else socket.emit('state', game.viewFor('player')); // nog niet aangemeld: lobby-info (bv. team-modus)
  }

  // Alles hieronder komt van onbekende telefoons: nooit aannemen dat de vorm klopt (een fout hier stopt anders de hele server).
  socket.on('join', (msg: { code?: unknown; name?: unknown; id?: unknown }, ack: unknown) => {
    if (!msg || typeof msg !== 'object' || typeof ack !== 'function') return;
    const r = game.join(String(msg.code ?? ''), String(msg.name ?? ''), typeof msg.id === 'string' ? msg.id : undefined);
    if (r.id) socket.join(`p:${r.id}`), (socket.data.playerId = r.id);
    ack(r);
    broadcastSoon();
  });

  // Antwoorden: game.cleanAnswer houdt alleen de bekende velden over, met de juiste soort en lengte.
  socket.on('answer', (answer: unknown) => {
    if (socket.data.playerId) game.submit(socket.data.playerId, answer), broadcastSoon();
  });
  // Concept: niemand hoeft het te zien, dus geen broadcast.
  socket.on('draft', (answer: unknown) => {
    if (socket.data.playerId) game.draft(socket.data.playerId, answer);
  });

  socket.on('disconnect', () => {
    if (role === 'tv') (playing = false), (lastPos = null), io.to('host').emit('pos', null);
    syncConnected();
    broadcastSoon();
  });

  broadcastSoon();
});

// Spelstand bewaren kost bij 100+ spelers meer dan alles uitrekenen en versturen samen (1+ MB JSON naar schijf):
// hooguit 1× per seconde, en altijd bij afsluiten (herstart, deploy, Ctrl+C).
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function saveSoon() {
  saveTimer ??= setTimeout(() => {
    saveTimer = undefined;
    try {
      game.save();
    } catch (e) {
      console.error('Spelstand opslaan mislukt:', e); // bv. schijf vol: spel loopt door, volgende keer opnieuw
    }
  }, 1000);
}
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    if (saveTimer) clearTimeout(saveTimer), game.save();
    process.exit(0);
  });
}
// Een fout in een losse taak (bv. een netwerkverzoek) mag het spel niet stoppen.
process.on('unhandledRejection', (e) => console.error('Onverwachte fout (genegeerd):', e));

http.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`\n⚠ Poort ${PORT} is al in gebruik. Draait de quiz al in een ander venster? Stop die eerst (Ctrl+C in dat venster).\n`);
  process.exit(1);
});

// Op een server alleen bereikbaar via de proxy; thuis ook via de wifi.
// HOST: bv. 172.17.0.1 als de proxy in Docker draait (zie README)
http.listen(PORT, process.env.HOST ?? (PUBLIC_URL ? '127.0.0.1' : '0.0.0.0'), () => {
  console.log(`\n🎵 Muziekquiz draait\n`);
  console.log(`  Tv-scherm:                  ${localUrl}/#/tv?key=${HOST_KEY}`);
  console.log(`  Host-paneel:                ${localUrl}/#/host?key=${HOST_KEY}`);
  if (!PUBLIC_URL) console.log(`  Host-paneel op telefoon:    ${lanUrl}/#/host?key=${HOST_KEY}`);
  console.log(`  Spelers:                    ${lanUrl}\n`);
  if (!hasLogin()) console.log(`  ⚠ Nog niet ingelogd bij Spotify: open ${localUrl}/auth/login?key=${HOST_KEY}\n`);
});
