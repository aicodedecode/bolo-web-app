import os, pathlib

root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-v130'))
def patch(rel, old, new, count=1):
    p = root / rel
    s = p.read_text()
    if s.count(old) < count:
        raise SystemExit('PATCH MISS in %s: %r...' % (rel, old[:70]))
    p.write_text(s.replace(old, new, count))
    print('OK patched', rel)

# 1) Peak-hold envelope on the recording waveform (equalizer + peak hold)
patch('js/app.js',
"""      const bar = 3 * dpr, gap = 3 * dpr, n = Math.floor(cw / (bar + gap));
      levels.push(rms);
      while (levels.length > n) levels.shift();
""",
"""      const bar = 3 * dpr, gap = 3 * dpr, n = Math.floor(cw / (bar + gap));
      levels.push(rms);
      while (levels.length > n) levels.shift();
      if (!draw.peaks) draw.peaks = [];
      const peaks = draw.peaks;
      const prevPeak = peaks.length ? peaks[peaks.length - 1] : 0;
      peaks.push(Math.max(rms, prevPeak - 0.012));
      while (peaks.length > n) peaks.shift();
""")

# 2) Draw the falling peak caps above/below each bar
patch('js/app.js',
"""        c.beginPath();
        if (c.roundRect) c.roundRect(x, y, bar, h, r); else c.rect(x, y, bar, h);
        c.fill();
      }
      c.globalAlpha = 1;
""",
"""        c.beginPath();
        if (c.roundRect) c.roundRect(x, y, bar, h, r); else c.rect(x, y, bar, h);
        c.fill();
        const pk = peaks[i];
        if (pk !== undefined && pk > levels[i] + 0.02) {
          const ph = Math.max(3 * dpr, pk * ch * 0.9);
          const py = (ch - ph) / 2;
          c.globalAlpha = 0.6;
          c.fillRect(x, Math.max(0, py - 3 * dpr), bar, 2 * dpr);
          c.fillRect(x, Math.min(ch - 2 * dpr, ch - py + dpr), bar, 2 * dpr);
          c.globalAlpha = 0.25 + 0.75 * (i / levels.length);
        }
      }
      c.globalAlpha = 1;
""")

# 3) VAD pause dims the waveform + dot ring so the pause is visible
patch('js/app.js',
"""function updatePauseHint() {
  const hintEl = document.querySelector('.rec-hint');
  if (!hintEl) return;
""",
"""function updatePauseHint() {
  const hintEl = document.querySelector('.rec-hint');
  if (!hintEl) return;
  const recBox = hintEl.closest('.recorder');
  if (recBox) recBox.classList.toggle('is-paused', !!state.pauseHintShown);
""")

# 4) Dot ring around the mic button (level-reactive)
patch('js/ui.js',
"""        </span>
      </button>
""",
"""        </span>
        <span class="fx-dotring" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<span style="--a:${i * 36}deg"></span>`).join('')}</span>
      </button>
""")

# 5) CSS: dot ring, idle strings line, pause dim, voice-message bubble
css_add = """
/* --- v1.3.0 sound-visualizer pass --------------------------------------- */

/* Dot ring: ten dots orbit the mic while recording, brightness follows level.
   --mic-level is set on .mic-btn by the waveform loop each frame. */
.fx-dotring { position: absolute; inset: -14px; opacity: 0; pointer-events: none; }
.fx-dotring span {
  position: absolute; left: 50%; top: 50%;
  width: 5px; height: 5px; margin: -2.5px; border-radius: 50%;
  background: var(--accent);
  transform: rotate(var(--a)) translate(0, -52px);
}
.recorder.is-recording .fx-dotring {
  opacity: calc(0.15 + var(--mic-level, 0) * 0.85);
  transition: opacity 120ms linear;
  animation: fx-spin 14s linear infinite;
}
@keyframes fx-spin { to { transform: rotate(360deg); } }

/* Strings: a calm flat line while idle; it yields to the waveform on record. */
.recorder:not(.is-recording)::before {
  content: ""; position: absolute; left: 8%; right: 8%;
  top: 50%; height: 2px; transform: translateY(-62%);
  border-radius: 2px; pointer-events: none;
  background: linear-gradient(90deg, transparent,
    var(--accent-tint, rgba(240, 68, 44, 0.35)) 22%,
    var(--accent-tint, rgba(240, 68, 44, 0.35)) 78%, transparent);
  animation: fx-strings 3.2s ease-in-out infinite;
}
@keyframes fx-strings { 0%, 100% { opacity: 0.3; } 50% { opacity: 0.75; } }

/* Paused (VAD silence after speech): the wave goes quiet and dim. */
.recorder.is-paused .waveform-canvas { opacity: 0.3; }
.recorder.is-paused .fx-dotring { opacity: 0.12; animation: none; }

/* Voice-message bubble: saved audio plays inside a framed pill. */
.audio-slot:has(audio) {
  margin-top: 10px; padding: 8px 12px;
  background: var(--surface-subtle, rgba(127, 127, 127, 0.08));
  border: 1px solid var(--border);
  border-radius: 18px;
}
.audio-slot:has(audio) .entry-audio { margin-top: 0; width: 100%; border-radius: 12px; }

/* Reduced motion: dots hold still, strings line stays as a static rule. */
@media (prefers-reduced-motion: reduce) {
  .recorder.is-recording .fx-dotring { animation: none; opacity: 0.4; }
  .recorder:not(.is-recording)::before { animation: none; opacity: 0.4; }
}
html.fx-reduce .recorder.is-recording .fx-dotring { animation: none; opacity: 0.4; }
html.fx-reduce .recorder:not(.is-recording)::before { animation: none; opacity: 0.4; }
"""
p = root / 'css' / 'effects.css'
s = p.read_text()
if 'fx-dotring' in s:
    raise SystemExit('effects.css already patched')
p.write_text(s + css_add)
print('OK appended effects.css')

# 6) Version stamps
patch('package.json', '"version": "1.2.9"', '"version": "1.3.0"')
patch('sw.js', "const CACHE_NAME = 'bolo-shell-v1.2.9';", "const CACHE_NAME = 'bolo-shell-v1.3.0';")
patch('index.html', '<span class="brand-badge">v1.2</span>', '<span class="brand-badge">v1.3</span>')

print('ALL PATCHES OK')
