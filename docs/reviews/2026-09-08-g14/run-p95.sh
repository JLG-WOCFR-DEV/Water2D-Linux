#!/bin/bash
set -uo pipefail
export PATH="/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin:$PATH"
CHROME="/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
BASE="${1:-http://127.0.0.1:4178}"
ROOT="docs/reviews/2026-09-08-g14/p95"
# Les deux profils C3 doivent tourner même si le premier sort rouge.
# Ne pas changer les seuils (33,3 / 16,7). Ne pas relancer pour « rattraper » un FAIL.
ec=0
node scripts/quality-qualification.mjs \
  --base "$BASE" \
  --chromium "$CHROME" \
  --output "$ROOT/fluidite-30" \
  --quality low --fps 30 --renderer hybrid \
  --repeats 3 --seconds 60 || ec=$?
node scripts/quality-qualification.mjs \
  --base "$BASE" \
  --chromium "$CHROME" \
  --output "$ROOT/equilibre-60" \
  --quality med --fps 60 --renderer hybrid \
  --repeats 3 --seconds 60 || ec=$?
exit "$ec"
