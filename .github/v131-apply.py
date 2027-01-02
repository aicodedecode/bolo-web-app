import os, pathlib

root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))

app = root / 'js' / 'app.js'
s = app.read_text()

anchor = '      slot.innerHTML = `<audio class="entry-audio" controls autoplay src="${url}"></audio>`;\n'
assert anchor in s, 'play handler anchor missing'
s = s.replace(anchor, anchor + "      fixWebmDuration(slot.querySelector('audio'));\n", 1)

helper = '''/* MediaRecorder webm recordings carry no duration metadata, so players report
   duration as Infinity: the seek bar renders full and the timer shows a
   nonsense 1-2s readout while the audio plays on. Seeking to a huge time
   forces the browser to compute the real duration; we then jump back to 0 and
   resume playback. Applied on every play so old recordings heal too. */
function fixWebmDuration(audio) {
  if (!audio) return;
  const heal = () => {
    if (!audio.duration || isFinite(audio.duration)) return;
    audio.muted = true;
    audio.currentTime = 1e101;
    audio.ontimeupdate = () => {
      audio.ontimeupdate = null;
      audio.currentTime = 0;
      audio.muted = false;
      audio.play().catch(() => {});
    };
  };
  if (audio.readyState >= 1) heal();
  else audio.addEventListener('loadedmetadata', heal, { once: true });
}

function startWaveform(stream) {'''
assert s.count('function startWaveform(stream) {') == 1, 'waveform anchor not unique'
s = s.replace('function startWaveform(stream) {', helper, 1)
app.write_text(s)
print('OK patched js/app.js')

pkg = root / 'package.json'
p = pkg.read_text()
assert '"version": "1.3.0"' in p, 'package version anchor missing'
pkg.write_text(p.replace('"version": "1.3.0"', '"version": "1.3.1"', 1))
print('OK bumped package.json')

sw = root / 'sw.js'
w = sw.read_text()
assert "const CACHE_NAME = 'bolo-shell-v1.3.0';" in w, 'sw cache anchor missing'
sw.write_text(w.replace("const CACHE_NAME = 'bolo-shell-v1.3.0';", "const CACHE_NAME = 'bolo-shell-v1.3.1';", 1))
print('OK bumped sw.js')
