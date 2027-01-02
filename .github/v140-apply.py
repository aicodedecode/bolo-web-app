import os, pathlib
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-debug'))
notes = root / 'js/views/notes.js'
src = notes.read_text()

old_handler = '''  document.getElementById('audioFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Transcribing uploaded file locally…');
      const raw = await state.engine.transcribeBlobOrFile(
        file,
        state.settings.packId,
        getDictionaryTerms(state.settings.dictionary)
      );
      const body = await processNote(raw, state.activeMode, state.settings, (m) => showToast(m), confirmModelDownload);
      const id = uid();
      await saveEntry({
        id,
        kind: 'note',
        mode: state.activeMode,
        title: file.name.replace(/\\.[^.]+$/, ''),
        raw,
        body,
        tags: ['upload'],
        hasAudio: true,
        lang: state.settings.packId,
        createdAt: new Date().toISOString()
      });
      markPop(id);
      await saveAudio(id, file, file.type || 'audio/mpeg');
      showToast('File transcribed.');
      render();
    } catch (err) {
      showToast(err.message);
    }
  });'''
assert old_handler in src, 'handler anchor missing'

new_block = '''/* Drop an audio or video file anywhere on the page and it is transcribed
   on-device with the same offline engine used for dictation. */
const MAX_IMPORT_MB = 300;
let importBusy = false;

async function importFile(file) {
  if (importBusy) { showToast('A file is already transcribing. One at a time.'); return; }
  const okType = /^(audio|video)\\//.test(file.type)
    || /\\.(mp3|wav|m4a|aac|ogg|oga|opus|webm|mp4|m4v|mov|flac)$/i.test(file.name);
  if (!okType) { showToast('Drop an audio or video file.'); return; }
  if (file.size > MAX_IMPORT_MB * 1024 * 1024) {
    showToast(`Keep files under ${MAX_IMPORT_MB} MB for on-device transcription.`);
    return;
  }
  importBusy = true;
  const el = document.getElementById('liveTranscript');
  const setStage = (t) => { if (el && !state.isRecording) el.textContent = t; };
  try {
    setStage('Reading file…');
    const raw = await state.engine.transcribeBlobOrFile(
      file,
      state.settings.packId,
      getDictionaryTerms(state.settings.dictionary),
      {
        onStatus: (s) => { setStage(s); showToast(s); },
        onProgress: (p) => setStage(`Transcribing… ${p <= 1 ? Math.round(p * 100) : p}%`)
      }
    );
    if (!raw || !raw.trim()) { showToast('No speech found in that file.'); return; }
    const body = await processNote(raw, state.activeMode, state.settings, (m) => showToast(m), confirmModelDownload);
    const id = uid();
    await saveEntry({
      id,
      kind: 'note',
      mode: state.activeMode,
      title: file.name.replace(/\\.[^.]+$/, ''),
      raw,
      body,
      tags: ['upload'],
      hasAudio: true,
      lang: state.settings.packId,
      createdAt: new Date().toISOString()
    });
    markPop(id);
    const mime = file.type || (/\\.(mp4|m4v|mov|webm)$/i.test(file.name) ? 'video/mp4' : 'audio/mpeg');
    await saveAudio(id, file, mime);
    showToast('File transcribed.');
    render();
  } catch (err) {
    const msg = /decode/i.test(String(err.message))
      ? "This browser could not read that file's audio. Try MP4, MP3, WAV, M4A or WebM."
      : err.message;
    showToast(msg);
  } finally {
    importBusy = false;
    setStage('Your words appear here as you speak.');
  }
}

function bindFileDropOnce() {
  if (window.__boloFileDropBound) return;
  window.__boloFileDropBound = true;
  let depth = 0;
  const highlight = (on) => document.querySelector('.recorder-card')?.classList.toggle('drop-hover', on);
  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; highlight(true); } });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; highlight(false); } });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; highlight(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) importFile(file);
  });
}

document.getElementById('audioFileInput')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) importFile(file);
});

bindFileDropOnce();'''
src = src.replace(old_handler, new_block)

old_tpl = '''    </section>

    <div class="section-head"><h2 class="section-title">Your notes</h2>'''
assert old_tpl in src, 'template anchor missing'
src = src.replace(old_tpl, '''    </section>

    <p class="drop-hint">Or drop an audio or video file anywhere on the page, and it is transcribed on-device.</p>

    <div class="section-head"><h2 class="section-title">Your notes</h2>''')
notes.write_text(src)

css = root / 'css/app.css'
ctext = css.read_text()
assert '.drop-hint' not in ctext
ctext += '''
/* File import: drop anywhere on the notes page */
.drop-hint { margin: 12px 4px 0; font-size: 12.5px; line-height: 1.5; color: var(--ink-faint); text-align: center; }
.recorder-card.drop-hover { outline: 2px dashed var(--accent); outline-offset: -2px; box-shadow: 0 0 0 6px var(--accent-tint); }
.recorder-card.drop-hover .mic-ring { animation-play-state: paused; }
'''
css.write_text(ctext)

for path, old, new in [
  (root / 'index.html', '<span class="brand-badge">v1.3</span>', '<span class="brand-badge">v1.4</span>'),
  (root / 'package.json', '"version": "1.3.4"', '"version": "1.4.0"'),
  (root / 'sw.js', "const CACHE_NAME = 'bolo-shell-v1.3.4';", "const CACHE_NAME = 'bolo-shell-v1.4.0';"),
]:
    t = path.read_text()
    assert old in t, f'{path} anchor missing'
    path.write_text(t.replace(old, new))

print('PATCH OK')
