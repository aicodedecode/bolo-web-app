import os, pathlib

root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-v127'))
ok = []

def rd(rel):
    return (root / rel).read_text(encoding='utf-8')

def wr(rel, text):
    (root / rel).write_text(text, encoding='utf-8')
    ok.append(rel)

def sub(text, anchor, repl, count=1, label=''):
    n = text.count(anchor)
    assert n == count, f'{label}: anchor found {n}x (expected {count}): {anchor[:80]!r}'
    return text.replace(anchor, repl)

# 1) js/vad.js: adaptive energy VAD, no model, no downloads, node-testable.
vad = '''/* Bolo v1.2.7: speech-end detection with zero downloads.
 * Adaptive energy VAD: noise-floor tracking, hysteresis and a hangover window,
 * fed straight from the waveform analyser that already runs during recording.
 * It replaces the fixed 15-second silence hint with a pause hint that fires the
 * moment speech actually stops, and (opt-in in Settings) an auto-save after a
 * long pause. No model file is fetched, so it works fully offline.
 */

export function createVad({
  startRatio = 6.0,   // rms/noise-floor above which speech may begin
  stopRatio = 3.0,    // rms/noise-floor below which speech has ended
  hangoverMs = 700,   // quiet time before a speech end is declared
  minSpeechMs = 300,  // shorter than this, sound never counts as speech
  floorClamp = [0.0008, 0.08]
} = {}) {
  let floor = 0.004;
  let speaking = false;
  let speechMs = 0;   // loud time in the current episode
  let quietMs = 0;
  let speechSeen = false;
  let sinceEndMs = 0; // ms since the last declared speech end (or since start)

  function feed(rms, dtMs = 16.7) {
    if (!(dtMs > 0) || dtMs > 500) dtMs = 16.7;
    sinceEndMs += dtMs;
    if (rms < floor) {
      floor = rms; // drop to the real noise floor fast
    } else if (!speaking) {
      floor += (rms - floor) * Math.min(1, dtMs / 6000); // rise slowly
    }
    if (floor < floorClamp[0]) floor = floorClamp[0];
    if (floor > floorClamp[1]) floor = floorClamp[1];
    const ratio = rms / Math.max(floor, 1e-5);

    if (speaking) {
      if (ratio >= stopRatio) { quietMs = 0; speechMs += dtMs; }
      else {
        quietMs += dtMs;
        if (quietMs >= hangoverMs) {
          speaking = false;
          if (speechMs >= minSpeechMs) { speechSeen = true; sinceEndMs = 0; }
          speechMs = 0; quietMs = 0;
        }
      }
    } else if (ratio >= startRatio) {
      speechMs += dtMs;
      quietMs = 0;
      if (speechMs >= 120) speaking = true;
    } else {
      speechMs = Math.max(0, speechMs - dtMs * 0.5); // blips decay, no latch
    }
  }

  return {
    feed,
    speaking: () => speaking,
    speechSeen: () => speechSeen,
    silenceMs: () => sinceEndMs
  };
}
'''
wr('js/vad.js', vad)

# 2) app.js wiring
app = rd('js/app.js')

app = sub(app,
  " * leaving the UI listening against a dead engine; recorder shows the reason inline.\n */",
  " * v1.2.7: the pause hint reacts to real speech end (adaptive energy VAD riding the\n * waveform analyser, zero downloads) and an opt-in auto-save after a long pause;\n * the fixed 15-second mic-muted hint stays as the fallback before any speech.\n * leaving the UI listening against a dead engine; recorder shows the reason inline.\n */",
  label='app header')

app = sub(app,
  "import { streaks } from './insights.js';",
  "import { streaks } from './insights.js';\nimport { createVad } from './vad.js';",
  label='app import')

app = sub(app,
  "    state.isRecording = true;",
  "    state.vad = createVad();\n    state.pauseHintShown = false;\n    state.autoStopFired = false;\n    state.isRecording = true;",
  label='app vad init')

old_timer = """    state.timerInterval = setInterval(() => {
      state.recordSeconds++;
      const timerEl = document.getElementById('recordTimer');
      if (timerEl) timerEl.textContent = formatDuration(state.recordSeconds);
      if (state.recordSeconds === 15 && !state.liveTranscript) {
        const hintEl = document.querySelector('.rec-hint');
        if (hintEl) hintEl.textContent = 'Still listening. Check that your mic is not muted.';
      }
    }, 1000);"""
new_timer = """    state.timerInterval = setInterval(() => {
      state.recordSeconds++;
      const timerEl = document.getElementById('recordTimer');
      if (timerEl) timerEl.textContent = formatDuration(state.recordSeconds);
      updatePauseHint();
      maybeAutoStop();
    }, 1000);"""
app = sub(app, old_timer, new_timer, label='app timer')

app = sub(app,
  "// A fatal mic or recognition error (permission denied, no mic, network): tear the",
  """// The pause hint reacts to actual speech instead of the clock. Once real speech
// has been detected and 2.5 s of quiet follow it, offer to save; when talking
// resumes the hint resets. Before any speech, the old 15-second mic-muted hint
// still applies.
function updatePauseHint() {
  const hintEl = document.querySelector('.rec-hint');
  if (!hintEl) return;
  const vad = state.vad;
  if (vad && vad.speaking()) {
    if (state.pauseHintShown) {
      state.pauseHintShown = false;
      hintEl.textContent = 'Listening \\u00b7 tap to save';
    }
    return;
  }
  if (vad && vad.speechSeen() && vad.silenceMs() >= 2500) {
    if (!state.pauseHintShown) {
      state.pauseHintShown = true;
      hintEl.textContent = 'Paused. Tap stop to save, or keep talking.';
    }
    return;
  }
  if (state.recordSeconds === 15 && !state.liveTranscript) {
    hintEl.textContent = 'Still listening. Check that your mic is not muted.';
  }
}

// Opt-in auto-save: after 5 s of quiet following real speech, stop and save.
// Talking during the window cancels it; fires once per recording.
function maybeAutoStop() {
  if (!state.settings.autoStop || state.autoStopFired) return;
  const vad = state.vad;
  if (!vad || !vad.speechSeen() || vad.speaking() || vad.silenceMs() < 5000) return;
  state.autoStopFired = true;
  showToast('Saved automatically after the pause.');
  stopRecording(state.recordTarget);
}

// A fatal mic or recognition error (permission denied, no mic, network): tear the""",
  label='app hint fns')

app = sub(app,
  "  const levels = [];",
  "  const levels = [];\n  let lastVadAt = performance.now();",
  label='app vad clock')

app = sub(app,
  "      const rms = Math.min(1, Math.sqrt(sum / data.length) * 4.5);",
  """      const rawRms = Math.sqrt(sum / data.length);
      const rms = Math.min(1, rawRms * 4.5);
      if (state.vad) {
        const t = performance.now();
        state.vad.feed(rawRms, t - lastVadAt);
        lastVadAt = t;
      }""",
  label='app vad feed')

wr('js/app.js', app)

# 3) state.js defaults + recorder session fields
st = rd('js/state.js')
st = sub(st,
  "  aiDeclined: false\n};",
  "  aiDeclined: false,\n  autoStop: false\n};",
  label='state defaults')
st = sub(st,
  "  audioCtx: null,",
  "  audioCtx: null,\n  vad: null,\n  pauseHintShown: false,\n  autoStopFired: false,",
  label='state fields')
wr('js/state.js', st)

# 4) Settings: Recording card with the auto-save toggle
sv = rd('js/views/settings.js')
sv = sub(sv,
  '      <h2 class="card-title">Journal Passcode Lock</h2>',
  """    <section class="card settings-grid">
      <h2 class="card-title">Recording</h2>
      <label style="display:flex; gap:10px; align-items:center;">
        <input type="checkbox" id="autoStopChk" ${state.settings.autoStop ? 'checked' : ''} />
        <span>Stop and save automatically when I stop talking</span>
      </label>
      <p class="field-help">Saves about 5 seconds after speech ends. Leave it off to always stop by hand.</p>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Journal Passcode Lock</h2>""",
  label='settings card')
sv = sub(sv,
  "      reduceMotion: !!document.getElementById('reduceMotionChk')?.checked",
  "      reduceMotion: !!document.getElementById('reduceMotionChk')?.checked,\n      autoStop: !!document.getElementById('autoStopChk')?.checked",
  label='settings save')
wr('js/views/settings.js', sv)

# 5) Service worker cache bump
swp = rd('sw.js')
swp = sub(swp,
  "const CACHE_NAME = 'bolo-shell-v1.2.6';",
  "const CACHE_NAME = 'bolo-shell-v1.2.7';",
  label='sw cache')
wr('sw.js', swp)

# 6) Tests for the VAD
tst = rd('test/core.test.mjs')
tst = sub(tst,
  "import { computeInsights, streaks, localDayKey, entrySeconds } from '../js/insights.js';",
  "import { computeInsights, streaks, localDayKey, entrySeconds } from '../js/insights.js';\nimport { createVad } from '../js/vad.js';",
  label='test import')
tst += """
test('vad flags a real utterance and reports silence after it ends', () => {
  const vad = createVad();
  for (let i = 0; i < 60; i++) vad.feed(0.002, 16.7); // room tone settles the floor
  for (let i = 0; i < 60; i++) vad.feed(0.08, 16.7); // about a second of speech
  assert.ok(vad.speaking(), 'speech should be active');
  for (let i = 0; i < 60; i++) vad.feed(0.002, 16.7); // about a second of quiet
  assert.ok(!vad.speaking(), 'speech should have ended');
  assert.ok(vad.speechSeen(), 'a finished utterance should be seen');
  assert.ok(vad.silenceMs() > 0, 'silence timer should be running');
});

test('vad ignores a single loud blip as speech', () => {
  const vad = createVad();
  for (let i = 0; i < 60; i++) vad.feed(0.002, 16.7);
  vad.feed(0.08, 16.7); // one loud frame
  for (let i = 0; i < 120; i++) vad.feed(0.002, 16.7);
  assert.ok(!vad.speechSeen(), 'a single loud frame is not speech');
});
"""
wr('test/core.test.mjs', tst)

print('OK patched:', ', '.join(ok))
