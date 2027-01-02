import os, pathlib, sys

root = pathlib.Path(os.environ.get('BOLO_ROOT', '.'))
ok = []
def patch(rel, old, new, count=1):
    p = root / rel
    s = p.read_text()
    n = s.count(old)
    if n < count:
        print(f'ANCHOR FAIL {rel}: found {n}, need {count}')
        print('---'); print(old[:200]); print('---')
        sys.exit(1)
    s = s.replace(old, new)
    p.write_text(s)
    ok.append(rel)

# ---------- js/effects.js: pointer origin, genie pour, shake, tick ----------
patch('js/effects.js', '''/* Roll a value into place when it changes (odometer feel). */''',
'''/* ---- v1.2.9: dialogs grow from their button, genie pour, shake, tick ---- */

function fxReduced() {
  return document.documentElement.classList.contains('fx-reduce')
    || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/* Track the last pointer press so dialogs can grow out of the control that
   opened them. Cheap: stores two numbers per press. */
let lastPoint = null;
document.addEventListener('pointerdown', (e) => { lastPoint = { x: e.clientX, y: e.clientY }; }, true);

export function fxGrowFrom(card) {
  if (!card || fxReduced()) return;
  const r = card.getBoundingClientRect();
  let ox = 50, oy = 40;
  if (lastPoint && r.width > 0 && r.height > 0) {
    ox = Math.min(94, Math.max(6, ((lastPoint.x - r.left) / r.width) * 100));
    oy = Math.min(94, Math.max(6, ((lastPoint.y - r.top) / r.height) * 100));
  }
  card.style.setProperty('--fx-ox', ox + '%');
  card.style.setProperty('--fx-oy', oy + '%');
  card.classList.remove('fx-grow');
  void card.offsetWidth;
  card.classList.add('fx-grow');
}

/* Genie pour: clone the card into thinning strips that funnel off the bottom
   edge, macOS-dock style. Purely visual; the caller removes the real card. */
export function fxGenieOut(card) {
  if (!card || fxReduced()) return;
  const r = card.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const host = document.createElement('div');
  host.className = 'fx-genie-host';
  host.setAttribute('aria-hidden', 'true');
  const strips = 5;
  const fall = Math.max(120, window.innerHeight - r.top + 24);
  for (let i = 0; i < strips; i++) {
    const strip = card.cloneNode(true);
    strip.classList.add('fx-genie-strip');
    strip.classList.remove('fx-pop', 'fx-stagger', 'fx-playing', 'fx-swipe-arm');
    strip.removeAttribute('style');
    strip.style.top = r.top + 'px';
    strip.style.left = r.left + 'px';
    strip.style.width = r.width + 'px';
    strip.style.height = r.height + 'px';
    strip.style.clipPath = 'inset(' + (i / strips) * 100 + '% -8% ' + (100 - ((i + 1) / strips) * 100) + '% -8%)';
    strip.style.setProperty('--fy', fall + 'px');
    strip.style.animationDelay = (i * 40) + 'ms';
    host.appendChild(strip);
  }
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 950);
}

/* Horizontal shake for an invalid field. */
export function fxShake(el) {
  if (!el || fxReduced()) return;
  el.classList.remove('fx-shake');
  void el.offsetWidth;
  el.classList.add('fx-shake');
}

/* Swap a button's label for a drawn tick, then restore it. */
export function fxDoneTick(btn) {
  if (!btn || btn.dataset.fxBusy || fxReduced()) return;
  btn.dataset.fxBusy = '1';
  const prev = btn.textContent;
  btn.innerHTML = '<svg class="fx-tick-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Saved';
  setTimeout(() => { btn.textContent = prev; delete btn.dataset.fxBusy; }, 1700);
}

/* Roll a value into place when it changes (odometer feel). */''')

# ---------- js/app.js ----------
patch('js/app.js', "import { fxOrbsAfter, markPop, popClass, rollText } from './effects.js';",
"import { fxOrbsAfter, markPop, popClass, rollText, fxGenieOut } from './effects.js';")

patch('js/app.js', '''    <article class="entry-card${popClass(entry.id)}" data-id="${escapeHtml(entry.id)}">
      <div class="entry-meta">''',
'''    <article class="entry-card${popClass(entry.id)}" data-id="${escapeHtml(entry.id)}">
      <div class="fx-swipe-zone" aria-hidden="true">${ICONS.trash}</div>
      <div class="entry-meta">''')

old_del = '''    card.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
      const entries = await listEntries();
      const backupEntry = entries.find((x) => x.id === id);
      const backupAudio = backupEntry?.hasAudio ? await getAudio(id) : null;
      const staleUrl = state.activeAudioUrls.get(id);
      if (staleUrl) {
        URL.revokeObjectURL(staleUrl);
        state.activeAudioUrls.delete(id);
      }
      await deleteEntry(id);
      render();
      if (backupEntry) {
        showToast('Entry deleted.', {
          actionLabel: 'Undo',
          duration: 5500,
          onAction: async () => {
            await saveEntry(backupEntry);
            if (backupAudio?.blob) {
              await saveAudio(id, backupAudio.blob, backupAudio.mimeType);
            }
            showToast('Entry restored.');
            render();
          }
        });
      }
    });'''

new_del = '''    const doDelete = async () => {
      fxGenieOut(card);
      const entries = await listEntries();
      const backupEntry = entries.find((x) => x.id === id);
      const backupAudio = backupEntry?.hasAudio ? await getAudio(id) : null;
      const staleUrl = state.activeAudioUrls.get(id);
      if (staleUrl) {
        URL.revokeObjectURL(staleUrl);
        state.activeAudioUrls.delete(id);
      }
      await deleteEntry(id);
      render();
      if (backupEntry) {
        showToast('Entry deleted.', {
          actionLabel: 'Undo',
          duration: 5500,
          onAction: async () => {
            await saveEntry(backupEntry);
            if (backupAudio?.blob) {
              await saveAudio(id, backupAudio.blob, backupAudio.mimeType);
            }
            showToast('Entry restored.');
            render();
          }
        });
      }
    };

    card.querySelector('[data-action="delete"]')?.addEventListener('click', doDelete);

    /* Swipe left to delete: reveal the danger strip, spring back under the
       threshold, run the same delete flow (with its undo toast) past it. */
    const interactiveSel = 'button, a, input, select, textarea, audio, [contenteditable="true"]';
    let swipeX0 = 0, swipeY0 = 0, swipeDx = 0, swiping = false, swipeHoriz = false;
    card.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest(interactiveSel)) return;
      swipeX0 = e.clientX; swipeY0 = e.clientY; swipeDx = 0; swiping = true; swipeHoriz = false;
      card.classList.add('fx-swiping');
    });
    card.addEventListener('pointermove', (e) => {
      if (!swiping) return;
      const mx = e.clientX - swipeX0, my = e.clientY - swipeY0;
      if (!swipeHoriz) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        swipeHoriz = Math.abs(mx) > Math.abs(my) * 1.3;
        if (!swipeHoriz) { swiping = false; card.classList.remove('fx-swiping'); return; }
        try { card.setPointerCapture(e.pointerId); } catch (err) { /* capture is best-effort */ }
      }
      swipeDx = Math.min(0, Math.max(-84, mx));
      card.style.transform = 'translateX(' + swipeDx + 'px)';
      card.classList.toggle('fx-swipe-arm', swipeDx < -52);
    });
    const endSwipe = () => {
      if (!swiping) return;
      swiping = false;
      card.classList.remove('fx-swiping', 'fx-swipe-arm');
      card.style.transform = '';
      if (swipeDx <= -64) { swipeDx = 0; doDelete(); }
    };
    card.addEventListener('pointerup', endSwipe);
    card.addEventListener('pointercancel', endSwipe);'''

patch('js/app.js', old_del, new_del)

patch('js/app.js', '''window.addEventListener('hashchange', () => {
  state.route = parseRoute();
  window.scrollTo(0, 0);
  render();
});''',
'''window.addEventListener('hashchange', () => {
  const next = parseRoute();
  if (next === state.route) { render(); return; }
  const mainEl = document.getElementById('appMain');
  const fxOff = document.documentElement.classList.contains('fx-reduce')
    || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    || !mainEl || mainEl.dataset.arcPending;
  if (fxOff) { state.route = next; window.scrollTo(0, 0); render(); return; }
  mainEl.dataset.arcPending = '1';
  mainEl.classList.add('fx-arc-out');
  setTimeout(() => {
    state.route = next;
    window.scrollTo(0, 0);
    render();
    mainEl.classList.remove('fx-arc-out');
    mainEl.classList.add('fx-arc-in');
    delete mainEl.dataset.arcPending;
    setTimeout(() => mainEl.classList.remove('fx-arc-in'), 380);
  }, 170);
});''')

patch('js/app.js', "  state.askAnswer = await answerQuestion(question, results, state.settings, (m) => showToast(m), confirmModelDownload);",
"  state.askAnswer = await answerQuestion(question, results, state.settings, (m) => showToast(m), confirmModelDownload);\n  state.askGlow = true;")

# ---------- js/views/ask.js ----------
patch('js/views/ask.js', '''    ${state.askAnswer ? `
      <section class="card">
        <h2 class="card-title">Answer</h2>''',
'''    ${state.askAnswer ? `
      <section class="card${state.askGlow ? ' fx-edge' : ''}">
        <h2 class="card-title">Answer</h2>''')

patch('js/views/ask.js', '''    else startRecording(() => {}, 'ask');
  });
}
export { renderAskView };''',
'''    else startRecording(() => {}, 'ask');
  });
  state.askGlow = false;
}
export { renderAskView };''')

# ---------- js/ui.js: dialogs grow from their button ----------
patch('js/ui.js', "import { formatDuration } from './asr/helper.js';",
"import { formatDuration } from './asr/helper.js';\nimport { fxGrowFrom } from './effects.js';")

patch('js/ui.js', '''  backdrop.hidden = false;
  cancel.focus();''',
'''  backdrop.hidden = false;
  fxGrowFrom(backdrop.querySelector('.modal-card'));
  cancel.focus();''', count=2)

# ---------- js/views/settings.js ----------
patch('js/views/settings.js', "import { escapeHtml, showToast, openConfirmModal } from '../ui.js';",
"import { escapeHtml, showToast, openConfirmModal } from '../ui.js';\nimport { fxShake, fxDoneTick } from '../effects.js';")

patch('js/views/settings.js', '''  document.getElementById('saveSettingsBtn')?.addEventListener('click', () => {
    saveSettings({''',
'''  document.getElementById('saveSettingsBtn')?.addEventListener('click', () => {
    const urlInput = document.getElementById('openaiUrl');
    const urlVal = urlInput.value.trim();
    if (document.getElementById('aiProvider').value === 'openai' && urlVal && !/^https?:\\/\\//i.test(urlVal)) {
      fxShake(urlInput);
      showToast('Server Base URL must start with http:// or https://.');
      return;
    }
    saveSettings({''')

patch('js/views/settings.js', "    showToast('Settings saved.');",
'''    fxDoneTick(document.getElementById('saveSettingsBtn'));
    showToast('Settings saved.');''')

patch('js/views/settings.js', "    if (!label || !prompt) return showToast('Enter both a mode name and prompt.');",
'''    if (!label || !prompt) {
      fxShake(document.getElementById('newModeLabel'));
      fxShake(document.getElementById('newModePrompt'));
      return showToast('Enter both a mode name and prompt.');
    }''')

# ---------- css/effects.css ----------
patch('css/effects.css', '''
@media (prefers-reduced-motion: reduce) {
  .entry-card.fx-stagger, .fx-roll,
  .entry-card.fx-pop .entry-body, .entry-card.fx-pop .todo-list,
  .todo-row input[type="checkbox"], .mic-ic, .stats-grid .stat-box {
    animation: none; transition: none;
  }
}''',
'''
@media (prefers-reduced-motion: reduce) {
  .entry-card.fx-stagger, .fx-roll,
  .entry-card.fx-pop .entry-body, .entry-card.fx-pop .todo-list,
  .todo-row input[type="checkbox"], .mic-ic, .stats-grid .stat-box {
    animation: none; transition: none;
  }
}

/* --- v1.2.9 full craft pass ------------------------------------------------ */

/* Genie pour: a deleted entry funnels off the bottom edge in thinning strips. */
.fx-genie-host { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 70; }
.fx-genie-strip {
  position: fixed; margin: 0; pointer-events: none;
  animation: fx-genie 520ms cubic-bezier(0.5, 0, 0.75, 0.4) both;
  will-change: transform, opacity;
}
@keyframes fx-genie {
  0% { transform: translateY(0) scale(1, 1); opacity: 1; filter: blur(0); }
  55% { transform: translateY(calc(var(--fy, 60vh) * 0.55)) scale(0.7, 1.06) skewX(-3deg); opacity: 1; }
  100% { transform: translateY(var(--fy, 60vh)) scale(0.16, 0.45); opacity: 0; filter: blur(2px); }
}

/* View switches travel on an arc: out dips and rises away, in counters it. */
.main-content.fx-arc-out { animation: fx-arc-out 170ms cubic-bezier(0.4, 0, 1, 1) both; }
.main-content.fx-arc-in { animation: fx-arc-in 340ms cubic-bezier(0.22, 1, 0.36, 1) both; }
@keyframes fx-arc-out {
  0% { opacity: 1; transform: none; }
  45% { transform: translateY(10px) translateX(3px); }
  100% { opacity: 0; transform: translateY(-16px) translateX(9px); }
}
@keyframes fx-arc-in {
  0% { opacity: 0; transform: translateY(-18px) translateX(-9px); }
  45% { opacity: 1; transform: translateY(7px) translateX(-3px); }
  100% { opacity: 1; transform: none; }
}

/* Edge glow: one sweep of light around the answer card when it lands. */
.card.fx-edge { position: relative; }
.card.fx-edge::after {
  content: ""; position: absolute; inset: 0; border-radius: inherit; padding: 1.5px;
  background: conic-gradient(from var(--beam-angle, 0deg),
    transparent 0deg, transparent 300deg, var(--accent, #F0442C) 340deg, transparent 360deg);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
          mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
          mask-composite: exclude;
  animation: fx-edge-sweep 2.4s ease-out both; pointer-events: none;
}
@keyframes fx-edge-sweep {
  0% { --beam-angle: 0deg; opacity: 0.9; }
  75% { opacity: 0.55; }
  100% { --beam-angle: 420deg; opacity: 0; }
}

/* Dialogs grow out of the control that opened them. */
.modal-card.fx-grow {
  animation: fx-grow 320ms cubic-bezier(0.22, 1, 0.36, 1);
  transform-origin: var(--fx-ox, 50%) var(--fx-oy, 40%);
}
@keyframes fx-grow { from { transform: scale(0.5); opacity: 0; } }
.modal-backdrop { animation: fx-fade 180ms ease both; }
@keyframes fx-fade { from { opacity: 0; } }

/* Swipe left to delete: a danger strip waits under the card's right edge. */
.entry-card { touch-action: pan-y; overflow: hidden; }
.fx-swipe-zone {
  position: absolute; top: 0; right: 0; bottom: 0; width: 84px;
  display: flex; align-items: center; justify-content: flex-start; padding-left: 16px;
  background: linear-gradient(90deg, transparent, rgba(240, 68, 44, 0.14) 35%, rgba(240, 68, 44, 0.30));
  color: var(--accent, #F0442C);
  opacity: 0; transform: translateX(10px);
  transition: opacity 160ms var(--ease, ease), transform 160ms var(--ease, ease);
  pointer-events: none; border-radius: inherit;
}
.fx-swipe-zone svg { width: 20px; height: 20px; }
.entry-card.fx-swipe-arm .fx-swipe-zone { opacity: 1; transform: none; }
.entry-card.fx-swiping { transition: transform 0ms; }
.entry-card:not(.fx-swiping) { transition: transform 280ms cubic-bezier(0.34, 1.56, 0.64, 1); }

/* Settings: drawn tick on save, shake on an invalid field. */
.fx-tick-svg { width: 15px; height: 15px; vertical-align: -2px; margin-right: 7px; }
.fx-tick-svg path {
  stroke-dasharray: 26; stroke-dashoffset: 26;
  animation: fx-tick-draw 360ms 140ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
@keyframes fx-tick-draw { to { stroke-dashoffset: 0; } }
@keyframes fx-shake {
  10%, 90% { transform: translateX(-1px); }
  20%, 80% { transform: translateX(2px); }
  30%, 50%, 70% { transform: translateX(-3px); }
  40%, 60% { transform: translateX(3px); }
}
.input.fx-shake, .select.fx-shake { animation: fx-shake 380ms ease both; }

@media (prefers-reduced-motion: reduce) {
  .fx-genie-strip, .main-content.fx-arc-out, .main-content.fx-arc-in,
  .modal-card.fx-grow, .fx-tick-svg path,
  .input.fx-shake, .select.fx-shake { animation: none; }
  .card.fx-edge::after { animation: none; opacity: 0; }
  .entry-card:not(.fx-swiping) { transition: none; }
}''')

# ---------- sw.js + package.json ----------
patch('sw.js', "const CACHE_NAME = 'bolo-shell-v1.2.8';", "const CACHE_NAME = 'bolo-shell-v1.2.9';")
patch('package.json', '"version": "1.2.8"', '"version": "1.2.9"')

print('OK patched: ' + ', '.join(ok))
