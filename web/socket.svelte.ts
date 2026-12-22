import { io, type Socket } from 'socket.io-client';
import { onDestroy } from 'svelte';
import type { View } from '../shared/types.ts';

export function connect(auth: Record<string, string>) {
  const socket: Socket = io({ auth });
  const store = $state<{ view?: View; connected: boolean; fatal?: string }>({ connected: false });
  socket.on('connect', () => (store.connected = true));
  socket.on('disconnect', () => (store.connected = false));
  socket.on('state', (v: View) => (store.view = v));
  socket.on('fatal', (msg: string) => (store.fatal = msg));
  onDestroy(() => socket.disconnect()); // ander scherm gekozen: verbinding sluiten
  return { socket, store };
}
