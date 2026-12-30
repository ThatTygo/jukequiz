// Belastingtest met meerdere kamers. Draaien op dezelfde machine als een server met MULTI_ROOM=1 en minstens
// één quiz in quizzes-publiek/ (directe verbindingen tellen niet mee voor de grenzen per IP):
//   node deploy/belastingtest.mjs http://127.0.0.1:3000 KAMERS SPELERS [PID van de server] [seconden]
// Op de VPS (proxy in Docker): het adres uit HOST in .env, bv. http://172.17.0.1:3000.
// Elke kamer: nieuwe kamer, host laadt de eerste quiz uit de catalogus, spelers doen mee, typen en sturen in.
// Meet: vertraging host-actie → alle telefoons van die kamer hebben de nieuwe stand, plus CPU en geheugen van de server.
import { io } from 'socket.io-client';
import { readFileSync } from 'node:fs';

const [url = 'http://127.0.0.1:3000', ROOMS = 10, PLAYERS = 10, PID, SECS = 60] = process.argv.slice(2);
const w = (ms) => new Promise((r) => setTimeout(r, ms));
const opts = { transports: ['websocket'], reconnection: false };
const lat = [];
let errors = 0, disconnects = 0, sockets = 0;
const stop = Date.now() + Number(SECS) * 1000;

async function room(n) {
  await w(n * 50); // niet alle kamers in dezelfde milliseconde
  const r = await fetch(`${url}/api/rooms`, { method: 'POST' }).then((x) => x.json());
  if (!r.key) return errors++, console.error(`kamer ${n}:`, r.error);
  const host = io(url, { ...opts, auth: { role: 'host', key: r.key } });
  sockets++;
  let v;
  host.on('state', (s) => (v = s));
  const h = (action, extra = {}) => new Promise((res) => host.emit('host', { action, ...extra }, res));
  while (!v) await w(20);
  if (!v.quizzes?.length) throw new Error('Geen quiz in de catalogus (quizzes-publiek/)');
  await h('load', { file: v.quizzes[0] });
  const players = [];
  for (let i = 0; i < Number(PLAYERS); i++) {
    const s = io(url, { ...opts, auth: { role: 'player', code: v.code } });
    const p = { s, v: undefined };
    s.on('state', (x) => (p.v = x));
    s.on('disconnect', (why) => why !== 'io client disconnect' && disconnects++);
    s.on('connect_error', () => errors++);
    players.push(p);
    sockets++;
  }
  await Promise.all(players.map((p, i) => new Promise((res) => p.s.emit('join', { code: v.code, name: `Speler ${i}` }, (x) => (x.error && errors++, res())))));
  const at = (x) => JSON.stringify([x?.phase, x?.round, x?.q]);
  while (Date.now() < stop) {
    if (v.phase === 'end') await h('finish');
    if (v.phase === 'open') {
      // iedereen typt een paar keer en stuurt binnen ±4 s in (zoals echte spelers, niet allemaal tegelijk)
      await Promise.all(players.map(async (p) => {
        await w(Math.random() * 4000);
        for (let k = 1; k <= 3; k++) p.s.emit('draft', { title: 'Tit'.slice(0, k), artist: 'x' }), await w(150);
        p.s.emit('answer', { title: 'Take on me', artist: 'a-ha', year: 1985 });
      }));
    } else await w(1500);
    const t = Date.now();
    await h('next');
    const want = at(v);
    while (players.some((p) => at(p.v) !== want) && Date.now() - t < 10_000) await w(10);
    lat.push(Date.now() - t);
  }
  host.close();
  players.forEach((p) => p.s.close());
}

const cpu = () => PID && readFileSync(`/proc/${PID}/stat`, 'utf8').split(' ').slice(13, 15).reduce((a, b) => a + Number(b), 0) / 100;
const rss = () => PID && Number(readFileSync(`/proc/${PID}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) / 1024;
const c0 = cpu(), t0 = Date.now();
let maxRss = rss() || 0;
const tick = setInterval(() => (maxRss = Math.max(maxRss, rss() || 0)), 500);
await Promise.all(Array.from({ length: Number(ROOMS) }, (_, n) => room(n).catch((e) => (errors++, console.error(e.message)))));
clearInterval(tick);
lat.sort((a, b) => a - b);
const secs = (Date.now() - t0) / 1000;
console.log(`${ROOMS} kamers × ${PLAYERS} spelers (${sockets} verbindingen), ${lat.length} stappen in ${secs.toFixed(0)} s`);
console.log(`vertraging host → alle telefoons: mediaan ${lat[lat.length >> 1]} ms, p95 ${lat[Math.floor(lat.length * 0.95)]} ms, max ${lat.at(-1)} ms`);
if (PID) console.log(`server: CPU ${(((cpu() - c0) / secs) * 100).toFixed(0)}% van één kern, geheugen max ${maxRss.toFixed(0)} MB`);
console.log(`fouten ${errors}, onverwacht verbroken ${disconnects}`);
process.exit(0);
