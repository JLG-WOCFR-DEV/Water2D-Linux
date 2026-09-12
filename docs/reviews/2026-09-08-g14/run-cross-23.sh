#!/bin/bash
# Rejeu G14 des cross 2 et 3 : Jean n’avait pas vite lors de la suite initiale.
set -uo pipefail
export PATH="/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin:$PATH"
CHROME="/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
OUT="docs/reviews/2026-09-08-g14/qualification/apple"
JEAN="/tmp/jeantimex-fluid"
for budget in 2 3; do
  npm run bench:cross -- \
    --jean-root "$JEAN" --runs 1 --homologated \
    --water-iterations "$budget" --settling-windows 2 --solver-windows 30 \
    --chromium "$CHROME" --headed \
    --output "$OUT/cross-iterations${budget}.json" \
    --screenshots "$OUT/cross-iterations${budget}"
done
