<div align="center">

# Bolo

**Speak. Bolo writes it up. Private, offline-first voice notes in your browser.**

*Bolo means "speak" in Hindi.*

[![Live app](https://img.shields.io/badge/Live%20app-open-F0442C.svg)](https://aicodedecode.github.io/bolo-web-app/)
[![Deploy](https://github.com/aicodedecode/bolo-web-app/actions/workflows/pages.yml/badge.svg)](https://github.com/aicodedecode/bolo-web-app/actions/workflows/pages.yml)
[![Sponsor](https://img.shields.io/badge/%E2%99%A5-Sponsor-ea4aaa.svg)](https://github.com/sponsors/aicodedecode)
![Version](https://img.shields.io/badge/version-1.0-111113.svg)
![No build step](https://img.shields.io/badge/build-none-1F9D61.svg)

**[▶ Open Bolo](https://aicodedecode.github.io/bolo-web-app/)** ·
**[Landing page](https://aicodedecode.github.io/bolo-web-app/landing.html)** ·
**[♥ Sponsor](https://github.com/sponsors/aicodedecode)** ·
**[Report a bug](https://github.com/aicodedecode/bolo-web-app/issues)**

<img src="docs/screenshots/recording.jpg" alt="Bolo recording offline on a phone" width="300" />

</div>

---

## What it does

Tap the mic, talk, and Bolo turns your words into a clean note, key points, a to-do list, an email or a journal entry. Everything stays on your device.

- **Voice to Note**: live dictation, audio and video file upload, five note modes plus your own custom modes, one-tap rewrite into another mode, inline editing, tick-off to-do lists, copy, `.md` export and audio playback.
- **Offline speech in 30 languages**: on-device [TinyASR](https://github.com/dkaraush/tinyasr) WebAssembly engine. Download a language model once (about 30 to 40 MB) and dictation works with no internet. Without it, Bolo falls back to your browser's speech recognition.
- **Ask your notes**: type or speak a question and get an answer with clickable `[1][2]` citations from your own notes. Local Unicode BM25 search that handles Indic scripts, Arabic and CJK.
- **Voice journal**: a daily prompt, mood and tags, a 7-day mood strip, streaks, a 14-day mood chart, a weekly reflection and an optional passcode lock.
- **Your rules**: personal dictionary (`heard => spelled`), voice shortcuts, custom writing rules, and optional AI rewriting with WebLLM in the browser or any OpenAI-compatible server such as Ollama or LM Studio.
- **Private by design**: notes and audio live in IndexedDB in your browser. No account, no server, no Bolo backend. With a downloaded language model, speech never leaves your device. Without one, Bolo uses your browser's built-in speech service, which follows the browser vendor's privacy terms. JSON backup and restore included.
- **Modern, mobile-first UI**: light and dark themes, works as an installable-style PWA shell with an offline cache.

## Screenshots

<img src="docs/screenshots/screens.jpg" alt="Notes, Ask, Journal and dark mode on mobile" width="100%" />

<img src="docs/screenshots/desktop.jpg" alt="Bolo on desktop" width="100%" />

## Languages

English · Hindi (Hinglish, English words kept) · Hindi (pure Devanagari) · Marathi · Urdu · Bengali · Gujarati · Punjabi · Odia · Assamese · Tamil · Telugu · Kannada · Malayalam · Spanish · Portuguese · Italian · French · German · Russian · Arabic · Chinese (Simplified) · Japanese · Korean · Turkish · Indonesian · Vietnamese · Persian · Polish · Dutch

Pick a language in **Settings → Speech language** and tap **Download** to go fully offline. Languages that share a model download it only once.

## Run locally

No build step. Plain HTML, CSS and ES modules.

```bash
git clone https://github.com/aicodedecode/bolo-web-app.git
cd bolo-web-app
python3 -m http.server 8080
```

Open `http://localhost:8080` in a recent Chrome, Edge, Firefox or Safari and allow the microphone.

Tests for the pure modules (search, cleanup, prompts, insights) run with `npm test` on Node 18 or newer.

## Deploy

Every push to `main` deploys to GitHub Pages through `.github/workflows/pages.yml` (Settings → Pages → Source: GitHub Actions). Any static host works, for example Cloudflare Pages or Netlify.

## Project structure

| Path | What it is |
|---|---|
| `index.html`, `css/app.css`, `fonts/` | App shell, design system, self-hosted Geist and Instrument Serif |
| `js/app.js` | Router, recorder, waveform and shared entry rendering |
| `js/state.js`, `js/ui.js` | Shared state, settings, PBKDF2 passcode hashing and UI helpers |
| `js/views/` | One module per tab: notes, ask, journal, insights, settings |
| `js/asr/` | TinyASR binding, Web Worker, language packs, Web Speech fallback |
| `js/db.js` | IndexedDB storage, backup and restore |
| `js/search.js` | Unicode BM25 search for Ask |
| `js/cleanup.js`, `js/prompts.js`, `js/llm.js` | Rule-based cleanup, note mode prompts, optional AI layer |
| `vendor/tinyasr/` | Bundled TinyASR WebAssembly engine (Apache-2.0) |
| `sw.js` | Offline cache and cross-origin isolation headers |
| `test/`, `package.json` | Node test runner for the pure modules (`npm test`, Node 18+) |
| `landing.html`, `privacy.html`, `terms.html` | Public pages |
| `DESIGN.md` | Design tokens and component rules |

## Known limits

- Background chatter or several voices at once can make the recogniser drop words.
- Check numbers in raw transcripts.
- GitHub Pages is not meant for paid SaaS. Use Cloudflare Pages or similar if you charge.

## License

MIT for Bolo's own code — see [LICENSE](LICENSE). Bundled engines and fonts keep their own licenses: TinyASR (Apache-2.0), Geist and Instrument Serif (SIL Open Font License).

## Credits

- Speech engine: [TinyASR](https://github.com/dkaraush/tinyasr) by dkaraush, models from [TelegramMessenger/TinyASR](https://huggingface.co/TelegramMessenger/TinyASR) (Apache-2.0).
- Fonts: [Geist](https://vercel.com/font) and [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif) (SIL Open Font License).

## Founder

Built and maintained by **[Abhit Tomar](https://www.linkedin.com/in/abhit-tomar-146a23290)**, founder and developer ([portfolio](https://aicodedecode.github.io/portfolio/)).

| Project | What it is |
|---|---|
| **[museaicodes.com](https://www.museaicodes.com?utm_source=github&utm_medium=readme&utm_campaign=bolo-web-app)** | Independent guide hub for Meta's Muse AI |
| **[Awesome Muse Skills](https://github.com/aicodedecode/awesome-muse-skills)** | Community catalog of portable `SKILL.md` agent skills |
| **[ProfitAI.in](https://profitai.in)** | Practical AI tools for business and creators |
| **[EditPDF](https://editpdf.profitai.in)** | Free in-browser PDF editor, nothing uploaded |
| **[Dayfolio](https://play.google.com/store/apps/details?id=com.profitai.dayfolios)** | Offline-first daily planner and journal app for Android |
| **[FogClear](https://aicodedecode.github.io/fogclear/)** | Real-time on-device fog and low-light camera enhancement |

Follow: [LinkedIn](https://www.linkedin.com/in/abhit-tomar-146a23290) ·
[GitHub @aicodedecode](https://github.com/aicodedecode) ·
[Telegram @museaicode](https://t.me/museaicode) ·
[Instagram @museaicodes](https://www.instagram.com/museaicodes)

## Support & sponsorship

Bolo is free, private and built in the open. If it saves you time, please help keep it going:

- **Sponsor on GitHub**: [github.com/sponsors/aicodedecode](https://github.com/sponsors/aicodedecode), monthly or one-time. Sponsors are credited in this README.
- **Sponsor directly or partner**: email [aiprofit.in@gmail.com](mailto:aiprofit.in@gmail.com).
- **Star and share**: free, and it is how new people find Bolo.

Sponsorship goes to new languages, offline models, testing on real phones and hosting.

**Need help?** Open an [issue](https://github.com/aicodedecode/bolo-web-app/issues) with your phone or browser and what you tapped. See [SUPPORT.md](SUPPORT.md).
