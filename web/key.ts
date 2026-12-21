/** Host-sleutel uit de link (…/#/tv?key=… of …/#/host?key=…). Nodig voor Spotify en de fragmenten. */
export const hostKey = new URLSearchParams(location.hash.split('?')[1] ?? '').get('key') ?? '';
