#!/usr/bin/env bash
# Rebuild vendor/tinyasr/tinyasr*.wasm from source. Needs git and Rust (rustup target add wasm32-unknown-unknown).
set -euo pipefail
OUT="$(cd "$(dirname "$0")/.." && pwd)/vendor/tinyasr"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
git clone --depth 1 https://github.com/dkaraush/tinyasr.git "$TMP/tinyasr"
cd "$TMP/tinyasr/web/wasm"
export CARGO_PROFILE_RELEASE_TRIM_PATHS=all
RUSTFLAGS="-C target-feature=+simd128" cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/tinyasr_web.wasm "$OUT/tinyasr.wasm"
RUSTFLAGS="-C target-feature=+simd128,+relaxed-simd" cargo build --release --target wasm32-unknown-unknown --target-dir target/relaxed
cp target/relaxed/wasm32-unknown-unknown/release/tinyasr_web.wasm "$OUT/tinyasr-relaxed.wasm"
cp "$TMP/tinyasr/LICENSE" "$OUT/LICENSE"
ls -lh "$OUT"
