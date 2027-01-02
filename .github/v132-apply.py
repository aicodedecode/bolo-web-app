import os, pathlib

root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))

app = root / 'js' / 'app.js'
s = app.read_text()

anchor = 'function startWaveform(stream) {'
assert s.count(anchor) == 1, 'waveform anchor not unique'
helper = '''/* Auto-download the offline model in the background on first load so new users
   never face a download prompt. One time; skipped for data-saver users and
   browsers that cannot run the offline engine. Starts after the app settles. */
function autoDownloadPack() {
  if (navigator.connection && navigator.connection.saveData) return;
  setTimeout(async () => {
    if (state.isRecording || state.autoModelStarted) return;
    const packId = state.settings.packId;
    const pack = getPack(packId);
    try {
      if (!(await hasTinyASRWasm())) return;
      if (await isPackCached(packId)) return;
      state.autoModelStarted = true;
      showToast(`Downloading the ${pack.label} model in the background (${pack.sizeMB} MB), one time for offline dictation.`, { duration: 7000 });
      await downloadPack(packId, () => {});
      showToast('Model saved. Offline dictation is ready.');
      await updateEngineBadge();
    } catch {
      /* Silent: users can still download the model from Settings. */
    }
  }, 2500);
}

function startWaveform(stream) {'''
s = s.replace(anchor, helper, 1)

boot_anchor = "document.documentElement.classList.toggle('fx-reduce', !!state.settings.reduceMotion);\nupdateEngineBadge();\nrender();"
assert s.count(boot_anchor) == 1, 'boot anchor not unique'
s = s.replace(boot_anchor, boot_anchor + '\nautoDownloadPack();', 1)

assert s.count('vad.silenceMs() < 5000') == 1, 'auto-stop threshold anchor not unique'
s = s.replace('vad.silenceMs() < 5000', 'vad.silenceMs() < 3000', 1)
app.write_text(s)
print('OK patched js/app.js')

st = root / 'js' / 'state.js'
t = st.read_text()
anchor = '  dismissedNotice: false,\n  aiDeclined: false,\n  autoStop: false\n};'
assert anchor in t, 'settings anchor missing'
t = t.replace(anchor, '  dismissedNotice: false,\n  aiDeclined: false,\n  autoStop: true,\n  autoStopMigrated: false\n};', 1)

anchor2 = '  autoStopFired: false,'
assert t.count(anchor2) == 1, 'state anchor not unique'
t = t.replace(anchor2, '  autoStopFired: false,\n  autoModelStarted: false,', 1)

anchor3 = '    s.packId = normalizePackId(s.packId);\n    return s;'
assert t.count(anchor3) == 1, 'loadSettings anchor not unique'
t = t.replace(anchor3, '    s.packId = normalizePackId(s.packId);\n    if (!s.autoStopMigrated) {\n      s.autoStop = true;\n      s.autoStopMigrated = true;\n    }\n    return s;', 1)
st.write_text(t)
print('OK patched js/state.js')

sv = root / 'js' / 'views' / 'settings.js'
v = sv.read_text()
anchor = 'Saves about 5 seconds after speech ends. Leave it off to always stop by hand.'
assert v.count(anchor) == 1, 'settings help anchor not unique'
sv.write_text(v.replace(anchor, 'Saves about 3 seconds after you pause. Turn it off to always stop by hand.', 1))
print('OK patched js/views/settings.js')

pkg = root / 'package.json'
p = pkg.read_text()
assert '"version": "1.3.1"' in p, 'package version anchor missing'
pkg.write_text(p.replace('"version": "1.3.1"', '"version": "1.3.2"', 1))
print('OK bumped package.json')

sw = root / 'sw.js'
w = sw.read_text()
assert "const CACHE_NAME = 'bolo-shell-v1.3.1';" in w, 'sw cache anchor missing'
sw.write_text(w.replace("const CACHE_NAME = 'bolo-shell-v1.3.1';", "const CACHE_NAME = 'bolo-shell-v1.3.2';", 1))
print('OK bumped sw.js')
