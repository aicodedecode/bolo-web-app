#!/usr/bin/env bash
set -euo pipefail

# Helper script to fetch and build TinyASR WASM artifacts into vendor/tinyasr/
# Requirements on your local machine: git, cmake, and Emscripten SDK (emsdk).

OUT_DIR="$(cd "$(dirname "$0")/.." && pwd)/vendor/tinyasr"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "[1/4] Checking tools..."
command -v git >/dev/null || { echo "Error: git is required."; exit 1; }
command -v emcc >/dev/null || {
  echo "Error: Emscripten (emcc) not found in PATH."
  echo "Install emsdk: https://emscripten.org/docs/getting_started/downloads.html"
  echo "Then run: source ./emsdk_env.sh"
  exit 1
}

echo "[2/4] Cloning github.com/dkaraush/tinyasr..."
git clone --depth 1 https://github.com/dkaraush/tinyasr.git "$TMP_DIR/tinyasr"

echo "[3/4] Building WebAssembly target..."
cd "$TMP_DIR/tinyasr"
if [ -f "CMakeLists.txt" ]; then
  emcmake cmake -B build-wasm -DCMAKE_BUILD_TYPE=Release
  cmake --build build-wasm -j
else
  echo "Repository layout changed — check README.md inside $TMP_DIR/tinyasr for WASM build steps."
  exit 1
fi

echo "[4/4] Copying built artifacts to $OUT_DIR..."
mkdir -p "$OUT_DIR"
find build-wasm -maxdepth 3 \( -name "*.wasm" -o -name "tinyasr*.js" \) -exec cp {} "$OUT_DIR/" \;

echo "Done! Contents of $OUT_DIR:"
ls -lh "$OUT_DIR"
echo "Now reload Bolo — Settings -> Browser Runtime will show TinyASR WASM as ready."
