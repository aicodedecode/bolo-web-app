# -*- coding: utf-8 -*-
import os
R = os.environ.get('BOLO_ROOT', os.getcwd())

EFFECTS_CSS = '''/* Bolo v1.2 FX layer. Level-reactive mic glow, playing-note wave bars and
   border beam, save pop, thinking orbs for Ask. All decorative motion is
   dropped under prefers-reduced-motion (app.css also kills animations there). */

/* --- Mic: amplitude-reactive glow while recording (--mic-level is set by
       the waveform loop each frame) --------------------------------------- */
.mic-btn { --mic-level: 0; }
.recorder.is-recording .mic-core {
  box-shadow:
    0 0 calc(10px + var(--mic-level) * 34px) calc(2px + var(--mic-level) * 10px)
      rgba(240, 68, 44, 0.35);
  transition: box-shadow 90ms linear;
}
.recorder.is-recording .mic-btn .mic-ring { border-color: rgba(240, 68, 44, 0.45); }

/* --- Save: spring pop on the card that was just saved ------------------- */
@keyframes fx-pop {
  0% { transform: scale(0.94) translateY(6px); opacity: 0; }
  60% { transform: scale(1.02) translateY(0); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
}
.entry-card.fx-pop { animation: fx-pop 520ms cubic-bezier(0.34, 1.56, 0.64, 1) both; }

/* --- Ask: thinking orbs while the answer is being built ----------------- */
.fx-orbs { display: flex; gap: 7px; align-items: center; padding: 12px 4px 4px; }
.fx-orbs span {
  width: 9px; height: 9px; border-radius: 50%;
  background: var(--accent); opacity: 0.3;
  animation: fx-orb 1.15s var(--ease, ease) infinite;
}
.fx-orbs span:nth-child(2) { animation-delay: 0.16s; }
.fx-orbs span:nth-child(3) { animation-delay: 0.32s; }
@keyframes fx-orb {
  0%, 100% { opacity: 0.25; transform: translateY(0) scale(0.85); }
  40% { opacity: 1; transform: translateY(-4px) scale(1.1); }
}

/* --- Playback: wave bars + rotating border beam on the playing card ----- */
@property --beam-angle { syntax: "<angle>"; initial-value: 0deg; inherits: false; }
.entry-card { position: relative; }
.entry-card.fx-playing { border-color: transparent; }
.entry-card.fx-playing::before {
  content: "";
  position: absolute; inset: 0;
  border-radius: inherit;
  padding: 1.5px;
  background: conic-gradient(
    from var(--beam-angle),
    transparent 0deg, transparent 250deg,
    var(--accent) 300deg, var(--accent-2, #FF7A45) 330deg, transparent 360deg
  );
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
          mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
          mask-composite: exclude;
  animation: fx-beam 3s linear infinite;
  pointer-events: none;
}
@keyframes fx-beam { to { --beam-angle: 360deg; } }

.fx-bars { display: flex; align-items: flex-end; gap: 3px; height: 22px; margin: 4px 0 8px; }
.fx-bars span {
  flex: 1; min-height: 3px; border-radius: 3px;
  background: var(--accent); opacity: 0.75;
  transform-origin: bottom;
  animation: fx-eq 1s ease-in-out infinite;
}
.fx-bars span:nth-child(2n) { animation-duration: 0.85s; }
.fx-bars span:nth-child(3n) { animation-delay: 0.13s; }
.fx-bars span:nth-child(4n) { animation-duration: 1.1s; animation-delay: 0.05s; }
.fx-bars span:nth-child(5n) { animation-delay: 0.22s; }
@keyframes fx-eq { 0%, 100% { transform: scaleY(0.3); } 50% { transform: scaleY(1); } }

/* --- Gentle lift on hover for entry cards ------------------------------- */
.entry-card:hover { transform: translateY(-2px); }

/* --- Reduced motion: drop the flourish, keep the function --------------- */
@media (prefers-reduced-motion: reduce) {
  .entry-card.fx-playing::before { animation: none; border-left: 2px solid var(--accent); }
  .fx-bars { display: none; }
  .entry-card.fx-pop { animation: none; }
  .fx-orbs span { animation-duration: 2s; }
}
'''

EFFECTS_JS = '''/* Bolo v1.2 FX layer: playback wave bars + playing-card beam, save pop state,
   thinking-orb helper. Loaded once; wires through document-level capture
   listeners so it survives every view re-render. It never touches the audio
   graph, so playback behavior is unchanged. */

let active = null;
let lastSavedId = null;
let popTimer = 0;

function isEntryAudio(el) {
  return el instanceof HTMLAudioElement && el.classList.contains('entry-audio');
}

function startViz(audio) {
  stopViz();
  const card = audio.closest('.entry-card');
  if (!card) return;
  const bars = document.createElement('div');
  bars.className = 'fx-bars';
  bars.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 9; i++) bars.appendChild(document.createElement('span'));
  card.classList.add('fx-playing');
  if (audio.parentElement) audio.parentElement.insertBefore(bars, audio);
  active = { card, bars };
}

function stopViz() {
  if (!active) return;
  active.card.classList.remove('fx-playing');
  active.bars.remove();
  active = null;
}

/* Show three thinking orbs directly after an element while work is running.
   They disappear on the next render, which rebuilds the view. */
export function fxOrbsAfter(selector) {
  const anchor = document.querySelector(selector);
  if (!anchor || !anchor.parentElement) return;
  if (anchor.parentElement.querySelector(':scope > .fx-orbs')) return;
  const orbs = document.createElement('div');
  orbs.className = 'fx-orbs';
  orbs.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) orbs.appendChild(document.createElement('span'));
  anchor.insertAdjacentElement('afterend', orbs);
}

/* Mark a just-saved entry so the next render pops its card in, then forget it
   so later re-renders stay still. */
export function markPop(id) {
  lastSavedId = id;
  clearTimeout(popTimer);
  popTimer = setTimeout(() => { lastSavedId = null; }, 900);
}

export function popClass(id) {
  return id && id === lastSavedId ? ' fx-pop' : '';
}

document.addEventListener('play', (e) => { if (isEntryAudio(e.target)) startViz(e.target); }, true);
document.addEventListener('pause', (e) => { if (isEntryAudio(e.target)) stopViz(); }, true);
document.addEventListener('ended', (e) => { if (e.target instanceof HTMLAudioElement) stopViz(); }, true);
'''

def patch(path, pairs):
    p = os.path.join(R, path)
    s = open(p, encoding='utf-8').read()
    for old, new in pairs:
        assert s.count(old) == 1, f'{path}: anchor not unique ({s.count(old)}): {old[:70]!r}'
        s = s.replace(old, new)
    open(p, 'w', encoding='utf-8').write(s)
    print(f'patched {path}')

open(os.path.join(R, 'css/effects.css'), 'w', encoding='utf-8').write(EFFECTS_CSS)
open(os.path.join(R, 'js/effects.js'), 'w', encoding='utf-8').write(EFFECTS_JS)
print('wrote css/effects.css and js/effects.js')

patch('index.html', [
    ('  <link rel="stylesheet" href="./css/app.css" />',
     '  <link rel="stylesheet" href="./css/app.css" />\n  <link rel="stylesheet" href="./css/effects.css" />'),
    ('<script type="module" src="./js/app.js"></script>',
     '<script type="module" src="./js/effects.js"></script>\n  <script type="module" src="./js/app.js"></script>'),
    ('<span class="brand-badge">v1.0</span>', '<span class="brand-badge">v1.2</span>'),
])

patch('js/app.js', [
    ('/* Bolo v1.1 SPA core', '/* Bolo v1.2 SPA core'),
    ("import { saveEntry, listEntries, deleteEntry, saveAudio, getAudio } from './db.js';",
     "import { saveEntry, listEntries, deleteEntry, saveAudio, getAudio } from './db.js';\nimport { fxOrbsAfter, markPop, popClass } from './effects.js';"),
    ("      const rms = Math.min(1, Math.sqrt(sum / data.length) * 4.5);",
     "      const rms = Math.min(1, Math.sqrt(sum / data.length) * 4.5);\n      const micBtn = document.querySelector('.mic-btn');\n      if (micBtn) micBtn.style.setProperty('--mic-level', rms.toFixed(3));"),
    ('  await saveEntry(entry);', '  await saveEntry(entry);\n  markPop(entry.id);'),
    ('<article class="entry-card" data-id="${escapeHtml(entry.id)}">',
     '<article class="entry-card${popClass(entry.id)}" data-id="${escapeHtml(entry.id)}">'),
    ("  showToast('Formatting note…');",
     "  fxOrbsAfter('#liveTranscript');\n  showToast('Formatting note…');"),
    ("    state.askQuestion = raw;\n    await runAskSearch(raw);",
     "    state.askQuestion = raw;\n    fxOrbsAfter('#liveTranscript');\n    await runAskSearch(raw);"),
])

patch('js/views/notes.js', [
    ("import { startRecording, stopRecording, updateEngineBadge, renderEntryCard, bindEntryActions, render } from '../app.js';",
     "import { startRecording, stopRecording, updateEngineBadge, renderEntryCard, bindEntryActions, render } from '../app.js';\nimport { markPop } from '../effects.js';"),
    ("      await saveAudio(id, file, file.type || 'audio/mpeg');",
     "      markPop(id);\n      await saveAudio(id, file, file.type || 'audio/mpeg');"),
])

patch('js/views/ask.js', [
    ("import { startRecording, stopRecording, runAskSearch, render } from '../app.js';",
     "import { startRecording, stopRecording, runAskSearch, render } from '../app.js';\nimport { fxOrbsAfter } from '../effects.js';"),
    ("    state.askQuestion = q;\n    await runAskSearch(q);",
     "    state.askQuestion = q;\n    fxOrbsAfter('.ask-box');\n    await runAskSearch(q);"),
])

patch('sw.js', [
    ('/* Service Worker for Bolo v1.1', '/* Service Worker for Bolo v1.2'),
    ("const CACHE_NAME = 'bolo-shell-v1.1.0';", "const CACHE_NAME = 'bolo-shell-v1.2.0';"),
    ("  './css/app.css',", "  './css/app.css',\n  './css/effects.css',"),
    ("  './js/app.js',", "  './js/app.js',\n  './js/effects.js',"),
])
print('V1.2 BUILD OK')
