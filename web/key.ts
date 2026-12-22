/** Host-sleutel uit de link (…/#/tv?key=…), of onthouden na het koppelen van een extern tv-scherm. Nodig voor Spotify en de fragmenten. */
const STORE = 'muziekquiz-tv-key';
export const hostKey = new URLSearchParams(location.hash.split('?')[1] ?? '').get('key') ?? localStorage.getItem(STORE) ?? '';
export const rememberKey = (key: string) => localStorage.setItem(STORE, key);
export const forgetKey = () => localStorage.removeItem(STORE);

/** Host-sleutel voor de startpagina (hosten/bewerken): onthouden zodra een host- of editorpagina hem goed gebruikt. */
const HOST_STORE = 'muziekquiz-host-key';
export const savedHostKey = () => localStorage.getItem(HOST_STORE) ?? '';
export const saveHostKey = (key: string) => (key ? localStorage.setItem(HOST_STORE, key) : localStorage.removeItem(HOST_STORE));
