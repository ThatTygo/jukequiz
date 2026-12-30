// Taken die lang duren (quiz maken, medley-mixen, Claude): één tegelijk, op volgorde, met voortgang naar de editor.
import { newId } from '../shared/quiz.ts';

export interface Job {
  id: string;
  room: string; // voortgang gaat alleen naar de host van deze kamer
  kind: 'prep' | 'mix' | 'claude';
  title: string;
  state: 'waiting' | 'running' | 'done' | 'error';
  lines: string[];
  error?: string;
  result?: unknown;
}

let emit: (job: Job) => void = () => {};
export const onJob = (fn: (job: Job) => void) => void (emit = fn);

const recent: Job[] = [];
export const jobs = (room: string) => recent.filter((j) => j.room === room);

let chain: Promise<void> = Promise.resolve();

/** Zet een taak in de rij. `fn` krijgt een log-functie; het resultaat komt in `job.result`. */
export function runJob(room: string, kind: Job['kind'], title: string, fn: (log: (line: string) => void) => Promise<unknown>): Job {
  const job: Job = { id: newId(), room, kind, title, state: 'waiting', lines: [] };
  recent.unshift(job);
  recent.splice(50);
  emit(job);
  let last = 0;
  const log = (line: string) => {
    job.lines.push(line);
    if (job.lines.length > 400) job.lines.splice(0, job.lines.length - 400);
    if (Date.now() - last > 300) (last = Date.now()), emit(job); // niet elke regel apart versturen
  };
  chain = chain.then(async () => {
    job.state = 'running';
    emit(job);
    try {
      job.result = await fn(log);
      job.state = 'done';
    } catch (e) {
      job.state = 'error';
      job.error = e instanceof Error ? e.message : String(e);
    }
    emit(job);
  });
  return job;
}
