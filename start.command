#!/bin/zsh
# Double-click launcher for the BodyParts3D Shoulder & Nerve Anatomy Explorer.
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
PORT=8765
while lsof -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; do
  PORT=$((PORT + 1))
done
echo "Starting Shoulder & Nerve 3D Explorer at http://127.0.0.1:$PORT/"
(sleep 1 && open "http://127.0.0.1:$PORT/") &
exec /usr/bin/python3 -m http.server "$PORT" --bind 127.0.0.1
