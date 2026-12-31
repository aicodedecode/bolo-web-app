# TinyASR WebAssembly engine

`tinyasr.wasm` and `tinyasr-relaxed.wasm` are the single-threaded WebAssembly builds of
[tinyasr](https://github.com/dkaraush/tinyasr) (`web/` in that repo, built by its `web/build.sh`), Apache-2.0 (see `LICENSE`).
Bolo calls their C API (`include/tinyasr.h`) directly from `js/asr/tinyasr-core.js` inside a Web Worker.

Language models (`*.tzf.gz`), Silero VAD and `tinypar` are downloaded on demand from
https://huggingface.co/TelegramMessenger/TinyASR and kept in the browser's Cache API.

To rebuild the engine yourself: `bash scripts/build_tinyasr_wasm.sh` (needs Rust with the wasm32 target).
