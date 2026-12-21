#!/usr/bin/env bash
# Install from the application directory of a reviewed release on a dedicated Linux VPS.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ "$(uname -s)" != Linux ]]; then echo "Installation réservée au VPS Linux." >&2; exit 1; fi
docker compose version >/dev/null
command -v openssl >/dev/null
if [[ ! -e .env.kvm ]]; then
  ( set -o noclobber; printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" > .env.kvm )
fi
unset POSTGRES_PASSWORD
compose=(docker compose --env-file .env.kvm -f compose.yaml -f deploy/compose.kvm.yaml)
if [[ -n "${PARTICIPANT_HOST:-}" ]]; then
  [[ "$PARTICIPANT_HOST" =~ ^([a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$ ]] || { echo "Nom DNS attendu." >&2; exit 1; }
  compose+=(--profile https)
fi
"${compose[@]}" config --quiet
# Sequential builds and model downloads keep the initial memory peak down.
"${compose[@]}" build app
"${compose[@]}" build whisper
"${compose[@]}" up -d --wait --wait-timeout 240
"${compose[@]}" exec -T ollama ollama pull qwen3.5:4b
"${compose[@]}" exec -T ollama ollama pull qwen3-embedding:0.6b
"${compose[@]}" exec -T app node - < deploy/check.cjs
