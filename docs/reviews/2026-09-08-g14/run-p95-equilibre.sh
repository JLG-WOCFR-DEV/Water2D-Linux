#!/bin/bash
set -euo pipefail
export PATH="/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin:$PATH"
CHROME="/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
BASE="${1:-http://127.0.0.1:4178}"
node scripts/quality-qualification.mjs \
  --base "$BASE" \
  --chromium "$CHROME" \
  --output docs/reviews/2026-09-08-g14/p95/equilibre-60 \
  --quality med --fps 60 --renderer hybrid \
  --repeats 3 --seconds 60
