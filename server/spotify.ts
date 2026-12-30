import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const TOKEN_FILE = 'data/spotify-token.json';
const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ');

interface Token { access_token: string; refresh_token: string; expires_at: number }

const clientId = () => {
  const id = process.env.SPOTIFY_CLIENT_ID;
  if (!id) throw new Error('SPOTIFY_CLIENT_ID ontbreekt in .env (zie .env.example)');
  return id;
};
// Thuis: http://127.0.0.1:3000; op een server: PUBLIC_URL (https, zie README).
export const redirectUri = () => `${process.env.PUBLIC_URL?.replace(/\/$/, '') ?? `http://127.0.0.1:${process.env.PORT ?? 3000}`}/auth/callback`;

/**
 * Lopende logins, per `state` (willekeurig, gaat mee naar Spotify en terug): elke kamer z'n eigen verifier en tokenbestand.
 * Zonder `state` kon een tweede login tegelijk de eerste overschrijven, en kon iemand anders een login "terugsturen" (CSRF).
 */
const logins = new Map<string, { verifier: string; file: string; back: string; at: number }>();

/** `file`: tokenbestand van de kamer; `back`: waar de browser na het inloggen heen gaat. */
export function loginUrl(file = TOKEN_FILE, back = '/#/tv'): string {
  const now = Date.now();
  for (const [k, l] of logins) if (now - l.at > 10 * 60_000 || logins.size > 1000) logins.delete(k);
  const verifier = randomBytes(48).toString('base64url');
  const state = randomBytes(16).toString('base64url');
  logins.set(state, { verifier, file, back, at: now });
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    client_id: clientId(),
    response_type: 'code',
    redirect_uri: redirectUri(),
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  });
  return `https://accounts.spotify.com/authorize?${q}`;
}

async function tokenRequest(file: string, body: Record<string, string>): Promise<void> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...body }),
  });
  if (!res.ok) throw new Error(`Spotify token: ${res.status} ${await res.text()}`);
  const t = await res.json();
  const old = readToken(file);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? old?.refresh_token,
    expires_at: Date.now() + (t.expires_in - 60) * 1000,
  } satisfies Token));
}

/** Terug van Spotify. Geeft terug waar de browser heen moet. */
export async function handleCallback(code: string, state: string): Promise<string> {
  const l = logins.get(state);
  if (!l) throw new Error('Inloggen verlopen of niet hier gestart: probeer opnieuw via het host-paneel');
  logins.delete(state);
  await tokenRequest(l.file, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: l.verifier });
  return l.back;
}

function readToken(file = TOKEN_FILE): Token | undefined {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
}

export const hasLogin = (file = TOKEN_FILE) => !!readToken(file);

export async function accessToken(file = TOKEN_FILE): Promise<string> {
  let t = readToken(file);
  if (!t) throw new Error('Nog niet ingelogd bij Spotify: open http://127.0.0.1:3000/auth/login');
  if (Date.now() > t.expires_at) {
    await tokenRequest(file, { grant_type: 'refresh_token', refresh_token: t.refresh_token });
    t = readToken(file)!;
  }
  return t.access_token;
}

/** GET/PUT naar de Web API. Wacht en probeert opnieuw bij rate limit (429). */
export async function api(path: string, init: RequestInit = {}): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(path.startsWith('http') ? path : `https://api.spotify.com/v1${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json', ...init.headers },
    });
    if (res.status === 429 && attempt < 3) {
      await new Promise((r) => setTimeout(r, (Number(res.headers.get('Retry-After')) || 2) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Spotify ${path}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : res.json().catch(() => null);
  }
}
