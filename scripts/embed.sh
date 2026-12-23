#!/bin/sh
# Starts and stops local embeddings with the native Ollama app (it uses the Mac's GPU; Docker cannot).
# Usage: scripts/embed.sh up | down
set -e
MODEL=nomic-embed-text
URL=http://127.0.0.1:11434
LOG="${TMPDIR:-/tmp}/grumble-ollama.log"
APP=/Applications/Ollama.app/Contents/Resources/ollama
BIN=$(command -v ollama || echo "$APP")

case "$1" in
  up)
    [ -x "$BIN" ] || { echo "Ollama not found. Install it from https://ollama.com/download"; exit 1; }
    if ! curl -sf -m 2 "$URL/api/version" >/dev/null; then
      OLLAMA_HOST=127.0.0.1:11434 nohup "$BIN" serve >"$LOG" 2>&1 &
      tries=0
      until curl -sf -m 2 "$URL/api/version" >/dev/null; do
        tries=$((tries + 1))
        [ "$tries" -lt 60 ] || { echo "Ollama did not start. Log: $LOG"; exit 1; }
        sleep 0.5
      done
    fi
    # Only downloads the model the first time.
    "$BIN" show "$MODEL" >/dev/null 2>&1 || "$BIN" pull "$MODEL"
    echo "Ollama is up at $URL with $MODEL."
    ;;
  down)
    pkill -f "ollama serve" || true
    echo "Ollama stopped."
    ;;
  *)
    echo "Usage: $0 up | down"
    exit 1
    ;;
esac
