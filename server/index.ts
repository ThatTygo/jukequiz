import express from 'express';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { Server, type Socket } from 'socket.io';
import type { PlayCommand, PlayerPos } from '../shared/types.ts';
import { handleEdit } from './edit.ts';
import { jobs, onJob } from './jobs.ts';
import { accessToken, handleCallback, hasLogin, loginUrl } from './spotify.ts';
import { account, byCode, byKey, create, flushAll, HOST_KEY, main, MULTI, saveSoon, sweep, type Room } from './rooms.ts';
import { accountRoutes } from './accounts-api.ts';
import { backup } from './db.ts';
import { allow, clientIp, over } from './limits.ts';

const PORT = Number(process.env.PORT ?? 3000);

// Op een server (achter een https-proxy) is PUBLIC_URL gezet, bv. https://quiz.mijndomein.nl
const PUBLIC_URL = process.env.PUBLIC_URL?.replace(/\/$/, '');
const lanIp = Object.values(networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal)?.address ?? '127.0.0.1';
const lanUrl = PUBLIC_URL ?? `http://${lanIp}:${PORT}`;
const localUrl = PUBLIC_URL ?? `http://127.0.0.1:${PORT}`;
/** Verbindingen tegelijk op dit proces; daarboven: "het is druk" in plaats van omvallen. */
const MAX_SOCKETS = Number(process.env.MAX_SOCKETS) || 800; // gemeten op 1 vCPU, zie README (eigen kamer: max 200 spelers)

const pending = new Map<string, Socket>(); // koppelcode → wachtend tv-scherm (zonder sleutel)

const app = express();
const isLocal = (addr?: string) => !!addr && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr);
const ipOf = (req: express.Request) => clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], !!PUBLIC_URL);
/**
 * Bij welke kamer hoort dit verzoek (Spotify-token, login, fragmenten)? Via de host-sleutel.
 * Zonder sleutel alleen thuis vanaf de laptop zelf (eigen kamer); achter een proxy (PUBLIC_URL) komt alles van 127.0.0.1, dus dan niet.
 */
const roomOf = (req: express.Request): Room | undefined =>
  byKey(req.query.key) ?? byKey(req.get('x-host-key')) ?? (!PUBLIC_URL && isLocal(req.socket.remoteAddress) ? main : undefined);

app.use('/api/account', accountRoutes({ ipOf, secure: !!PUBLIC_URL?.startsWith('https:') }));

app.get('/auth/login', (req, res) => {
  const room = roomOf(req);
  if (!room) return res.status(403).send('Open de login via het host-paneel (link met sleutel).');
  try {
    const key = room === main ? HOST_KEY : String(req.query.key ?? req.get('x-host-key'));
    res.redirect(loginUrl(room.tokenFile, `/#/tv?key=${encodeURIComponent(key)}`));
  } catch (e) {
    res.status(500).send(e instanceof Error ? e.message : String(e));
  }
});
app.get('/auth/callback', async (req, res) => {
  try {
    res.redirect(await handleCallback(String(req.query.code), String(req.query.state)));
  } catch (e) {
    res.status(500).send(e instanceof Error ? e.message : String(e));
  }
});
// Alleen het tv-scherm krijgt het Spotify-token, niet de telefoons.
app.get('/api/spotify-token', async (req, res) => {
  const room = roomOf(req);
  if (!room) return res.status(403).end();
  try {
    res.json({ token: await accessToken(room.tokenFile) });
  } catch (e) {
    res.status(401).json({ error: String(e) });
  }
});
app.get('/api/info', (_req, res) =>
  res.json({
    lanUrl,
    style: main.game.currentStyle(),
    customStyle: main.game.currentStyle() === 'custom' ? main.game.state.customStyle : undefined,
    multi: MULTI,
    contact: process.env.CONTACT_EMAIL || undefined,
  }),
);
// Nieuwe gastkamer: geeft de host-sleutel (met daarin de kamercode).
app.post('/api/rooms', (req, res) => {
  if (!MULTI) return res.status(404).end();
  const ip = ipOf(req);
  if (ip && !allow(`kamer:${ip}`, 5, 3600_000)) return res.status(429).json({ error: 'Je hebt al veel kamers gemaakt. Probeer het over een uur opnieuw.' });
  try {
    res.json({ key: create().key });
  } catch (e) {
    res.status(503).json({ error: e instanceof Error ? e.message : String(e) });
  }
});
// Deezer-fragment via de server (zelfde origin, zodat de tv het kan mixen). Alleen voor het tv-scherm.
app.get('/api/preview/:id', async (req, res) => {
  if (!roomOf(req) || !/^\d+$/.test(req.params.id)) return res.status(403).end();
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
app.use('/media', (req, res, next) => (roomOf(req) ? next() : res.status(403).end()), express.static('media'));

// Foto's bij vragen (artiest herkennen, videoclip, kennisvraag). De editor verkleint ze eerst tot een JPEG (zonder EXIF/locatie).
// De naam is de hash van de inhoud (niet te raden): zo kunnen telefoons ze laden zonder host-sleutel, maar pas als de vraag open staat.
const IMG_DIR = process.env.IMG_DIR ?? 'data/img';
app.post('/api/img', express.raw({ type: 'image/jpeg', limit: '3mb' }), (req, res) => {
  const room = roomOf(req);
  if (!room || !account(room.id)) return res.status(403).json({ error: 'Alleen in je eigen kamer (ingelogd)' });
  if (!allow(`img:${room.id}`, 200, 3600_000)) return res.status(429).json({ error: 'Te veel foto\'s geüpload, probeer het over een uur opnieuw' });
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return res.status(415).json({ error: 'Alleen JPEG-foto\'s' });
  const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 32)}.jpg`;
  mkdirSync(IMG_DIR, { recursive: true });
  if (!existsSync(`${IMG_DIR}/${name}`)) writeFileSync(`${IMG_DIR}/${name}`, buf, { mode: 0o644 });
  res.json({ url: `/img/${name}` });
});
app.use('/img', (req, res, next) => (/^\/[0-9a-f]{32}\.jpg$/.test(req.path) ? (res.set('X-Content-Type-Options', 'nosniff'), next()) : res.status(404).end()),
  express.static(IMG_DIR, { immutable: true, maxAge: '365d', index: false, fallthrough: false }));
app.use(express.static('dist'));

const http = createServer(app);
// Gastkamers sturen alleen kleine berichten; de editor (alleen eigen kamer) stuurt hele quizzes (tot ±100 KB).
const io = new Server(http, { maxHttpBufferSize: MULTI ? 512 * 1024 : 1e6 });
onJob((job) => io.to(`${job.room}:host`).emit('job', job));

// Socket.io-kamers per spelkamer: "<id>:host", "<id>:tv", "<id>:p:<speler>".
const to = (room: Room, part: string) => io.to(`${room.id}:${part}`);

// Timer met automatisch sluiten: bij elke wijziging opnieuw plannen.
function scheduleAutoClose(room: Room) {
  const game = room.game;
  clearTimeout(room.timers.autoClose);
  const { phase, deadline } = game.state;
  if (phase !== 'open' || !deadline || !game.timerSettings().autoClose) return;
  const qid = game.question()?.id;
  room.timers.autoClose = setTimeout(() => {
    if (game.state.phase === 'open' && game.state.deadline === deadline && game.question()?.id === qid) {
      game.next(); // sluiten = nakijken
      broadcast(room);
    }
  }, Math.max(0, deadline - Date.now()));
}

/** Drukte van spelers (antwoorden, aanmelden, wifi die wegvalt): gebundeld, hooguit 4× per seconde een nieuwe stand. */
const broadcastSoon = (room: Room) => void (room.timers.soon ??= setTimeout(() => broadcast(room), 250));

function broadcast(room: Room) {
  const game = room.game;
  clearTimeout(room.timers.soon);
  room.timers.soon = undefined;
  scheduleAutoClose(room);
  saveSoon(room);
  const { playing, screen } = room;
  const acct = account(room.id);
  to(room, 'host').emit('state', { ...game.viewFor('host'), lanUrl, spotify: hasLogin(room.tokenFile), playing, screen, guest: !acct, admin: acct?.role === 'admin', locked: !!game.state.locked });
  to(room, 'tv').emit('state', { ...game.viewFor('tv'), lanUrl });
  for (const [id, v] of game.playerViews()) to(room, `p:${id}`).emit('state', { ...v, playing });
}

const play = (room: Room, cmd?: PlayCommand, qid = room.game.question()?.id) => cmd && to(room, 'tv').emit('play', { ...cmd, qid });
function syncConnected(room: Room) {
  const rooms = io.sockets.adapter.rooms;
  room.game.state.players.forEach((p) => (p.connected = !!rooms.get(`${room.id}:p:${p.id}`)?.size));
}

// ---------- grenzen per IP (alleen met meerdere kamers: thuis en op je eigen feestje zit iedereen op één wifi) ----------

const perIp = new Map<string, number>();
const ipOfSocket = (s: Socket) => clientIp(s.handshake.address, s.handshake.headers['x-forwarded-for'], !!PUBLIC_URL);
io.use((socket, next) => {
  if (io.engine.clientsCount > MAX_SOCKETS) return next(new Error('Het is nu te druk. Probeer het over een paar minuten opnieuw.'));
  const ip = ipOfSocket(socket);
  if (!MULTI || !ip) return next();
  // Ruim: op schoolwifi en 4G delen tientallen telefoons één IP.
  if (!allow(`verbinden:${ip}`, 300, 60_000) || (perIp.get(ip) ?? 0) >= 300) return next(new Error('Te veel verbindingen vanaf dit netwerk. Probeer het zo opnieuw.'));
  perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
  socket.on('disconnect', () => (perIp.get(ip)! > 1 ? perIp.set(ip, perIp.get(ip)! - 1) : perIp.delete(ip)));
  // Berichten per verbinding: een concept gaat bij elke toetsaanslag, maar 25 per seconde haalt niemand met de hand.
  let n = 0;
  let since = Date.now();
  socket.use((_packet, ok) => {
    if (Date.now() - since > 1000) (n = 0), (since = Date.now());
    if (++n > 25) return socket.disconnect(true);
    ok();
  });
  next();
});

/** Deze verbinding hoort nu bij `room` (telt mee voor opruimen). */
function bind(socket: Socket, room: Room) {
  const old: Room | undefined = socket.data.room;
  if (old === room) return;
  if (old) old.sockets--;
  room.sockets++;
  room.lastActive = Date.now();
  socket.data.room = room;
}

io.on('connection', (socket: Socket) => {
  const { role, key } = socket.handshake.auth as { role?: string; key?: string };
  const keyed = byKey(key);

  if (role === 'host') {
    if (!keyed) return socket.emit('fatal', 'Verkeerde host-sleutel'), socket.disconnect();
    const room = keyed;
    const game = room.game;
    bind(socket, room);
    socket.join(`${room.id}:host`);
    if (room.lastPos) socket.emit('pos', room.lastPos);
    for (const job of [...jobs(room.id)].reverse()) socket.emit('job', job);
    socket.on('host', (msg: { action: string; [k: string]: any }, ack?: (r: { error?: string }) => void) => {
      try {
        if (!msg || typeof msg !== 'object') return;
        switch (msg.action) {
          case 'load': game.loadQuiz(msg.file); break;
          case 'mode': game.setMode(msg.mode); break;
          case 'newRoom': {
            // Telefoons van de oude kamer terug naar het meedoen-scherm (anders blijven ze de oude stand tonen).
            const rooms = game.state.players.map((p) => `${room.id}:p:${p.id}`);
            if (rooms.length) io.to(rooms).emit('kicked'), io.socketsLeave(rooms);
            game.newRoom();
            break;
          }
          case 'lock': game.setLocked(!!msg.on); break;
          case 'next':
          case 'skip': {
            const cmd = msg.action === 'next' ? game.next() : game.skip();
            play(room, cmd);
            // Nieuwe vraag zonder eigen fragment (rebus, vertaald): de onthulling van de vorige vraag stoppen.
            if (!cmd && game.state.phase === 'open') to(room, 'tv').emit('pause');
            break;
          }
          case 'back': game.back(); to(room, 'tv').emit('pause'); break;
          case 'finish': game.finish(); break;
          case 'restart': game.restart(); to(room, 'tv').emit('pause'); break;
          case 'override': game.override(msg.qKey, msg.playerId, msg.part, msg.points); break;
          case 'adjust': game.adjust(msg.playerId, Number(msg.delta) || 0); break;
          case 'kick': to(room, `p:${msg.playerId}`).emit('kicked'); game.kick(msg.playerId); break;
          case 'play': {
            // qid: een vraag uit het overzicht (fragment vooraf beluisteren), anders de huidige vraag
            const q = msg.qid ? game.findQuestion(String(msg.qid)) : game.question();
            if (q) play(room, msg.what === 'reveal' ? game.revealAudio(q) : game.questionAudio(q), q.id);
            break;
          }
          case 'pause': to(room, 'tv').emit('pause'); break;
          case 'resume': to(room, 'tv').emit('resume'); break;
          // Afspeelbalk: vanaf een punt spelen (zonder automatisch stoppen). De tv speelt verder wat hij al had,
          // of anders het standaardfragment van de huidige vraag.
          case 'seek': to(room, 'tv').emit('seek', { positionMs: Math.max(0, Number(msg.positionMs) || 0), fallback: game.defaultAudio() }); break;
          case 'showAnswers': game.setShowAnswers(!!msg.on); break;
          case 'style': game.setStyle(msg.style); break;
          case 'customStyle': game.setCustomStyle(msg.style); break;
          case 'showQr': game.setShowQr(!!msg.on); break;
          case 'timer': game.setTimer(msg.timer ?? {}); break;
          case 'addTime': game.addTime(15_000); break;
          case 'card': {
            const ev = game.giveCard(String(msg.playerId), msg.reason);
            if (ev) to(room, 'tv').emit('card', ev), to(room, `p:${ev.playerId}`).emit('card', ev);
            break;
          }
          case 'uncard': game.removeCard(String(msg.playerId)); break;
          case 'screen':
            room.screen = msg.screen === 'extern' ? 'extern' : 'intern';
            if (room === main) writeFileSync('data/screen.txt', room.screen);
            break;
          case 'pair': {
            const code = String(msg.code ?? '').trim();
            const tv = pending.get(code);
            if (!tv) throw new Error(`Geen wachtend tv-scherm met code ${code}`);
            pending.delete(code);
            tv.emit('paired', key); // tv onthoudt de sleutel (met daarin de kamer) en herlaadt
            break;
          }
        }
        // Geen vraag in beeld (stand, intro, eind, lobby): muziek van de onthulling stoppen.
        if (['next', 'skip'].includes(msg.action) && ['scores', 'intro', 'end', 'lobby'].includes(game.state.phase)) to(room, 'tv').emit('pause');
        broadcast(room);
        ack?.({});
      } catch (e) {
        ack?.({ error: e instanceof Error ? e.message : String(e) });
      }
    });
    socket.on('edit', async (msg: { action: string; [k: string]: any }, ack?: (r: { result?: unknown; error?: string }) => void) => {
      try {
        // Bewerken alleen in de kamer van een (actief) account, en dan alleen diens quizzes.
        const acct = account(room.id);
        if (!acct) throw new Error(room === main ? 'Deze kamer hoort nog bij geen account (op de server: jukequiz account admin <e-mail>)' : 'Bewerken kan alleen met een account');
        const result = await handleEdit(msg, {
          game,
          room: room.id,
          owner: acct.id,
          admin: acct.role === 'admin',
          gameChanged: (pause) => {
            if (pause) to(room, 'tv').emit('pause');
            broadcast(room);
          },
        });
        ack?.({ result });
      } catch (e) {
        ack?.({ error: e instanceof Error ? e.message : String(e) });
      }
    });
  } else if (role === 'tv') {
    if (!keyed && (PUBLIC_URL || !isLocal(socket.handshake.address))) {
      // Zonder sleutel: koppelcode tonen die de host intypt. Met meerdere kamers altijd (een gastkamer heeft geen tv-link nodig).
      const ip = ipOfSocket(socket);
      if ((!MULTI && main.screen === 'intern') || pending.size >= 1000 || (ip && [...pending.values()].filter((s) => ipOfSocket(s) === ip).length >= 3)) {
        socket.emit('fatal', MULTI
          ? 'Er wachten al te veel tv-schermen op een koppelcode. Probeer het zo opnieuw'
          : 'Dit tv-scherm heeft geen sleutel. Gebruik de tv-link uit de terminal, of zet in het host-paneel Tv-scherm op extern en herlaad deze pagina');
        return socket.disconnect();
      }
      let code: string;
      do code = String(randomInt(100_000, 1_000_000)); while (pending.has(code));
      pending.set(code, socket);
      socket.on('disconnect', () => pending.get(code) === socket && pending.delete(code));
      return socket.emit('pair', code);
    }
    const room = keyed ?? main; // thuis op de laptop zelf mag het zonder sleutel
    bind(socket, room);
    socket.join(`${room.id}:tv`);
    socket.on('tvlog', (m) => console.log(`[tv ${room.id}]`, JSON.stringify(m)?.slice(0, 2000)));
    socket.on('tvpos', (p: PlayerPos | null) => {
      room.lastPos = p;
      to(room, 'host').emit('pos', p);
    });
    socket.on('tvplaying', (p) => {
      if (room.playing !== !!p) (room.playing = !!p), broadcast(room);
    });
  } else {
    // Herverbinding van een bekende speler: meteen koppelen, vóór de berichten die de telefoon tijdens de hapering bewaarde.
    const { id: pid, code } = socket.handshake.auth as { id?: unknown; code?: unknown };
    const room = byCode(code) ?? (MULTI ? undefined : main);
    if (room && typeof pid === 'string' && room.game.state.players.some((p) => p.id === pid)) {
      bind(socket, room);
      socket.join(`${room.id}:p:${pid}`);
      socket.data.playerId = pid;
      syncConnected(room);
    } else if (room) socket.emit('state', room.game.viewFor('player')); // nog niet aangemeld: lobby-info (bv. team-modus)
  }

  // Alles hieronder komt van onbekende telefoons: nooit aannemen dat de vorm klopt (een fout hier stopt anders de hele server).
  socket.on('join', (msg: { code?: unknown; name?: unknown; id?: unknown }, ack: unknown) => {
    if (!msg || typeof msg !== 'object' || typeof ack !== 'function') return;
    const ip = ipOfSocket(socket);
    // Kamercodes raden: na 20 foute codes in 10 minuten even niet meer.
    if (MULTI && ip && over(`foute-code:${ip}`, 20)) return ack({ error: 'Te vaak een verkeerde kamercode. Probeer het over 10 minuten opnieuw.' });
    const room = byCode(msg.code);
    if (!room) {
      if (MULTI && ip) allow(`foute-code:${ip}`, 20, 10 * 60_000);
      return ack({ error: 'Onbekende kamercode' });
    }
    const old: Room | undefined = socket.data.room;
    if (old && old !== room && socket.data.playerId) socket.leave(`${old.id}:p:${socket.data.playerId}`), syncConnected(old), broadcastSoon(old);
    const r = room.game.join(room.game.state.code, String(msg.name ?? ''), typeof msg.id === 'string' ? msg.id : undefined);
    if (r.id) bind(socket, room), socket.join(`${room.id}:p:${r.id}`), (socket.data.playerId = r.id);
    ack(r);
    broadcastSoon(room);
  });

  // Antwoorden: cleanAnswer houdt alleen de bekende velden over, met de juiste soort en lengte.
  socket.on('answer', (answer: unknown) => {
    const room: Room | undefined = socket.data.room;
    if (room && socket.data.playerId) room.game.submit(socket.data.playerId, answer), broadcastSoon(room);
  });
  // Concept: niemand hoeft het te zien, dus geen broadcast.
  socket.on('draft', (answer: unknown) => {
    const room: Room | undefined = socket.data.room;
    if (room && socket.data.playerId) room.game.draft(socket.data.playerId, answer);
  });

  socket.on('disconnect', () => {
    const room: Room | undefined = socket.data.room;
    if (!room) return;
    room.sockets--;
    room.lastActive = Date.now();
    if (role === 'tv') (room.playing = false), (room.lastPos = null), to(room, 'host').emit('pos', null);
    syncConnected(room);
    broadcastSoon(room);
  });

  if (socket.data.room) broadcastSoon(socket.data.room);
});

setInterval(sweep, 60_000).unref();
// Elk uur kijken of de back-up van vandaag er al is (de eerste meteen bij het starten).
const daily = () => {
  try {
    const f = backup();
    if (f) console.log(`💾 Back-up gemaakt: ${f}`);
  } catch (e) {
    console.error('⚠ Back-up mislukt:', e);
  }
};
daily();
setInterval(daily, 3600_000).unref();

// Bij afsluiten (herstart, deploy, Ctrl+C) wachtende spelstanden nog wegschrijven.
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    flushAll();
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
  console.log(`\n🎵 JukeQuiz draait${MULTI ? ' (meerdere kamers)' : ''}\n`);
  console.log(`  Tv-scherm:                  ${localUrl}/#/tv?key=${HOST_KEY}`);
  console.log(`  Host-paneel:                ${localUrl}/#/host?key=${HOST_KEY}`);
  if (!PUBLIC_URL) console.log(`  Host-paneel op telefoon:    ${lanUrl}/#/host?key=${HOST_KEY}`);
  console.log(`  Spelers:                    ${lanUrl}\n`);
  if (!hasLogin(main.tokenFile)) console.log(`  ⚠ Nog niet ingelogd bij Spotify: open ${localUrl}/auth/login?key=${HOST_KEY}\n`);
});
