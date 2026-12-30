// Sommige browsers (cookies geblokkeerd, privévenster, in-app browser van WhatsApp/Instagram) gooien een fout bij
// localStorage. Dan valt de hele pagina om. Daarom: als het niet werkt, onthouden we alles alleen in het geheugen.
try {
  localStorage.setItem('mq-test', '1');
  localStorage.removeItem('mq-test');
} catch {
  const m = new Map<string, string>();
  const mem: Storage = {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
  };
  Object.defineProperty(window, 'localStorage', { value: mem, configurable: true });
}
