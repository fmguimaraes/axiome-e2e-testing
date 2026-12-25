#!/bin/bash
# AXI-3194 (FR130) throwaway-stack front-end: npm ci into this project's own volume, then Vite.
set -euo pipefail
cd /app
if [ ! -x node_modules/.bin/vite ]; then
  echo "[frontend] npm ci"
  npm ci --no-audit --no-fund
fi
exec npx vite --host 0.0.0.0 --port 5173 --strictPort
