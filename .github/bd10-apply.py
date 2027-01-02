import os, pathlib

root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-v128'))

def rd(rel):
    return (root / rel).read_text(encoding='utf-8')

def wr(rel, text):
    (root / rel).write_text(text, encoding='utf-8')

def sub(text, anchor, repl, count=1, label=''):
    n = text.count(anchor)
    assert n == count, f'{label}: anchor found {n}x (expected {count}): {anchor[:80]!r}'
    return text.replace(anchor, repl)

done = []

# 1) effects.css: squash-and-stretch pop + the v1.2.8 craft pass
css = rd('css/effects.css')

css = sub(css,
"""@keyframes fx-pop {
  0% { transform: scale(0.94) translateY(6px); opacity: 0; }
  60% { transform: scale(1.02) translateY(0); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
}""",
"""@keyframes fx-pop {
  0% { transform: scale(0.94, 1.06) translateY(10px); opacity: 0; }
  55% { transform: scale(1.04, 0.97) translateY(-2px); opacity: 1; }
  78% { transform: scale(0.985, 1.01) translateY(0); }
  100% { transform: scale(1); opacity: 1; }
}""",
label='fx-pop squash-stretch')

css += """
/* --- v1.2.8 craft pass --------------------------------------------------- */

/* Lists cascade in. The card that just popped keeps fx-pop instead. */
@keyframes fx-rise {
  from { transform: translateY(10px); opacity: 0; }
}
.entry-card.fx-stagger { animation: fx-rise 420ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }

/* Odometer: values roll up when they change. */
.record-timer, .entry-words { display: inline-block; }
@keyframes fx-roll {
  from { transform: translateY(0.42em); opacity: 0.25; }
}
.fx-roll { animation: fx-roll 180ms cubic-bezier(0.22, 1, 0.36, 1); }

/* Transcript becomes the note: body wipes in under the card's pop. */
@keyframes fx-morph {
  from { clip-path: inset(0 0 100% 0); transform: translateY(6px); opacity: 0.2; }
  to { clip-path: inset(0 0 -10% 0); transform: none; opacity: 1; }
}
.entry-card.fx-pop .entry-body,
.entry-card.fx-pop .todo-list { animation: fx-morph 620ms 140ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }

/* Ring-to-checkbox: todo rows get a drawn ring, fill and a springing check. */
.todo-row input[type="checkbox"] {
  appearance: none; -webkit-appearance: none;
  width: 20px; height: 20px; margin-top: 1px; border-radius: 50%;
  border: 2px solid var(--ink-faint, #B8B8B8); background: transparent;
  position: relative; cursor: pointer; flex-shrink: 0;
  transition: border-color 200ms var(--ease, ease), background 200ms var(--ease, ease);
}
.todo-row input[type="checkbox"]::after {
  content: ""; position: absolute; left: 5.5px; top: 2.5px;
  width: 5px; height: 9px; border-right: 2px solid #fff; border-bottom: 2px solid #fff;
  transform: rotate(45deg) scale(0); transform-origin: center;
  transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
.todo-row input[type="checkbox"]:checked {
  border-color: var(--accent); background: var(--accent);
  animation: fx-ring-pulse 380ms var(--ease, ease);
}
.todo-row input[type="checkbox"]:checked::after { transform: rotate(45deg) scale(1); }
@keyframes fx-ring-pulse {
  from { box-shadow: 0 0 0 0 rgba(240, 68, 44, 0.35); }
  to { box-shadow: 0 0 0 9px rgba(240, 68, 44, 0); }
}

/* Mic icon swaps with a quarter-turn roll instead of an instant replace. */
.mic-ic {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  opacity: 0; transform: rotate(-90deg) scale(0.55); pointer-events: none;
  transition: opacity 220ms var(--ease, ease), transform 280ms var(--ease, ease);
}
.mic-ic.is-on { opacity: 1; transform: none; }

/* Insights stat values rise in when the view opens. */
@keyframes fx-stat {
  from { transform: translateY(8px); opacity: 0; }
}
.stats-grid .stat-box { animation: fx-stat 420ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
.stats-grid .stat-box:nth-child(2) { animation-delay: 70ms; }
.stats-grid .stat-box:nth-child(3) { animation-delay: 140ms; }
.stats-grid .stat-box:nth-child(4) { animation-delay: 210ms; }

@media (prefers-reduced-motion: reduce) {
  .entry-card.fx-stagger, .fx-roll,
  .entry-card.fx-pop .entry-body, .entry-card.fx-pop .todo-list,
  .todo-row input[type="checkbox"], .mic-ic, .stats-grid .stat-box {
    animation: none; transition: none;
  }
}
"""
wr('css/effects.css', css)
done.append('css/effects.css')

# 2) effects.js: rollText helper
fx = rd('js/effects.js')
fx += """
/* Roll a value into place when it changes (odometer feel). */
export function rollText(el, text) {
  if (!el || el.textContent === text) return;
  el.textContent = text;
  if (document.documentElement.classList.contains('fx-reduce')) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove('fx-roll');
  void el.offsetWidth;
  el.classList.add('fx-roll');
}
"""
wr('js/effects.js', fx)
done.append('js/effects.js')

# 3) app.js: import, timer roll, word-count roll, header note
app = rd('js/app.js')
app = sub(app,
  "import { fxOrbsAfter, markPop, popClass } from './effects.js';",
  "import { fxOrbsAfter, markPop, popClass, rollText } from './effects.js';",
  label='app import')
app = sub(app,
  "      if (timerEl) timerEl.textContent = formatDuration(state.recordSeconds);",
  "      if (timerEl) rollText(timerEl, formatDuration(state.recordSeconds));",
  label='app timer roll')
app = sub(app,
  "      if (wc) wc.textContent = `${count} ${count === 1 ? 'word' : 'words'}`;",
  "      if (wc) rollText(wc, `${count} ${count === 1 ? 'word' : 'words'}`);",
  label='app wordcount roll')
app = sub(app,
  " * v1.2.7: the pause hint reacts to real speech end (adaptive energy VAD riding the\n * waveform analyser, zero downloads) and an opt-in auto-save after a long pause;\n * the fixed 15-second mic-muted hint stays as the fallback before any speech.\n",
  " * v1.2.7: the pause hint reacts to real speech end (adaptive energy VAD riding the\n * waveform analyser, zero downloads) and an opt-in auto-save after a long pause;\n * the fixed 15-second mic-muted hint stays as the fallback before any speech.\n * v1.2.8: craft pass from the transitions reel — staggered note lists, odometer\n * rolls on timer and word count, ring-to-checkbox todo animation, mic-to-stop\n * icon swap, squash-and-stretch save pop, transcript-to-note masked reveal.\n",
  label='app header')
wr('js/app.js', app)
done.append('js/app.js')

# 4) ui.js: both icons stacked, crossfaded by is-recording
ui = rd('js/ui.js')
ui = sub(ui,
  '        <span class="mic-core">${rec ? ICONS.stop : ICONS.mic}</span>',
  """        <span class="mic-core">
          <span class="mic-ic ${rec ? '' : 'is-on'}" aria-hidden="true">${ICONS.mic}</span>
          <span class="mic-ic ${rec ? 'is-on' : ''}" aria-hidden="true">${ICONS.stop}</span>
        </span>""",
  label='ui mic icons')
wr('js/ui.js', ui)
done.append('js/ui.js')

# 5) notes.js: stagger the list, skip the just-popped card
nt = rd('js/views/notes.js')
nt = sub(nt,
  "    listEl.innerHTML = entries.map(renderEntryCard).join('');\n    bindEntryActions(listEl);",
  """    listEl.innerHTML = entries.map(renderEntryCard).join('');
    Array.from(listEl.children).forEach((el, i) => {
      if (i < 14 && !el.classList.contains('fx-pop')) {
        el.classList.add('fx-stagger');
        el.style.animationDelay = `${Math.min(i * 45, 400)}ms`;
      }
    });
    bindEntryActions(listEl);""",
  label='notes stagger')
wr('js/views/notes.js', nt)
done.append('js/views/notes.js')

# 6) sw.js cache bump
swp = rd('sw.js')
swp = sub(swp,
  "const CACHE_NAME = 'bolo-shell-v1.2.7';",
  "const CACHE_NAME = 'bolo-shell-v1.2.8';",
  label='sw cache')
wr('sw.js', swp)
done.append('sw.js')

print('OK patched:', ', '.join(done))
