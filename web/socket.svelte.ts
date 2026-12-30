import { io, type Socket } from 'socket.io-client';
import { onDestroy } from 'svelte';
import { applyStyle } from './theme.ts';

/** Terwijl de host een eigen stijl ontwerpt, niet terugspringen naar de opgeslagen stijl. */
let previewing = false;
export const setPreviewing = (on: boolean) => void (previewing = on);
import type { View } from '../shared/types.ts';

/**
 * De stand wordt bij elke update in z'n geheel vervangen, nooit aangepast: daarom $state.raw.
 * Diepe $state zette elke keer het hele object (host: 80+ KB bij 150 spelers) in proxies, 30× trager.
 */
class Store {
  view = $state.raw<View>();
  connected = $state(false);
  fatal = $state<string>();
}

/** auth als functie: wordt bij elke (her)verbinding opnieuw gelezen (bv. speler-ID na aanmelden). */
export function connect(auth: Record<string, string> | (() => Record<string, string>)) {
  const socket: Socket = io({ auth: typeof auth === 'function' ? (cb) => cb(auth()) : auth });
  const store = new Store();
  socket.on('connect', () => (store.connected = true));
  socket.on('disconnect', () => (store.connected = false));
  socket.on('state', (v: View) => ((store.view = v), !previewing && applyStyle(v.style, v.customStyle)));
  socket.on('fatal', (msg: string) => (store.fatal = msg));
  // Server vol of te veel verbindingen vanaf dit netwerk: melding tonen en zelf over een tijdje opnieuw proberen
  // (socket.io probeert het na een weigering door de server niet vanzelf opnieuw).
  socket.on('connect_error', (e) => {
    if (socket.active) return; // gewone netwerkfout: socket.io probeert het zelf opnieuw
    store.fatal = e.message;
    setTimeout(() => socket.connect(), 15_000 + Math.random() * 15_000);
  });
  socket.on('connect', () => store.fatal === undefined || (store.fatal = undefined));
  onDestroy(() => socket.disconnect()); // ander scherm gekozen: verbinding sluiten
  return { socket, store };
}
