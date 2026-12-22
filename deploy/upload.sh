#!/usr/bin/env bash
# Zet de code, quizzes en mixen op de VPS. Gebruik: deploy/upload.sh gebruiker@mijn-vps
# data/ (spelstatus, Spotify-login, host-sleutel) en .env blijven op de VPS staan.
set -euo pipefail
target="${1:?Gebruik: deploy/upload.sh gebruiker@mijn-vps}"
cd "$(dirname "$0")/.."
rsync -av --delete \
  --exclude node_modules --exclude dist --exclude data --exclude quizzes --exclude .env --exclude .git --exclude .claude \
  ./ "$target:/opt/muziekquiz/"
ssh -t "$target" 'cd /opt/muziekquiz && npm ci --no-audit --no-fund && npx vite build && if systemctl cat muziekquiz >/dev/null 2>&1; then sudo systemctl restart muziekquiz; else echo "(service nog niet geïnstalleerd, zie README)"; fi'
echo "✅ Klaar. Logs: ssh $target journalctl -u muziekquiz -f"
