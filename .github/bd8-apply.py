import os, pathlib, sys
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))
print('BOLO_ROOT =', root)
fails = []

def rep(path, old, new, label, count=1):
    p = root / path
    s = p.read_text()
    n = s.count(old)
    if n != count:
        fails.append(f'{label}: context matched {n}x (expected {count}) in {path}')
        return
    p.write_text(s.replace(old, new))
    print('OK', label)

# ---- 1) state.js: default for the persisted decline ----
rep('js/state.js',
    "  dismissedNotice: false\n};",
    "  dismissedNotice: false,\n  aiDeclined: false\n};",
    'state: default aiDeclined')

# ---- 2) ui.js: three-button download prompt; remember "Don't ask again" ----
rep('js/ui.js',
    "import { state } from './state.js';",
    "import { state, saveSettings } from './state.js';",
    'ui: import saveSettings')

old_confirm = """function confirmModelDownload(modelId, sizeMB) {
  return openConfirmModal(
    'Download the offline AI model?',
    `${String(modelId).replace(/-MLC$/, '')} is roughly ${sizeMB} MB, one time, stored only in this browser. Wi-Fi recommended.`,
    'Download model'
  );
}"""
new_confirm = """function openModelDownloadModal(modelId, sizeMB) {
  const backdrop = document.getElementById('confirmModal');
  const t = document.getElementById('confirmTitle');
  const b = document.getElementById('confirmBody');
  const ok = document.getElementById('confirmOk');
  const cancel = document.getElementById('confirmCancel');
  if (!backdrop) return Promise.resolve(false);
  let never = document.getElementById('confirmNever');
  if (!never) {
    never = document.createElement('button');
    never.type = 'button';
    never.id = 'confirmNever';
    never.className = 'btn btn-ghost';
    never.textContent = "Don't ask again";
    cancel.parentNode.insertBefore(never, cancel);
  }
  t.textContent = 'Download the offline AI model?';
  b.textContent = `${String(modelId).replace(/-MLC$/, '')} is roughly ${sizeMB} MB, one time, stored only in this browser. Wi-Fi recommended.`;
  ok.textContent = 'Download model';
  backdrop.hidden = false;
  cancel.focus();

  return new Promise((resolve) => {
    modalResolver = resolve;
    const close = (val) => {
      backdrop.hidden = true;
      if (never.parentNode) never.remove();
      modalResolver = null;
      resolve(val);
    };
    ok.onclick = () => close(true);
    cancel.onclick = () => close(false);
    never.onclick = () => close('never');
    backdrop.onclick = (e) => { if (e.target === backdrop) close(false); };
  });
}

async function confirmModelDownload(modelId, sizeMB) {
  const choice = await openModelDownloadModal(modelId, sizeMB);
  if (choice === 'never') {
    state.settings.aiDeclined = true;
    saveSettings();
    showToast('Okay, notes save without AI. Turn it back on anytime in Settings.');
  }
  return choice === true;
}"""
rep('js/ui.js', old_confirm, new_confirm, 'ui: three-button confirmModelDownload')

# ---- 3) llm.js: honor the persisted + session decline; skip when cached ----
rep('js/llm.js',
    "const confirmedThisSession = new Set();",
    "const confirmedThisSession = new Set();\nconst declinedThisSession = new Set();",
    'llm: declinedThisSession set')

old_block = """    if (!confirmedThisSession.has(modelId)) {
      let cached = false;
      try { cached = await isWebLLMCached(settings); } catch { cached = false; }
      if (!cached && typeof confirmDownload === 'function') {
        const ok = await confirmDownload(modelId, meta.sizeMB);
        if (!ok) throw new Error('AI model download declined; using rule-based cleanup.');
        confirmedThisSession.add(modelId);
      }
    }"""
new_block = """    if (!confirmedThisSession.has(modelId)) {
      let cached = false;
      try { cached = await isWebLLMCached(settings); } catch { cached = false; }
      if (!cached) {
        if (settings.aiDeclined || declinedThisSession.has(modelId)) {
          throw new Error('AI model download declined; using rule-based cleanup.');
        }
        if (typeof confirmDownload === 'function') {
          const ok = await confirmDownload(modelId, meta.sizeMB);
          if (!ok) {
            declinedThisSession.add(modelId);
            throw new Error('AI model download declined; using rule-based cleanup.');
          }
          confirmedThisSession.add(modelId);
        }
      }
    }"""
rep('js/llm.js', old_block, new_block, 'llm: decline-aware confirm block')

# ---- 4) settings.js: clear the decline when they pick a model or download ----
rep('js/views/settings.js',
    "    saveSettings({ webllmModel: e.target.value });",
    "    saveSettings({ webllmModel: e.target.value, aiDeclined: false });",
    'settings: model change clears decline')

rep('js/views/settings.js',
    "    try {\n      await ensureWebLLMModel(state.settings, (msg) => { btn.textContent = msg; });",
    "    try {\n      saveSettings({ aiDeclined: false });\n      await ensureWebLLMModel(state.settings, (msg) => { btn.textContent = msg; });",
    'settings: download click clears decline')

rep('js/views/settings.js',
    ": `${escapeHtml(webllmMeta.label)} · ~${webllmMeta.sizeMB} MB, one time, stored only in this browser.`}",
    ": `${escapeHtml(webllmMeta.label)} · ~${webllmMeta.sizeMB} MB, one time, stored only in this browser.${state.settings.aiDeclined ? ' You chose Don\\'t ask again, so notes save without AI until you download it here.' : ''}`}",
    'settings: status line reflects decline')

# ---- 5) sw.js + app.js: version stamp ----
rep('sw.js', "const CACHE_NAME = 'bolo-shell-v1.2.5';", "const CACHE_NAME = 'bolo-shell-v1.2.6';", 'sw: cache bump')

rep('js/app.js',
    " * sync section collapsed, motion toggle (html.fx-reduce mirrors the media query).\n",
    " * sync section collapsed, motion toggle (html.fx-reduce mirrors the media query).\n"
    " * v1.2.6: the download prompt is answered once. Don't ask again persists in\n"
    " * settings, Not now holds for the session, notes still save with rule-based\n"
    " * cleanup when AI is off, and downloading from Settings clears the choice.\n",
    'app: header note')

if fails:
    print('FAILED:')
    for f in fails:
        print(' -', f)
    sys.exit(1)
print('all patches applied OK')
