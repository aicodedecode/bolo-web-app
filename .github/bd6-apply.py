import os, pathlib
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))
app = (root/'js/app.js').read_text()

def sub1(text, old, new, name):
    assert text.count(old) == 1, f'{name}: {text.count(old)} matches'
    return text.replace(old, new)

# --- app.js header note
app = sub1(app,
  " * v1.2.3: fatal mic/recognition errors abort the recording at once instead of\n",
  " * v1.2.3: fatal mic/recognition errors abort the recording at once instead of\n * v1.2.4: thinking orbs cover the whole stop-to-save wait (transcription finalize,\n * recorder flush, save), held at least 600 ms so they read as feedback.\n",
  'header')

# --- orbs start the moment recording stops, covering finalize + flush + save
app = sub1(app,
  "  cancelAnimationFrame(state.rafId);\n  const wasMode = state.engineMode;",
  "  cancelAnimationFrame(state.rafId);\n  fxOrbsAfter('#liveTranscript');\n  const stopShownAt = Date.now();\n  const wasMode = state.engineMode;",
  'orbs-at-stop')

# --- helper: hold the wait state long enough to register
app = sub1(app,
  "function startWaveformLater(stream) {",
  "// Keep the orbs (or the formatting state) on screen long enough to read as feedback.\nasync function minOrbDelay(fromMs) {\n  const elapsed = Date.now() - fromMs;\n  if (elapsed < 600) await new Promise((resolve) => setTimeout(resolve, 600 - elapsed));\n}\n\nfunction startWaveformLater(stream) {",
  'minOrbDelay')

# --- note path: hold before the final render clears the orbs
app = sub1(app,
  "  showToast(targetKind === 'journal' ? 'Journal entry saved.' : 'Note saved.');\n  render();",
  "  showToast(targetKind === 'journal' ? 'Journal entry saved.' : 'Note saved.');\n  await minOrbDelay(stopShownAt);\n  render();",
  'note-path-hold')

# --- ask path: same hold
app = sub1(app,
  "    await runAskSearch(raw);\n    render();",
  "    await runAskSearch(raw);\n    await minOrbDelay(stopShownAt);\n    render();",
  'ask-path-hold')

(root/'js/app.js').write_text(app)
print('all patches applied')
