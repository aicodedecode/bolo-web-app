# Bolo — Agent Handoff & Documentation

**Bolo** (*"speak"* in Hindi) is a free, open-source, offline-first voice app built as a static site (plain HTML, CSS, ES modules — no build step).

## Core Tools
1. **Voice to Note:** Live dictation, audio/video file upload, 5 note modes (`Clean note`, `Key points`, `To-do list`, `Email`, `Journal`), rewrite into another mode, inline editing, copy, `.md` export, audio playback, personal dictionary, and custom writing rules.
2. **Ask your Notes:** Local Unicode-aware BM25 search across notes and journal entries (handles English, Hindi, Tamil, Bengali, Telugu, Arabic, CJK), with inline `[1][2]` citations by typing or voice.
3. **Voice Journal:** Daily prompt, mood selection, tags, 7-day mood strip, streak counter, and weekly reflection.

## Run Locally
```bash
python3 -m http.server 8080
```
Open `http://localhost:8080` in Chrome or Edge.

## Architecture
- `index.html` — App shell, sidebar, mobile bottom nav
- `sw.js` — Injects COOP/COEP headers for WASM threads + caches app shell
- `css/app.css` — Paper theme, dark mode, single red accent for recording
- `js/app.js` — Router (`#/notes`, `#/ask`, `#/journal`, `#/settings`), recorder, waveform, views
- `js/db.js` — IndexedDB (`entries` and `audio` stores), JSON export/import, wipe
- `js/search.js` — Unicode BM25 search engine
- `js/cleanup.js` — Deterministic filler cleanup, personal dictionary, rule-based formatting
- `js/prompts.js` — Prompts for 5 note modes, daily journal prompts, cited Ask, weekly reflection
- `js/llm.js` — Pluggable AI layer (`off`, `webllm` Qwen2.5 1.5B, or OpenAI-compatible/Ollama)
- `js/asr/packs.js` — 30 TinyASR languages mapped to the real Hugging Face model files, cached via Cache API
- `js/asr/threads.js` — `crossOriginIsolated` + thread detection
- `js/asr/helper.js` — Audio decoding to 16 kHz mono PCM, duration formatter, MIME picker
- `js/asr/tinyasr-core.js` — JS binding over the TinyASR WebAssembly C API (live sessions + file transcription)
- `js/asr/worker.js` — Web Worker that runs TinyASR off the main thread
- `js/asr/engine.js` — Offline TinyASR live dictation (AudioWorklet → 16 kHz → worker) once a language model is downloaded; Web Speech API fallback otherwise
- `vendor/tinyasr/` — bundled TinyASR WebAssembly engine (Apache-2.0)
- `.github/workflows/pages.yml` — Static GitHub Pages deploy workflow
- `DESIGN.md` — Theme tokens and antislop guidelines

## Next Steps (in order)
1. Smoke test locally with `python3 -m http.server 8080` (mic flow, IndexedDB persistence, BM25 Hindi/English queries, WebLLM under COEP).
2. Drop compiled `tinyasr.js` / `tinyasr.wasm` into `vendor/tinyasr/` (from `https://github.com/dkaraush/tinyasr`) and verify Hugging Face `.tzf.gz` pack decompression.
3. Add auto language detection with `tinylid` (3.9 MB).
4. Add PWA `manifest.json` + icons for installable offline shell.
5. Move WebLLM into a dedicated Web Worker and add local embeddings for hybrid search.
6. Add custom modes and voice shortcuts.
7. Build Chrome extension variant for dictating into any website.
8. Add journal passcode lock and mood trend charts.
9. Package desktop app via Tauri v2.
10. Add landing page, Privacy Policy, and Terms (use Cloudflare Pages instead of GitHub Pages if monetizing).

## Known Risks & Notes
- **Background chatter:** TinyASR can drop words or return empty text when multiple voices talk in the background.
- **Numbers:** Verify numeric formatting in raw transcripts.
- **Hosting:** GitHub Pages disallows commercial SaaS; deploy to Cloudflare Pages if you charge.
- **License note:** Verify current license on `TelegramMessenger/TinyASR` (Apache-2.0 as of Dec 29, 2026) before commercial distribution.
