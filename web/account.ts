// Account-API van de server (/api/account/…). Het sessie-cookie is HttpOnly: de browser stuurt het zelf mee.
export type Me = { email: string; name: string; role: 'user' | 'admin'; key?: string };

export async function post<T = { ok: true }>(path: string, body: unknown = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/account/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('Geen verbinding met de server');
  }
  const j = await r.json().catch(() => ({ error: 'Er ging iets mis' }));
  if (!r.ok) throw new Error(j.error ?? 'Er ging iets mis');
  return j;
}

export async function get<T>(path: string): Promise<T> {
  const r = await fetch(`/api/account/${path}`);
  const j = await r.json().catch(() => ({ error: 'Er ging iets mis' }));
  if (!r.ok) throw new Error(j.error ?? 'Er ging iets mis');
  return j;
}

/** Ingelogd account, of null. */
export const me = (): Promise<Me | null> => get<{ user: Me | null }>('ik').then((j) => j.user, () => null);
