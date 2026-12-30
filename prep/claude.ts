import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { lowPriority } from './lowprio.ts';

function run(prompt: string, webSearch: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = ['-p', '--output-format', 'json'];
    if (webSearch) args.push('--allowedTools', 'WebSearch');
    // In een lege map draaien zodat Claude geen projectbestanden meeleest.
    const child = spawn(...lowPriority('claude', args), { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => reject(new Error(`Kan 'claude' niet starten (is Claude Code geïnstalleerd?): ${e.message}`)));
    child.on('close', (code) => {
      let j: any;
      try {
        j = JSON.parse(out);
      } catch {
        if (code === 127) return reject(new Error("Kan 'claude' niet starten (is Claude Code geïnstalleerd?)"));
        return reject(new Error(`claude stopte met code ${code}: ${(err || out).slice(0, 300)}`));
      }
      if (j.is_error) return reject(new Error(`claude: ${j.result}${/log/i.test(j.result) ? " (start 'claude' in een terminal en log in met /login)" : ''}`));
      resolve(String(j.result));
    });
    const timer = setTimeout(() => child.kill(), 10 * 60 * 1000);
    child.on('close', () => clearTimeout(timer));
    child.stdin.end(prompt);
  });
}

/** Haalt het eerste JSON-blok uit het antwoord. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  const end = Math.max(body.lastIndexOf(']'), body.lastIndexOf('}'));
  if (start < 0 || end < start) throw new Error('Geen JSON in antwoord');
  return JSON.parse(body.slice(start, end + 1));
}

/** Vraagt Claude (via Claude Code / je eigen abonnement) om JSON. Eén keer opnieuw bij een fout. */
export async function askClaude<T>(task: string, prompt: string, check: (x: any) => x is T, webSearch = false): Promise<T | undefined> {
  const full = `${prompt}\n\nAntwoord ALLEEN met geldige JSON, zonder uitleg ervoor of erna.`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const json = extractJson(await run(full, webSearch));
      if (check(json)) return json;
      throw new Error('JSON heeft niet de verwachte vorm');
    } catch (e) {
      console.warn(`  ⚠ Claude (${task}) poging ${attempt}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return undefined;
}
