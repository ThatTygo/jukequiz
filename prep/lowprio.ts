// Zware hulpprocessen (ffmpeg, quiz maken, Claude) met lagere CPU-prioriteit, en bij geheugentekort als eerste weg:
// dan stopt hooguit die taak, niet de quiz of de VPS. Met exec blijft het hetzelfde proces (kill werkt gewoon).
export function lowPriority(cmd: string, args: string[]): [string, string[]] {
  if (process.platform !== 'linux') return [cmd, args];
  return ['sh', ['-c', 'echo 900 > /proc/self/oom_score_adj 2>/dev/null; exec nice -n 10 "$0" "$@"', cmd, ...args]];
}
