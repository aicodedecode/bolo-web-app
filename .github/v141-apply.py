import os, pathlib
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-debug'))

state_js = root / 'js/state.js'
t = state_js.read_text()
old = "  engineMode: 'webspeech',"
assert old in t, 'state.js anchor missing'
state_js.write_text(t.replace(old, "  engineMode: 'idle',"))

ui_js = root / 'js/ui.js'
t = ui_js.read_text()
old = '''function engineChipHtml() {
  const off = state.engineMode === 'tinyasr';
  return `<span class="engine-chip ${off ? 'is-offline' : ''}"><span class="status-dot"></span>${off ? 'Offline' : 'Online'} · ${escapeHtml(getPack(state.settings.packId).label.split(' (')[0])}</span>`;
}'''
assert old in t, 'ui.js anchor missing'
new = '''function engineChipHtml() {
  const off = state.engineMode === 'tinyasr';
  const label = off ? 'Offline' : state.engineMode === 'idle' ? 'Checking' : 'Online';
  return `<span class="engine-chip ${off ? 'is-offline' : ''}"><span class="status-dot"></span>${label} · ${escapeHtml(getPack(state.settings.packId).label.split(' (')[0])}</span>`;
}'''
ui_js.write_text(t.replace(old, new))

app_js = root / 'js/app.js'
t = app_js.read_text()
old = '''async function updateEngineBadge() {
  const badge = document.getElementById('engineStatus');
  const text = document.getElementById('engineStatusText');
  if (!badge || !text) return;
  const mode = await state.engine.detectMode(state.settings.packId);
  state.engineMode = mode;'''
assert old in t, 'app.js head anchor missing'
new = '''async function updateEngineBadge() {
  const badge = document.getElementById('engineStatus');
  const text = document.getElementById('engineStatusText');
  if (!badge || !text) return;
  const prevMode = state.engineMode;
  const mode = await state.engine.detectMode(state.settings.packId);
  state.engineMode = mode;'''
t = t.replace(old, new)
old = '''  } else {
    text.textContent = 'Upload / manual mode';
  }
}'''
assert old in t, 'app.js tail anchor missing'
new = '''  } else {
    text.textContent = 'Upload / manual mode';
  }
  // The first paint runs before detectMode resolves, so the engine chip and
  // the model banner can show a stale mode for the whole session. Repaint
  // the current view once the real mode lands.
  if (prevMode !== mode && !state.isRecording) render();
}'''
app_js.write_text(t.replace(old, new))

for path, old, new in [
  (root / 'package.json', '"version": "1.4.0"', '"version": "1.4.1"'),
  (root / 'sw.js', "const CACHE_NAME = 'bolo-shell-v1.4.0';", "const CACHE_NAME = 'bolo-shell-v1.4.1';"),
]:
    t = path.read_text()
    assert old in t, f'{path} anchor missing'
    path.write_text(t.replace(old, new))

print('PATCH OK')
