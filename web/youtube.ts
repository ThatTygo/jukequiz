import type { Song } from '../shared/types.ts';

let api: Promise<any> | undefined;
const loadApi = () =>
  (api ??= new Promise((resolve) => {
    (window as any).onYouTubeIframeAPIReady = () => resolve((window as any).YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  }));

let active: any; // speler die nu in beeld is (voor de afspeelbalk)

/** Positie van de YouTube-speler, of undefined als er geen is. */
export function ytPosition(): { positionMs: number; durationMs: number; playing: boolean } | undefined {
  if (!active?.getCurrentTime) return;
  return { positionMs: active.getCurrentTime() * 1000, durationMs: (active.getDuration?.() ?? 0) * 1000, playing: active.getPlayerState?.() === 1 };
}

/** Svelte-attachment: YouTube-speler met foutmelding (bv. "mag niet ingesloten worden"). */
export const youtubePlayer = (song: Song, onError: (code: number) => void) => (node: HTMLElement) => {
  let player: any;
  let gone = false;
  loadApi().then((YT) => {
    if (gone) return;
    player = new YT.Player(node, {
      width: 640,
      height: 360,
      videoId: song.youtubeId,
      playerVars: {
        autoplay: 1,
        controls: 0,
        start: Math.floor(song.startMs / 1000),
        end: Math.floor((song.startMs + song.durationMs) / 1000),
      },
      events: { onError: (e: { data: number }) => onError(e.data) },
    });
    active = player;
  });
  return () => {
    gone = true;
    if (active === player) active = undefined;
    player?.destroy?.();
  };
};
