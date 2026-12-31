# TinyASR WASM Binaries

This sandbox has no internet access, so compiled WASM binaries are not bundled in the zip.

## Quick Build (1 command on your computer)
With `git`, `cmake`, and Emscripten (`emsdk`) installed:

```bash
bash scripts/build_tinyasr_wasm.sh
```

This builds and copies:
- `vendor/tinyasr/tinyasr.js` (ES module exporting `createTinyASR({ modelBytes, threads, keywords })` or default factory)
- `vendor/tinyasr/tinyasr.wasm` (compiled WASM binary from `https://github.com/dkaraush/tinyasr`)

## Automatic Behavior
- **With WASM present + language pack cached:** Bolo decompresses `.tzf.gz` locally with `DecompressionStream('gzip')` inside a Web Worker and runs 100% offline speech recognition.
- **Without WASM present:** Bolo automatically falls back to the browser's built-in Web Speech API (`SpeechRecognition`) so live dictation still works immediately in Chrome/Edge.
