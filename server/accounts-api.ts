// HTTP-routes voor accounts: aanmelden, inloggen, uitloggen, wachtwoord en beheer (admins).
import express, { type Request, type Response } from 'express';
import * as accounts from './accounts.ts';
import { allow, over } from './limits.ts';
import { giveRoom, keyOf } from './rooms.ts';

const COOKIE = 'jq_sessie';

export function accountRoutes(opts: { ipOf: (req: Request) => string | undefined; secure: boolean }) {
  const r = express.Router();
  r.use(express.json({ limit: '10kb' }));
  // CSRF: alleen JSON. Een andere site kan zonder toestemming (CORS) geen JSON sturen, en het cookie is SameSite=Lax.
  r.use((req, res, next) => (req.method === 'POST' && !req.is('application/json') ? res.status(415).json({ error: 'Alleen JSON' }) : next()));

  const sessionOf = (req: Request) => req.headers.cookie?.match(/(?:^|;\s*)jq_sessie=([0-9a-f]{64})/)?.[1];
  const me = (req: Request) => accounts.bySession(sessionOf(req));
  const setCookie = (res: Response, t: string, maxAge: number) =>
    res.cookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: opts.secure, maxAge, path: '/' });
  const fail = (res: Response, e: unknown, status = 400) => res.status(status).json({ error: e instanceof Error ? e.message : String(e) });
  /** Grens per IP (thuis/lokaal zonder proxy: geen grens). */
  const limited = (req: Request, what: string, max: number, ms: number) => {
    const ip = opts.ipOf(req);
    return !!ip && !allow(`${what}:${ip}`, max, ms);
  };

  r.post('/aanmelden', async (req, res) => {
    if (limited(req, 'aanmelden', 3, 3600_000)) return fail(res, 'Te veel aanmeldingen vanaf dit netwerk. Probeer het over een uur opnieuw.', 429);
    try {
      await accounts.signup(req.body?.email, req.body?.name, req.body?.password);
      res.json({ ok: true });
    } catch (e) {
      fail(res, e);
    }
  });

  r.post('/inloggen', async (req, res) => {
    const ip = opts.ipOf(req);
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    // Raden: per netwerk 10 en per account 20 foute pogingen per 10 minuten.
    if ((ip && over(`inlog:${ip}`, 10)) || over(`inlog:${email}`, 20)) return fail(res, 'Te veel pogingen. Probeer het over 10 minuten opnieuw.', 429);
    try {
      setCookie(res, await accounts.login(email, req.body?.password), 30 * 24 * 3600_000);
      res.json({ ok: true });
    } catch (e) {
      if (ip) allow(`inlog:${ip}`, 10, 10 * 60_000);
      allow(`inlog:${email}`, 20, 10 * 60_000);
      fail(res, e, 401);
    }
  });

  r.post('/uitloggen', (req, res) => {
    accounts.logout(sessionOf(req));
    res.clearCookie(COOKIE, { path: '/' }).json({ ok: true });
  });

  r.get('/ik', (req, res) => {
    const u = me(req);
    if (!u) return res.json({ user: null });
    res.json({ user: { email: u.email, name: u.name, role: u.role, key: keyOf(u.id) } });
  });

  r.post('/wachtwoord', async (req, res) => {
    try {
      if (req.body?.reset) {
        if (limited(req, 'reset', 20, 3600_000)) return fail(res, 'Te veel pogingen', 429);
        await accounts.useReset(req.body.reset, req.body.password);
      } else {
        const u = me(req);
        if (!u) return fail(res, 'Log eerst in', 401);
        await accounts.changePassword(u.id, req.body?.old, req.body?.password);
      }
      res.json({ ok: true });
    } catch (e) {
      fail(res, e);
    }
  });

  // ---------- beheer ----------

  r.use('/beheer', (req, res, next) => (me(req)?.role === 'admin' ? next() : fail(res, 'Alleen voor admins', 403)));
  r.get('/beheer/accounts', (_req, res) => res.json(accounts.listUsers()));
  r.post('/beheer/accounts/:id', (req, res) => {
    const id = Number(req.params.id);
    const self = me(req)!;
    try {
      const u = accounts.byId(id);
      if (!u) throw new Error('Account niet gevonden');
      if (id === self.id && req.body?.action !== 'reset') throw new Error('Je eigen account pas je hier niet aan');
      switch (req.body?.action) {
        case 'approve':
          accounts.setStatus(id, 'active');
          giveRoom(id);
          break;
        case 'reject': accounts.reject(id); break;
        case 'block': accounts.setStatus(id, 'blocked'); break;
        case 'unblock': accounts.setStatus(id, 'active'); giveRoom(id); break;
        case 'admin': accounts.setRole(id, 'admin'); break;
        case 'user': accounts.setRole(id, 'user'); break;
        case 'reset': return res.json({ reset: accounts.createReset(id) });
        default: throw new Error('Onbekende actie');
      }
      res.json({ ok: true });
    } catch (e) {
      fail(res, e);
    }
  });

  return r;
}
