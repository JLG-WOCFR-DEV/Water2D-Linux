#!/bin/bash
set -euo pipefail
export PATH="/Users/legoussejerome/.nvm/versions/node/v22.23.2/bin:$PATH"
exec npm run bench:gpu-pack -- \
  --family apple \
  --chromium "/Users/legoussejerome/Library/Caches/ms-playwright/chromium-1234/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing" \
  --jean-root /tmp/jeantimex-fluid \
  --output-dir docs/reviews/2026-09-08-g14/qualification/apple
