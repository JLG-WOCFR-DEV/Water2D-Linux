#!/bin/sh
set -eu
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/target}"
export RAYON_NUM_THREADS="${RAYON_NUM_THREADS:-1}"
cargo +nightly-2026-10-31 rustc --locked --release --lib --target wasm32-unknown-unknown -- -C link-arg=-zstack-size=8388608
stage=$(mktemp -d web/.pkg-XXXXXX)
trap 'rm -rf "$stage"' EXIT
"${WASM_BINDGEN:-wasm-bindgen}" "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/water_basin.wasm" --target web --no-typescript --out-dir "$stage"
mkdir -p web/pkg
mv "$stage/water_basin_bg.wasm" "$stage/water_basin.js" web/pkg/
