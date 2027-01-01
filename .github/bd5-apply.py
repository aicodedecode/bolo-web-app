import re, pathlib, os
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-web-app'))
app = (root/'js/app.js').read_text()
ui = (root/'js/ui.js').read_text()
statejs = (root/'js/state.js').read_text()
engine = (root/'js/asr/engine.js').read_text()
css = (root/'css/app.css').read_text()

def sub1(text, old, new, name):
    assert text.count(old) == 1, f'{name}: {text.count(old)} matches'
    return text.replace(old, new)

# --- state.js: add recordError field
statejs = sub1(statejs,
  "  liveTranscript: '',\n",
  "  liveTranscript: '',\n  recordError: '',\n",
  'state')

# --- app.js header note
app = sub1(app,
  " * Views live in ./views/*.js; shared state in ./state.js; UI helpers in ./ui.js.\n",
  " * Views live in ./views/*.js; shared state in ./state.js; UI helpers in ./ui.js.\n * v1.2.3: fatal mic/recognition errors abort the recording at once instead of\n * leaving the UI listening against a dead engine; recorder shows the reason inline.\n",
  'header')

# --- app.js: clear recordError at recording start
app = sub1(app,
  "    state.audioChunks = [];\n    state.liveTranscript = '';\n  state.recordSeconds = 0;\n",
  "    state.audioChunks = [];\n    state.liveTranscript = '';\n    state.recordSeconds = 0;\n    state.recordError = '';\n",
  'clear-recordError')

# --- app.js: web speech fatal errors abort the recording
app = sub1(app,
  "        onError: (err) => showToast(err.message)\n",
  "        onError: (err) => abortRecording(err.message)\n",
  'onError-abort')

# --- app.js: silence nudge after 15s with no words
app = sub1(app,
  "      const timerEl = document.getElementById('recordTimer');\n      if (timerEl) timerEl.textContent = formatDuration(state.recordSeconds);\n    }, 1000);\n",
  "      const timerEl = document.getElementById('recordTimer');\n      if (timerEl) timerEl.textContent = formatDuration(state.recordSeconds);\n      if (state.recordSeconds === 15 && !state.liveTranscript) {\n        const hintEl = document.querySelector('.rec-hint');\n        if (hintEl) hintEl.textContent = 'Still listening. Check that your mic is not muted.';\n      }\n    }, 1000);\n",
  'silence-nudge')

# --- app.js: outer catch also records the inline error
app = sub1(app,
  "  } catch (err) {\n    const name = err && err.name;\n    showToast(name === 'NotAllowedError'\n      ? 'Microphone permission denied. Allow the mic for this site in browser settings.'\n      : `Mic error: ${err.message}`);\n  } finally {\n",
  "  } catch (err) {\n    const name = err && err.name;\n    const msg = name === 'NotAllowedError'\n      ? 'Microphone permission denied. Allow the mic for this site in browser settings.'\n      : `Mic error: ${err.message}`;\n    state.recordError = msg;\n    showToast(msg);\n  } finally {\n",
  'catch-inline')

# --- app.js: add abortRecording before startWaveformLater
abort = '''// A fatal mic or recognition error (permission denied, no mic, network): tear the
// recording down at once instead of leaving the UI listening against a dead engine.
function abortRecording(message) {
  if (!state.isRecording) { if (message) showToast(message); return; }
  state.isRecording = false;
  clearInterval(state.timerInterval);
  cancelAnimationFrame(state.rafId);
  try { state.engine.stopWebSpeech(); } catch (err) { /* ignore */ }
  const mr = state.mediaRecorder;
  if (mr && mr.state !== 'inactive') { try { mr.stop(); } catch (err) { /* ignore */ } }
  state.mediaRecorder = null;
  if (state.audioStream) {
    state.audioStream.getTracks().forEach((t) => t.stop());
    state.audioStream = null;
  }
  if (state.audioCtx) {
    state.audioCtx.close().catch(() => {});
    state.audioCtx = null;
  }
  state.audioChunks = [];
  state.liveTranscript = '';
  state.recordSeconds = 0;
  state.recordError = message || '';
  updateEngineBadge();
  if (message) showToast(message);
  render();
}

function startWaveformLater(stream) {'''
app = sub1(app, "\nfunction startWaveformLater(stream) {", "\n" + abort, 'abortRecording')

# --- engine.js: actionable hints
engine = sub1(engine,
  "          'not-allowed': 'Microphone permission was denied.',\n          'audio-capture': 'No microphone available.',\n",
  "          'not-allowed': 'Mic blocked. Click the icon left of the address bar, set Microphone to Allow, then record again.',\n          'audio-capture': 'No microphone found. Connect one, or pick it in your browser sound settings, then record again.',\n",
  'hints')

# --- ui.js: inline error under the transcript
ui = sub1(ui,
  "  `;\n}\n\nfunction engineChipHtml() {",
  "    ${state.recordError && !rec ? `<p class=\"rec-error\" role=\"alert\">${escapeHtml(state.recordError)}</p>` : ''}\n  `;\n}\n\nfunction engineChipHtml() {",
  'rec-error')

# --- css/app.css: .rec-error style
css = sub1(css,
  ".live-transcript.is-recording { color: var(--ink); }\n",
  ".live-transcript.is-recording { color: var(--ink); }\n.rec-error {\n  margin: 10px 0 0;\n  padding: 10px 14px;\n  border-radius: var(--radius-sm);\n  background: var(--accent-tint);\n  border: 1px solid rgba(240, 68, 44, 0.28);\n  color: var(--accent);\n  font-size: 13.5px;\n  line-height: 1.45;\n}\n",
  'rec-error-css')

(root/'js/app.js').write_text(app)
(root/'js/ui.js').write_text(ui)
(root/'js/state.js').write_text(statejs)
(root/'js/asr/engine.js').write_text(engine)
(root/'css/app.css').write_text(css)
print('all patches applied')
