# -*- coding: utf-8 -*-
import re, os
R = os.environ.get('BOLO_ROOT', os.getcwd())
SRC = open(f'{R}/js/app.js', encoding='utf-8').read().split('\n')
def sl(a, b): return '\n'.join(SRC[a-1:b])
os.makedirs(f'{R}/js/views', exist_ok=True)

PIN_CODE = '''
async function sha256Hex(text) {
  const buf = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* Journal PIN: salted PBKDF2 (150k iterations). Legacy values were a plain
 * SHA-256 hex string; pinMatches() still accepts those and callers upgrade them. */
const PIN_ITERATIONS = 150000;

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function derivePinRecord(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PIN_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return { v: 2, salt: bytesToHex(salt), hash: bytesToHex(new Uint8Array(bits)), iterations: PIN_ITERATIONS };
}

function parsePinRecord(raw) {
  if (!raw) return null;
  if (/^[0-9a-f]{64}$/.test(raw)) return { legacy: raw };
  try {
    const p = JSON.parse(raw);
    return p && p.salt && p.hash ? p : null;
  } catch {
    return null;
  }
}

async function pinMatches(storedRaw, pin) {
  const rec = parsePinRecord(storedRaw);
  if (!rec) return { ok: false };
  if (rec.legacy) {
    return { ok: (await sha256Hex(pin)) === rec.legacy, legacy: true };
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(rec.salt), iterations: rec.iterations || PIN_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return { ok: bytesToHex(new Uint8Array(bits)) === rec.hash };
}
'''

# ---- js/state.js ----
state_js = (
"/* Bolo shared state, settings and passcode hashing. Extracted from app.js in v1.1. */\n\n"
"import { SpeechEngine } from './asr/engine.js';\n"
"import { normalizePackId } from './asr/packs.js';\n\n"
+ sl(34, 109) + '\n' + PIN_CODE + '\n'
+ "export { DEFAULT_SETTINGS, MOODS, state, saveSettings, applyTheme, sha256Hex, derivePinRecord, pinMatches };\n"
)

# ---- js/ui.js ----
ui_js = (
"/* Bolo UI helpers: icons, escaping, toasts, modals, recorder chrome. Extracted from app.js in v1.1. */\n\n"
"import { state } from './state.js';\n"
"import { getPack } from './asr/packs.js';\n"
"import { formatDuration } from './asr/helper.js';\n\n"
+ sl(118, 209) + '\n' + sl(235, 273) + '\n'
+ "export { ICONS, escapeHtml, formatAnswerWithCitations, wordCount, formatDate, greeting, uid, showToast, openConfirmModal, recorderHtml, engineChipHtml };\n"
)

# ---- js/views/notes.js ----
notes_js = (
"/* Bolo Notes view. Extracted from app.js in v1.1. */\n\n"
"import { state, saveSettings } from '../state.js';\n"
"import { ICONS, escapeHtml, greeting, uid, showToast } from '../ui.js';\n"
"import { startRecording, stopRecording, updateEngineBadge, renderEntryCard, bindEntryActions, render } from '../app.js';\n"
"import { saveEntry, saveAudio } from '../db.js';\n"
"import { searchBM25 } from '../search.js';\n"
"import { getDictionaryTerms } from '../cleanup.js';\n"
"import { getAllModes } from '../prompts.js';\n"
"import { processNote } from '../llm.js';\n"
"import { getPack, downloadPack } from '../asr/packs.js';\n"
"import { hasTinyASRWasm } from '../asr/engine.js';\n\n"
+ sl(528, 559) + '\n' + sl(561, 699) + '\n'
+ "export { renderNotesView };\n"
)

# ---- js/views/ask.js ----
ask_js = (
"/* Bolo Ask view. Extracted from app.js in v1.1. */\n\n"
"import { state } from '../state.js';\n"
"import { ICONS, escapeHtml, formatDate, formatAnswerWithCitations } from '../ui.js';\n"
"import { startRecording, stopRecording, runAskSearch, render } from '../app.js';\n\n"
+ sl(883, 952) + '\n'
+ "export { renderAskView };\n"
)

# ---- js/views/journal.js ----
journal_js = (
"/* Bolo Journal view. Extracted from app.js in v1.1. */\n\n"
"import { state, MOODS, derivePinRecord, pinMatches, saveSettings } from '../state.js';\n"
"import { escapeHtml, showToast, recorderHtml } from '../ui.js';\n"
"import { startRecording, stopRecording, render, renderEntryCard, bindEntryActions, computeStreak } from '../app.js';\n"
"import { listEntries } from '../db.js';\n"
"import { getTodayPrompt } from '../prompts.js';\n"
"import { localDayKey } from '../insights.js';\n"
"import { generateWeeklyReflection } from '../llm.js';\n\n"
+ sl(954, 1115) + '\n'
+ "export { renderJournalView };\n"
)

# ---- js/views/insights.js ----
insights_js = (
"/* Bolo Insights view. Extracted from app.js in v1.1. */\n\n"
"import { state } from '../state.js';\n"
"import { escapeHtml, showToast } from '../ui.js';\n"
"import { render } from '../app.js';\n"
"import { listEntries } from '../db.js';\n"
"import { getAllModes } from '../prompts.js';\n"
"import { computeInsights, barChartSvg, heatmapSvg, donutSvg, hbarsHtml, formatSpoken, localDayKey } from '../insights.js';\n"
"import { getPack } from '../asr/packs.js';\n\n"
+ sl(1117, 1222) + '\n'
+ "export { renderInsightsView };\n"
)

# ---- js/views/settings.js ----
settings_js = (
"/* Bolo Settings view. Extracted from app.js in v1.1. */\n\n"
"import { state, saveSettings, derivePinRecord } from '../state.js';\n"
"import { escapeHtml, showToast, openConfirmModal } from '../ui.js';\n"
"import { updateEngineBadge, render } from '../app.js';\n"
"import { getStorageUsage, cleanOrphanedAudio, exportAllData, importEntries, wipeAllData, listAllAudio } from '../db.js';\n"
"import { pushEntriesToSupabase, pullEntriesFromSupabase } from '../sync.js';\n"
"import { LANGUAGE_PACKS, isPackCached, downloadPack, deletePack } from '../asr/packs.js';\n"
"import { hasTinyASRWasm } from '../asr/engine.js';\n"
"import { supportsThreads } from '../asr/threads.js';\n\n"
+ sl(1224, 1532) + '\n'
+ "export { renderSettingsView };\n"
)

# ---- js/app.js (core) ----
app_js = (
"/* Bolo v1.1 SPA core - router, recorder, waveform, shared entry rendering.\n"
" * v1.1: module split (views/ per tab, shared state and UI helpers), PBKDF2 journal PIN,\n"
" * sync tombstones, multi-file backup export, dir=\"auto\" for RTL transcripts,\n"
" * audio object-URL cleanup, journal prompt off-by-one fix.\n"
" * Views live in ./views/*.js; shared state in ./state.js; UI helpers in ./ui.js.\n"
" */\n\n"
"import { saveEntry, listEntries, deleteEntry, saveAudio, getAudio } from './db.js';\n"
"import { searchBM25 } from './search.js';\n"
"import { getDictionaryTerms, makeTitle } from './cleanup.js';\n"
"import { getAllModes } from './prompts.js';\n"
"import { processNote } from './llm.js';\n"
"import { isPackCached, downloadPack, getPack } from './asr/packs.js';\n"
"import { getBestMimeType } from './asr/helper.js';\n"
"import { hasTinyASRWasm } from './asr/engine.js';\n"
"import { streaks } from './insights.js';\n"
"import { state, saveSettings, applyTheme } from './state.js';\n"
"import { ICONS, escapeHtml, formatDate, uid, showToast } from './ui.js';\n"
"import { renderNotesView } from './views/notes.js';\n"
"import { renderAskView } from './views/ask.js';\n"
"import { renderJournalView } from './views/journal.js';\n"
"import { renderInsightsView } from './views/insights.js';\n"
"import { renderSettingsView } from './views/settings.js';\n\n"
+ sl(211, 232) + '\n\n' + sl(274, 527) + '\n\n' + sl(701, 881) + '\n\n' + sl(1533, 1616) + '\n'
+ "\nexport { updateEngineBadge, startRecording, stopRecording, runAskSearch, downloadMarkdown, computeStreak, renderEntryCard, bindEntryActions, render };\n"
)

files = {
  'js/state.js': state_js, 'js/ui.js': ui_js, 'js/app.js': app_js,
  'js/views/notes.js': notes_js, 'js/views/ask.js': ask_js,
  'js/views/journal.js': journal_js, 'js/views/insights.js': insights_js,
  'js/views/settings.js': settings_js,
}
for p, c in files.items():
    open(f'{R}/{p}', 'w', encoding='utf-8').write(c)
print('wrote split files:', {p: len(c) for p, c in files.items()})

def patch(path, pairs, regex_pairs=()):
    p = f'{R}/{path}'
    s = open(p, encoding='utf-8').read()
    for old, new in pairs:
        assert old in s, f'{path}: missing anchor: {old[:60]!r}'
        s = s.replace(old, new, 1)
    for pat, new in regex_pairs:
        m = re.search(pat, s)
        assert m, f'{path}: regex anchor missing: {pat[:60]!r}'
        s = s[:m.start()] + new + s[m.end():]
    open(p, 'w', encoding='utf-8').write(s)
    print('patched', path)

# ---- ui.js: RTL on live transcript ----
patch('js/ui.js', [
  ('<p class="live-transcript ${rec ? \'is-recording\' : \'\'} ${state.liveTranscript ? \'has-text\' : \'\'}" id="liveTranscript">',
   '<p class="live-transcript ${rec ? \'is-recording\' : \'\'} ${state.liveTranscript ? \'has-text\' : \'\'}" dir="auto" id="liveTranscript">'),
])

# ---- app.js: RTL on entry title/body + revoke audio URL on delete ----
patch('js/app.js', [
  ('<input class="entry-title-input" data-action="title" value=',
   '<input class="entry-title-input" dir="auto" data-action="title" value='),
  ('<div class="entry-body" contenteditable="true"',
   '<div class="entry-body" dir="auto" contenteditable="true"'),
  ('      const backupAudio = backupEntry?.hasAudio ? await getAudio(id) : null;\n      await deleteEntry(id);',
   '      const backupAudio = backupEntry?.hasAudio ? await getAudio(id) : null;\n'
   '      const staleUrl = state.activeAudioUrls.get(id);\n'
   '      if (staleUrl) {\n'
   '        URL.revokeObjectURL(staleUrl);\n'
   '        state.activeAudioUrls.delete(id);\n'
   '      }\n'
   '      await deleteEntry(id);'),
])

# ---- notes.js: RTL on search ----
patch('js/views/notes.js', [
  ('<input class="input" id="notesSearch" type="search"',
   '<input class="input" id="notesSearch" type="search" dir="auto"'),
])

# ---- ask.js: RTL on question + answer ----
patch('js/views/ask.js', [
  ('<input class="input" id="askInput" type="text"',
   '<input class="input" id="askInput" type="text" dir="auto"'),
  ('<div class="ask-answer" id="askAnswerText">',
   '<div class="ask-answer" dir="auto" id="askAnswerText">'),
])

# ---- journal.js: RTL on tags + PBKDF2 unlock with legacy upgrade ----
patch('js/views/journal.js', [
  ('<input class="input" id="journalTags" style=',
   '<input class="input" id="journalTags" dir="auto" style='),
], regex_pairs=[
  (r"    document\.getElementById\('unlockForm'\)\?\.addEventListener\('submit', async \(e\) => \{[\s\S]*?\n    \}\);",
   "    document.getElementById('unlockForm')?.addEventListener('submit', async (e) => {\n"
   "      e.preventDefault();\n"
   "      const val = document.getElementById('unlockInput')?.value || '';\n"
   "      const res = await pinMatches(state.settings.journalPinHash, val);\n"
   "      if (res.ok) {\n"
   "        if (res.legacy) {\n"
   "          // upgrade the old plain SHA-256 hash to a salted PBKDF2 record\n"
   "          saveSettings({ journalPinHash: JSON.stringify(await derivePinRecord(val)) });\n"
   "        }\n"
   "        state.journalUnlocked = true;\n"
   "        render();\n"
   "      } else {\n"
   "        showToast('Incorrect passcode.');\n"
   "      }\n"
   "    });"),
])

# ---- settings.js: PIN save, PIN copy, backup export/import, labels ----
patch('js/views/settings.js', [], regex_pairs=[
  (r"  document\.getElementById\('savePinBtn'\)\?\.addEventListener\('click', async \(\) => \{[\s\S]*?\n  \}\);",
   "  document.getElementById('savePinBtn')?.addEventListener('click', async () => {\n"
   "    const pin = (document.getElementById('pinInput').value || '').trim();\n"
   "    if (pin.length < 4) return showToast('Use at least 4 characters for your passcode.');\n"
   "    saveSettings({ journalPinHash: JSON.stringify(await derivePinRecord(pin)) });\n"
   "    state.journalUnlocked = true;\n"
   "    showToast('Journal passcode saved.');\n"
   "    render();\n"
   "  });"),
  (r"  const triggerExport = async \(includeAudio\) => \{[\s\S]*?\n  \};",
   "  const extFor = (mime) => {\n"
   "    if (/mp4|m4a/i.test(mime || '')) return '.m4a';\n"
   "    if (/mpeg|mp3/i.test(mime || '')) return '.mp3';\n"
   "    if (/ogg/i.test(mime || '')) return '.ogg';\n"
   "    return '.webm';\n"
   "  };\n\n"
   "  const triggerExport = async (includeAudio) => {\n"
   "    const payload = await exportAllData({ includeAudio: false });\n"
   "    let audioFiles = [];\n"
   "    if (includeAudio) {\n"
   "      audioFiles = (await listAllAudio()).filter((a) => a.blob && a.blob.size > 0);\n"
   "      payload.includesAudio = 'separate-files';\n"
   "      payload.audio = audioFiles.map((a) => ({ id: a.id, filename: `${a.id}${extFor(a.mimeType)}`, mimeType: a.mimeType }));\n"
   "    }\n"
   "    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });\n"
   "    const url = URL.createObjectURL(blob);\n"
   "    const a = document.createElement('a');\n"
   "    a.href = url;\n"
   "    a.download = `bolo-backup-${includeAudio ? 'full-' : ''}${new Date().toISOString().slice(0, 10)}.json`;\n"
   "    a.click();\n"
   "    URL.revokeObjectURL(url);\n"
   "    // one audio file per download so a phone never builds one giant base64 string\n"
   "    for (const item of audioFiles) {\n"
   "      const au = document.createElement('a');\n"
   "      au.href = URL.createObjectURL(item.blob);\n"
   "      au.download = `${item.id}${extFor(item.mimeType)}`;\n"
   "      au.click();\n"
   "      URL.revokeObjectURL(au.href);\n"
   "      await new Promise((r) => setTimeout(r, 350));\n"
   "    }\n"
   "    showToast(includeAudio ? `Backup exported: JSON plus ${audioFiles.length} audio ${audioFiles.length === 1 ? 'file' : 'files'}.` : 'Text backup exported.');\n"
   "  };"),
  (r"  document\.getElementById\('importInput'\)\?\.addEventListener\('change', async \(e\) => \{[\s\S]*?\n  \}\);",
   "  document.getElementById('importInput')?.addEventListener('change', async (e) => {\n"
   "    const files = Array.from(e.target.files || []);\n"
   "    if (!files.length) return;\n"
   "    try {\n"
   "      const jsonFile = files.find((f) => /\\.json$/i.test(f.name)) || files.find((f) => f.type === 'application/json');\n"
   "      if (!jsonFile) throw new Error('Select the backup .json file (you can add the audio files too).');\n"
   "      const parsed = JSON.parse(await jsonFile.text());\n"
   "      const audioItems = [];\n"
   "      for (const f of files) {\n"
   "        if (f === jsonFile) continue;\n"
   "        const dot = f.name.lastIndexOf('.');\n"
   "        if (dot <= 0) continue;\n"
   "        audioItems.push({ id: f.name.slice(0, dot), blob: f, mimeType: f.type || 'audio/webm' });\n"
   "      }\n"
   "      const legacy = (parsed.audio || []).map((a) => ({ id: a.id, dataUrl: a.dataUrl, mimeType: a.mimeType }));\n"
   "      const res = await importEntries(parsed.entries || [], audioItems.concat(legacy), parsed.tombstones || []);\n"
   "      showToast(`Imported ${res.entriesImported} entries${res.audioImported ? ` and ${res.audioImported} audio files` : ''}.`);\n"
   "      render();\n"
   "    } catch (err) {\n"
   "      showToast(`Import failed: ${err.message}`);\n"
   "    }\n"
   "  });"),
])
patch('js/views/settings.js', [
  ('Stored locally as a SHA-256 hash. Protects your Journal tab and hides journal entries from Ask while locked.',
   'Stored locally as a salted PBKDF2 hash (150,000 iterations). A privacy curtain over the Journal tab, not device security: entries stay unencrypted in this browser, so use this on a device you control.'),
  ('accept="application/json" class="sr-only"',
   'accept="application/json,.json,.webm,.m4a,.mp3,.ogg,audio/*" multiple class="sr-only"'),
  ('Backups (IndexedDB v2)', 'Backups (IndexedDB v3)'),
  ('<button type="button" class="btn btn-ghost" id="wipeBtn" style="color: var(--accent); margin-left:auto;">Wipe all data</button>\n      </div>\n    </section>',
   '<button type="button" class="btn btn-ghost" id="wipeBtn" style="color: var(--accent); margin-left:auto;">Wipe all data</button>\n      </div>\n      <p class="field-help">With audio, the JSON backup downloads first and each recording follows as a separate file named by note id. To restore, select the JSON and all the audio files together.</p>\n    </section>'),
])

# ---- prompts.js: journal prompt off-by-one ----
patch('js/prompts.js', [
  ('new Date(new Date().getFullYear(), 0, 0)', 'new Date(new Date().getFullYear(), 0, 1)'),
])

print('PHASE1 OK')

# -*- coding: utf-8 -*-
import re, os
R = os.environ.get('BOLO_ROOT', os.getcwd())

def patch(path, pairs):
    p = f'{R}/{path}'
    s = open(p, encoding='utf-8').read()
    for old, new in pairs:
        assert old in s, f'{path}: missing anchor: {old[:70]!r}'
        s = s.replace(old, new, 1)
    open(p, 'w', encoding='utf-8').write(s)
    print('patched', path)

# ---- db.js: tombstone store + blob import ----
patch('js/db.js', [
  ("const DB_VERSION = 2;", "const DB_VERSION = 3;"),
  ("const STORE_AUDIO = 'audio';", "const STORE_AUDIO = 'audio';\nconst STORE_DELETED = 'deleted';"),
  ("      if (!db.objectStoreNames.contains(STORE_AUDIO)) {\n        db.createObjectStore(STORE_AUDIO, { keyPath: 'id' });\n      }\n    };",
   "      if (!db.objectStoreNames.contains(STORE_AUDIO)) {\n        db.createObjectStore(STORE_AUDIO, { keyPath: 'id' });\n      }\n      if (!db.objectStoreNames.contains(STORE_DELETED)) {\n        db.createObjectStore(STORE_DELETED, { keyPath: 'id' });\n      }\n    };"),
  ("""export async function deleteEntry(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO], 'readwrite');
    tx.objectStore(STORE_ENTRIES).delete(id);
    tx.objectStore(STORE_AUDIO).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}""",
   """export async function deleteEntry(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO, STORE_DELETED], 'readwrite');
    tx.objectStore(STORE_ENTRIES).delete(id);
    tx.objectStore(STORE_AUDIO).delete(id);
    // tombstone: sync uses this so a deletion on one device is not undone by a pull on another
    tx.objectStore(STORE_DELETED).put({ id, deletedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listTombstones() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DELETED, 'readonly');
    const req = tx.objectStore(STORE_DELETED).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(tx.error);
  });
}"""),
  ("""  return {
    app: 'bolo',
    version: 2,
    includesAudio: includeAudio,
    exportedAt: new Date().toISOString(),
    entries,
    audio
  };""",
   """  return {
    app: 'bolo',
    version: 3,
    includesAudio: includeAudio,
    exportedAt: new Date().toISOString(),
    entries,
    audio,
    tombstones: await listTombstones()
  };"""),
  ("export async function importEntries(entries, audioItems = []) {\n  if (!Array.isArray(entries)) throw new Error('Invalid backup format.');\n  const db = await openDB();\n  await new Promise((resolve, reject) => {\n    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO], 'readwrite');",
   "export async function importEntries(entries, audioItems = [], tombstones = []) {\n  if (!Array.isArray(entries)) throw new Error('Invalid backup format.');\n  const db = await openDB();\n  await new Promise((resolve, reject) => {\n    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO, STORE_DELETED], 'readwrite');"),
  ("""        if (a && a.id && a.dataUrl) {
          aStore.put({
            id: a.id,
            blob: dataUrlToBlob(a.dataUrl, a.mimeType),
            mimeType: a.mimeType || 'audio/webm',
            savedAt: a.savedAt || new Date().toISOString()
          });
        }""",
   """        if (a && a.id && (a.blob || a.dataUrl)) {
          aStore.put({
            id: a.id,
            blob: a.blob || dataUrlToBlob(a.dataUrl, a.mimeType),
            mimeType: a.mimeType || 'audio/webm',
            savedAt: a.savedAt || new Date().toISOString()
          });
        }"""),
  ("""      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return { entriesImported: entries.length, audioImported: Array.isArray(audioItems) ? audioItems.length : 0 };""",
   """      }
    }
    if (Array.isArray(tombstones) && tombstones.length) {
      const dStore = tx.objectStore(STORE_DELETED);
      for (const t of tombstones) {
        if (t && t.id) dStore.put({ id: t.id, deletedAt: t.deletedAt || new Date().toISOString() });
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return { entriesImported: entries.length, audioImported: Array.isArray(audioItems) ? audioItems.length : 0 };"""),
  ("""    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO], 'readwrite');
    tx.objectStore(STORE_ENTRIES).clear();
    tx.objectStore(STORE_AUDIO).clear();""",
   """    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO, STORE_DELETED], 'readwrite');
    tx.objectStore(STORE_ENTRIES).clear();
    tx.objectStore(STORE_AUDIO).clear();
    tx.objectStore(STORE_DELETED).clear();"""),
])

# ---- sync.js: rewrite with tombstone push/pull ----
SYNC = """/* Optional Supabase REST sync client for Bolo v1.1.
 * Disabled by default - makes zero network calls unless the user configures
 * their own Supabase Project URL and anon key in Settings.
 *
 * Expected table schema (run once in Supabase SQL Editor):
 *   create table if not exists bolo_entries (
 *     id text primary key,
 *     payload jsonb not null,
 *     updated_at timestamptz not null default now()
 *   );
 * Deletions sync as rows whose payload is { tombstone: true, deletedAt }, so a
 * note deleted on one device is not resurrected by a pull on another.
 */

import { listEntries, listTombstones, saveEntry, deleteEntry } from './db.js';

function getConfig(settings) {
  const url = (settings.supabaseUrl || '').trim().replace(/\\/+$/, '');
  const key = (settings.supabaseKey || '').trim();
  const table = (settings.supabaseTable || 'bolo_entries').trim();
  if (!url || !key) {
    throw new Error('Enter your Supabase Project URL and anon key in Settings first.');
  }
  return { url, key, table };
}

function makeHeaders(key) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal'
  };
}

export async function pushEntriesToSupabase(settings) {
  const { url, key, table } = getConfig(settings);
  const [entries, tombstones] = await Promise.all([listEntries(), listTombstones()]);
  const rows = entries.map((e) => ({
    id: e.id,
    payload: e,
    updated_at: e.updatedAt || e.createdAt || new Date().toISOString()
  }));
  rows.push(...tombstones.map((t) => ({
    id: t.id,
    payload: { tombstone: true, deletedAt: t.deletedAt },
    updated_at: t.deletedAt || new Date().toISOString()
  })));
  if (!rows.length) return 0;

  const res = await fetch(`${url}/rest/v1/${table}?on_conflict=id`, {
    method: 'POST',
    headers: makeHeaders(key),
    body: JSON.stringify(rows)
  });

  if (!res.ok) {
    throw new Error(`Sync push failed (${res.status}). Check table name and RLS policy.`);
  }
  return rows.length;
}

export async function pullEntriesFromSupabase(settings) {
  const { url, key, table } = getConfig(settings);
  const res = await fetch(`${url}/rest/v1/${table}?select=id,payload,updated_at`, {
    method: 'GET',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`
    }
  });

  if (!res.ok) {
    throw new Error(`Sync pull failed (${res.status}). Check URL, key, and RLS policy.`);
  }

  const rows = await res.json();
  const [local, tombstones] = await Promise.all([listEntries(), listTombstones()]);
  const localMap = new Map(local.map((e) => [e.id, e]));
  const tombMap = new Map(tombstones.map((t) => [t.id, new Date(t.deletedAt || 0).getTime()]));
  let merged = 0;

  for (const row of rows || []) {
    const remote = row.payload;
    if (!remote?.id) continue;

    // a tombstone row from another device: honour the deletion locally too
    if (remote.tombstone) {
      const deletedAt = new Date(remote.deletedAt || row.updated_at || 0).getTime();
      if (localMap.has(remote.id) && deletedAt >= (tombMap.get(remote.id) || 0)) {
        await deleteEntry(remote.id);
      }
      continue;
    }

    const remoteTime = new Date(remote.updatedAt || row.updated_at || remote.createdAt || 0).getTime();
    const existing = localMap.get(remote.id);
    const localTime = existing
      ? new Date(existing.updatedAt || existing.createdAt || 0).getTime()
      : -1;
    // deleted here and not edited since: do not resurrect
    if (tombMap.has(remote.id) && (tombMap.get(remote.id) || 0) >= remoteTime) continue;
    if (!existing || remoteTime > localTime) {
      await saveEntry(remote);
      merged++;
    }
  }
  return merged;
}
"""
open(f'{R}/js/sync.js', 'w', encoding='utf-8').write(SYNC)
print('wrote js/sync.js', len(SYNC))

# ---- sw.js: canonical cache busting + new module files ----
SW = """/* Service Worker for Bolo v1.1
 * App code: network-first (updates show on the next open), cache fallback offline.
 * Fonts, icons and the ~0.9 MB TinyASR wasm: cache-first, and the wasm is only
 * downloaded when offline speech is first used instead of on every first visit.
 * Same-origin asset matches ignore query strings, so ?v= cache busting is no
 * longer needed on three separate hand-edited lists.
 */
const CACHE_NAME = 'bolo-shell-v1.1.0';
const APP_SHELL = [
  './',
  './index.html',
  './landing.html',
  './privacy.html',
  './terms.html',
  './manifest.json',
  './css/app.css',
  './js/app.js',
  './js/state.js',
  './js/ui.js',
  './js/db.js',
  './js/sync.js',
  './js/search.js',
  './js/cleanup.js',
  './js/prompts.js',
  './js/llm.js',
  './js/insights.js',
  './js/asr/engine.js',
  './js/asr/worker.js',
  './js/asr/threads.js',
  './js/asr/helper.js',
  './js/asr/packs.js',
  './js/asr/tinyasr-core.js',
  './js/views/notes.js',
  './js/views/ask.js',
  './js/views/journal.js',
  './js/views/insights.js',
  './js/views/settings.js',
  './icons/icon-192.png',
  './fonts/geist.woff2',
  './fonts/geist-mono.woff2',
  './fonts/instrument-serif.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function withIsolationHeaders(response) {
  if (!response || response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const isStatic = /\\.(woff2|wasm|png|jpg|svg)$/.test(url.pathname);
  event.respondWith(isStatic ? cacheFirst(request) : networkFirst(request));
});

async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return withIsolationHeaders(cached);
  const res = await fetch(request);
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
  }
  return withIsolationHeaders(res);
}

async function networkFirst(request) {
  try {
    // On a slow connection fall back to the cached copy after 4 s.
    const res = await Promise.race([
      fetch(request),
      new Promise((resolve, reject) => setTimeout(async () => {
        const cached = await caches.match(request, { ignoreSearch: true });
        cached ? resolve(cached) : reject(new Error('timeout'));
      }, 4000))
    ]);
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
    }
    return withIsolationHeaders(res);
  } catch (err) {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return withIsolationHeaders(cached);
    if (request.mode === 'navigate') {
      const shell = await caches.match('./index.html');
      if (shell) return withIsolationHeaders(shell);
    }
    throw err;
  }
}
"""
open(f'{R}/sw.js', 'w', encoding='utf-8').write(SW)
print('wrote sw.js', len(SW))

# ---- index.html: drop hand-edited ?v= query strings ----
patch('index.html', [
  ('href="./css/app.css?v=1.0.2"', 'href="./css/app.css"'),
  ('src="./js/app.js?v=1.0.2"', 'src="./js/app.js"'),
])

# ---- prompts.js already patched ----
# ---- README ----
patch('README.md', [
  ('- **Private by design**: notes and audio live in IndexedDB in your browser. No account, no server, nothing uploaded. JSON backup and restore included.',
   '- **Private by design**: notes and audio live in IndexedDB in your browser. No account, no server, no Bolo backend. With a downloaded language model, speech never leaves your device. Without one, Bolo uses your browser\'s built-in speech service, which follows the browser vendor\'s privacy terms. JSON backup and restore included.'),
  ('| `js/app.js` | Router, recorder, waveform and all views |',
   '| `js/app.js` | Router, recorder, waveform and shared entry rendering |\n| `js/state.js`, `js/ui.js` | Shared state, settings, PBKDF2 passcode hashing and UI helpers |\n| `js/views/` | One module per tab: notes, ask, journal, insights, settings |'),
  ('| `sw.js` | Offline cache and cross-origin isolation headers |',
   '| `sw.js` | Offline cache and cross-origin isolation headers |\n| `test/`, `package.json` | Node test runner for the pure modules (`npm test`, Node 18+) |'),
  ('## Credits',
   '## License\n\nMIT for Bolo\'s own code — see [LICENSE](LICENSE). Bundled engines and fonts keep their own licenses: TinyASR (Apache-2.0), Geist and Instrument Serif (SIL Open Font License).\n\n## Credits'),
  ('Open `http://localhost:8080` in a recent Chrome, Edge, Firefox or Safari and allow the microphone.',
   'Open `http://localhost:8080` in a recent Chrome, Edge, Firefox or Safari and allow the microphone.\n\nTests for the pure modules (search, cleanup, prompts, insights) run with `npm test` on Node 18 or newer.'),
])

# ---- pages.yml: test job before deploy ----
PAGES = """name: Deploy Bolo to GitHub Pages

on:
  push:
    branches: ["main"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: false

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm test

  deploy:
    needs: test
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: "."
      - id: deployment
        uses: actions/deploy-pages@v4
"""
open(f'{R}/.github/workflows/pages.yml', 'w', encoding='utf-8').write(PAGES)
print('wrote pages.yml')

# ---- LICENSE (MIT) ----
MIT = """MIT License

Copyright (c) 2026-2027 Abhit Tomar

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
"""
open(f'{R}/LICENSE', 'w', encoding='utf-8').write(MIT)
print('wrote LICENSE')

# ---- package.json ----
PKG = """{
  "name": "bolo-web-app",
  "version": "1.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test test/"
  }
}
"""
open(f'{R}/package.json', 'w', encoding='utf-8').write(PKG)
print('wrote package.json')

# ---- tests ----
TEST = r'''import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, searchBM25 } from '../js/search.js';
import { cleanTranscript, formatRuleBased, makeTitle, applyDictionary } from '../js/cleanup.js';
import { buildNotePrompt, buildAskPrompt, getAllModes } from '../js/prompts.js';
import { computeInsights, streaks, localDayKey, entrySeconds } from '../js/insights.js';

test('tokenize keeps Unicode letters and drops stop words', () => {
  const t = tokenize('The kubernetes cluster है और यह strong');
  assert.ok(t.includes('kubernetes') && t.includes('cluster') && t.includes('है'));
  assert.ok(!t.includes('the'));
});

test('BM25 ranks the matching note first and returns a snippet', () => {
  const entries = [
    { id: 'a', title: 'Grocery list', body: 'buy milk and eggs', createdAt: '2026-01-01T10:00:00Z' },
    { id: 'b', title: 'Standup', body: 'shipping the auth service this week', createdAt: '2026-01-02T10:00:00Z' }
  ];
  const res = searchBM25(entries, 'auth service');
  assert.equal(res[0].entry.id, 'b');
  assert.ok(res[0].snippet.length > 0);
});

test('search works across scripts', () => {
  const entries = [{ id: 'x', title: 'मीटिंग', body: 'रविवार को मीटिंग है', createdAt: '2026-01-01T10:00:00Z' }];
  const res = searchBM25(entries, 'मीटिंग');
  assert.equal(res.length, 1);
});

test('cleanTranscript strips fillers and fixes punctuation', () => {
  const out = cleanTranscript('um so basically the deploy ,it failed . and then we fixed it', {});
  assert.ok(!/\bum\b/i.test(out));
  assert.ok(!/ ,/.test(out));
  assert.ok(out.endsWith('.'));
});

test('dictionary replacement is word-boundary safe', () => {
  assert.equal(applyDictionary('ebit da is fine', 'ebit da => EBITDA'), 'EBITDA is fine');
});

test('formatRuleBased todos, first word capitalised', () => {
  const out = formatRuleBased('call ravi. ship the build.', 'todos', {});
  assert.equal(out, '- [ ] Call ravi\n- [ ] ship the build');
});

test('makeTitle truncates long first lines', () => {
  assert.equal(makeTitle('x'.repeat(80)).length, 57);
});

test('custom modes flow into prompts', () => {
  const modes = getAllModes([{ id: 'c1', label: 'LinkedIn post', prompt: 'Make it punchy' }]);
  assert.ok(modes.some((m) => m.id === 'c1'));
  const p = buildNotePrompt('c1', 'raw text', '', [], [{ id: 'c1', label: 'LinkedIn post', prompt: 'Make it punchy' }]);
  assert.ok(p.system.includes('Make it punchy'));
});

test('ask prompt embeds numbered notes', () => {
  const p = buildAskPrompt('what did I say?', [
    { entry: { createdAt: '2026-01-01T10:00:00Z', title: 'Note', body: 'hello' }, snippet: 'hello' }
  ]);
  assert.ok(p.user.includes('[1]') && p.user.includes('hello'));
});

test('streaks and day keys', () => {
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(localDayKey(new Date())));
  const s = streaks([{ createdAt: new Date().toISOString() }]);
  assert.equal(s.current, 1);
});

test('insights compute', () => {
  const now = new Date().toISOString();
  const entries = [
    { kind: 'note', body: 'one two three four', createdAt: now, mode: 'clean' },
    { kind: 'journal', body: 'felt good', mood: 'Calm', createdAt: now }
  ];
  const ins = computeInsights(entries, { days: 7 });
  assert.equal(ins.total, 2);
  assert.equal(ins.journal, 1);
  assert.equal(ins.daily.length, 7);
  assert.equal(ins.todoOpen, 0);
});

test('entry seconds fall back to the WPM estimate', () => {
  assert.ok(entrySeconds({ body: 'word '.repeat(130), raw: '' }) >= 55);
});'''
os.makedirs(f'{R}/test', exist_ok=True)
open(f'{R}/test/core.test.mjs', 'w', encoding='utf-8').write(TEST + '\n')
print('wrote test/core.test.mjs')
print('PHASE2 OK')
print("APPLY OK")
