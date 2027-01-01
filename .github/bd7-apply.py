import os, pathlib, sys
root = pathlib.Path(os.environ.get('BOLO_ROOT', '/tmp/bolo-fresh'))
fails = []
def rep(rel, old, new, count=1):
    p = root / rel
    s = p.read_text()
    n = s.count(old)
    if n != count:
        fails.append(f'{rel}: expected {count} of {old[:60]!r}, found {n}')
        return
    p.write_text(s.replace(old, new))

# ---------- js/llm.js ----------
rep('js/llm.js', "let webllmEngine = null;\n", """let webllmEngine = null;
let webllmLoadedId = null;
const confirmedThisSession = new Set();

export const WEBLLM_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B', sizeMB: 800 },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B', sizeMB: 400 }
];

function webllmModelId(settings) {
  const known = WEBLLM_MODELS.some((m) => m.id === settings.webllmModel);
  return known ? settings.webllmModel : WEBLLM_MODELS[0].id;
}

/* WebLLM progress lines are long multi-sentence strings; keep the toast readable. */
function shapeProgress(text) {
  const t = String(text || '');
  const pct = (t.match(/(\\d+%)/) || [])[1] || '';
  if (/finish|ready/i.test(t)) return 'AI model ready.';
  if (/fetch/i.test(t)) return pct ? `Downloading AI model… ${pct}` : 'Downloading AI model…';
  return pct ? `Loading AI model… ${pct}` : 'Loading AI model…';
}

function webllmCacheKey(modelId) {
  return modelId.replace(/-MLC$/, '').toLowerCase();
}

export async function isWebLLMCached(settings) {
  try {
    const key = webllmCacheKey(webllmModelId(settings));
    const names = await caches.keys();
    return names.some((n) => n.toLowerCase().includes(key));
  } catch {
    return false;
  }
}

export async function ensureWebLLMModel(settings, onProgress) {
  const modelId = webllmModelId(settings);
  if (webllmEngine && webllmLoadedId === modelId) return webllmEngine;
  if (webllmEngine) {
    try { await webllmEngine.unload(); } catch { /* older builds have no unload */ }
    webllmEngine = null;
    webllmLoadedId = null;
  }
  const webllm = await import('https://esm.run/@mlc-ai/web-llm');
  webllmEngine = await webllm.CreateMLCEngine(modelId, {
    initProgressCallback: (info) => {
      if (onProgress) onProgress(shapeProgress(info.text));
    }
  });
  webllmLoadedId = modelId;
  return webllmEngine;
}

export async function removeWebLLMModel(settings) {
  try {
    const key = webllmCacheKey(webllmModelId(settings));
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.toLowerCase().includes(key)).map((n) => caches.delete(n)));
  } catch { /* cache API unavailable */ }
  if (webllmEngine) {
    try { await webllmEngine.unload(); } catch { /* ignore */ }
  }
  webllmEngine = null;
  webllmLoadedId = null;
}
""")

rep('js/llm.js', """async function callWebLLM(settings, system, user, onProgress) {
  const modelId = settings.webllmModel || 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
  if (!webllmEngine) {
    const webllm = await import('https://esm.run/@mlc-ai/web-llm');
    webllmEngine = await webllm.CreateMLCEngine(modelId, {
      initProgressCallback: (info) => {
        if (onProgress) onProgress(info.text || 'Loading local AI model…');
      }
    });
  }

  const reply = await webllmEngine.chat.completions.create({""", """async function callWebLLM(settings, system, user, onProgress, confirmDownload) {
  const modelId = webllmModelId(settings);
  if (!webllmEngine || webllmLoadedId !== modelId) {
    const meta = WEBLLM_MODELS.find((m) => m.id === modelId) || WEBLLM_MODELS[0];
    if (!confirmedThisSession.has(modelId)) {
      let cached = false;
      try { cached = await isWebLLMCached(settings); } catch { cached = false; }
      if (!cached && typeof confirmDownload === 'function') {
        const ok = await confirmDownload(modelId, meta.sizeMB);
        if (!ok) throw new Error('AI model download declined; using rule-based cleanup.');
        confirmedThisSession.add(modelId);
      }
    }
    await ensureWebLLMModel(settings, onProgress);
  }

  const reply = await webllmEngine.chat.completions.create({""")

rep('js/llm.js', "async function runLLM(settings, system, user, onProgress) {",
    "async function runLLM(settings, system, user, onProgress, confirmDownload) {")
rep('js/llm.js', "  if (provider === 'webllm') return callWebLLM(settings, system, user, onProgress);",
    "  if (provider === 'webllm') return callWebLLM(settings, system, user, onProgress, confirmDownload);")
rep('js/llm.js', "export async function processNote(raw, mode, settings, onProgress) {",
    "export async function processNote(raw, mode, settings, onProgress, confirmDownload) {")
rep('js/llm.js', "    const result = await runLLM(settings, system, user, onProgress);",
    "    const result = await runLLM(settings, system, user, onProgress, confirmDownload);")
rep('js/llm.js', "export async function answerQuestion(question, results, settings, onProgress) {",
    "export async function answerQuestion(question, results, settings, onProgress, confirmDownload) {")
rep('js/llm.js', "      const ans = await runLLM(settings, system, user, onProgress);",
    "      const ans = await runLLM(settings, system, user, onProgress, confirmDownload);")
rep('js/llm.js', "export async function generateWeeklyReflection(entries, settings, onProgress) {",
    "export async function generateWeeklyReflection(entries, settings, onProgress, confirmDownload) {")
rep('js/llm.js', "      const text = await runLLM(settings, system, user, onProgress);",
    "      const text = await runLLM(settings, system, user, onProgress, confirmDownload);")

# ---------- js/ui.js ----------
rep('js/ui.js', "function escapeHtml(str) {", """function confirmModelDownload(modelId, sizeMB) {
  return openConfirmModal(
    'Download the offline AI model?',
    `${String(modelId).replace(/-MLC$/, '')} is roughly ${sizeMB} MB, one time, stored only in this browser. Wi-Fi recommended.`,
    'Download model'
  );
}

function escapeHtml(str) {""")
rep('js/ui.js', "export { ICONS, escapeHtml, formatAnswerWithCitations, wordCount, formatDate, greeting, uid, showToast, openConfirmModal, recorderHtml, engineChipHtml, modalResolver };",
    "export { ICONS, escapeHtml, formatAnswerWithCitations, wordCount, formatDate, greeting, uid, showToast, openConfirmModal, confirmModelDownload, recorderHtml, engineChipHtml, modalResolver };")

# ---------- js/app.js ----------
rep('js/app.js', """ * v1.2.4: thinking orbs cover the whole stop-to-save wait (transcription finalize,
 * recorder flush, save), held at least 600 ms so they read as feedback.
""", """ * v1.2.4: thinking orbs cover the whole stop-to-save wait (transcription finalize,
 * recorder flush, save), held at least 600 ms so they read as feedback.
 * v1.2.5: AI model downloads are sized and confirmed before they start, WebLLM
 * progress is shaped into a short toast, 0.5B model option, Settings model card,
 * sync section collapsed, motion toggle (html.fx-reduce mirrors the media query).
""")
rep('js/app.js', "import { ICONS, escapeHtml, formatDate, uid, showToast, wordCount, modalResolver } from './ui.js';",
    "import { ICONS, escapeHtml, formatDate, uid, showToast, wordCount, modalResolver, confirmModelDownload } from './ui.js';")
rep('js/app.js', "const body = await processNote(raw, chosenMode, state.settings, (msg) => showToast(msg));",
    "const body = await processNote(raw, chosenMode, state.settings, (msg) => showToast(msg), confirmModelDownload);")
rep('js/app.js', "state.askAnswer = await answerQuestion(question, results, state.settings, (m) => showToast(m));",
    "state.askAnswer = await answerQuestion(question, results, state.settings, (m) => showToast(m), confirmModelDownload);")
rep('js/app.js', "target.body = await processNote(target.raw || target.body, newMode, state.settings, (m) => showToast(m));",
    "target.body = await processNote(target.raw || target.body, newMode, state.settings, (m) => showToast(m), confirmModelDownload);")
rep('js/app.js', "state.route = parseRoute();\napplyTheme();",
    "state.route = parseRoute();\napplyTheme();\ndocument.documentElement.classList.toggle('fx-reduce', !!state.settings.reduceMotion);")

# ---------- js/views/notes.js ----------
rep('js/views/notes.js', "import { ICONS, escapeHtml, greeting, uid, showToast, recorderHtml, engineChipHtml } from '../ui.js';",
    "import { ICONS, escapeHtml, greeting, uid, showToast, recorderHtml, engineChipHtml, confirmModelDownload } from '../ui.js';")
rep('js/views/notes.js', "const body = await processNote(raw, state.activeMode, state.settings, (m) => showToast(m));",
    "const body = await processNote(raw, state.activeMode, state.settings, (m) => showToast(m), confirmModelDownload);")

# ---------- js/views/journal.js ----------
rep('js/views/journal.js', "import { escapeHtml, showToast, recorderHtml } from '../ui.js';",
    "import { escapeHtml, showToast, recorderHtml, confirmModelDownload } from '../ui.js';")
rep('js/views/journal.js', "state.reflectionText = await generateWeeklyReflection(recent, state.settings, (m) => showToast(m));",
    "state.reflectionText = await generateWeeklyReflection(recent, state.settings, (m) => showToast(m), confirmModelDownload);")

# ---------- js/views/settings.js ----------
rep('js/views/settings.js', "import { supportsThreads } from '../asr/threads.js';",
    "import { supportsThreads } from '../asr/threads.js';\nimport { WEBLLM_MODELS, isWebLLMCached, ensureWebLLMModel, removeWebLLMModel } from '../llm.js';")
rep('js/views/settings.js', "  const isolated = supportsThreads();",
    """  const isolated = supportsThreads();
  const webllmCached = state.settings.aiProvider === 'webllm' ? await isWebLLMCached(state.settings) : false;
  const webllmMeta = WEBLLM_MODELS.find((m) => m.id === (state.settings.webllmModel || WEBLLM_MODELS[0].id)) || WEBLLM_MODELS[0];""")
rep('js/views/settings.js', "WebLLM in browser (Qwen2.5 1.5B)", "WebLLM in browser (on-device model)")
rep('js/views/settings.js', """        </select>
      </div>
      <div id="openaiFields" ${state.settings.aiProvider === 'openai' ? '' : 'hidden'}>""",
"""        </select>
      </div>
      <div id="webllmFields" ${state.settings.aiProvider === 'webllm' ? '' : 'hidden'}>
        <label class="field-label" for="webllmModelSelect">Local model</label>
        <select class="select" id="webllmModelSelect">
          ${WEBLLM_MODELS.map((m) => `<option value="${m.id}" ${webllmMeta.id === m.id ? 'selected' : ''}>${m.label} · ~${m.sizeMB} MB download</option>`).join('')}
        </select>
        <p class="field-help" id="webllmStatus">${webllmCached ? `<strong>${escapeHtml(webllmMeta.label)} is downloaded and runs on this device.</strong>` : `${escapeHtml(webllmMeta.label)} · ~${webllmMeta.sizeMB} MB, one time, stored only in this browser.`}</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="webllmDlBtn">${webllmCached ? 'Re-download' : 'Download model'}</button>
          <button type="button" class="btn btn-ghost btn-sm" id="webllmRmBtn">Remove model</button>
        </div>
      </div>
      <div id="openaiFields" ${state.settings.aiProvider === 'openai' ? '' : 'hidden'}>""")
rep('js/views/settings.js', """      customRules: document.getElementById('customRules').value
    });
    showToast('Settings saved.');""",
"""      customRules: document.getElementById('customRules').value,
      webllmModel: document.getElementById('webllmModelSelect')?.value || state.settings.webllmModel,
      reduceMotion: !!document.getElementById('reduceMotionChk')?.checked
    });
    document.documentElement.classList.toggle('fx-reduce', !!document.getElementById('reduceMotionChk')?.checked);
    showToast('Settings saved.');""")
rep('js/views/settings.js', """  document.getElementById('aiProvider')?.addEventListener('change', (e) => {
    const box = document.getElementById('openaiFields');
    if (box) box.hidden = e.target.value !== 'openai';
  });
""",
"""  document.getElementById('aiProvider')?.addEventListener('change', (e) => {
    const box = document.getElementById('openaiFields');
    if (box) box.hidden = e.target.value !== 'openai';
    const wbox = document.getElementById('webllmFields');
    if (wbox) wbox.hidden = e.target.value !== 'webllm';
  });

  document.getElementById('webllmModelSelect')?.addEventListener('change', (e) => {
    saveSettings({ webllmModel: e.target.value });
    render();
  });

  document.getElementById('webllmDlBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Loading…';
    try {
      await ensureWebLLMModel(state.settings, (msg) => { btn.textContent = msg; });
      showToast('AI model saved. Bolo can now write without a server.');
    } catch (err) {
      showToast(`AI model download failed: ${err.message}`);
    }
    render();
  });

  document.getElementById('webllmRmBtn')?.addEventListener('click', async () => {
    await removeWebLLMModel(state.settings);
    showToast('AI model removed from this browser.');
    render();
  });

""")
rep('js/views/settings.js', """    <section class="card settings-grid">
      <h2 class="card-title">Journal Passcode Lock</h2>""",
"""    <section class="card settings-grid">
      <h2 class="card-title">Motion</h2>
      <label style="display:flex; gap:10px; align-items:center;">
        <input type="checkbox" id="reduceMotionChk" ${state.settings.reduceMotion ? 'checked' : ''} />
        <span>Reduce decorative animations (mic glow, wave bars, orbs)</span>
      </label>
      <p class="field-help">Also follows the device reduce-motion setting automatically.</p>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Journal Passcode Lock</h2>""")
rep('js/views/settings.js', """    <section class="card settings-grid">
      <h2 class="card-title">Optional Cloud Sync (Bring Your Own Supabase)</h2>""",
"""    <details class="card settings-grid">
      <summary class="card-title">Optional Cloud Sync (Bring Your Own Supabase)</summary>""")
rep('js/views/settings.js', """    </section>
  `;""", """    </details>
  `;""")

# ---------- js/effects.js ----------
rep('js/effects.js', """export function fxOrbsAfter(selector) {
  const anchor""",
"""export function fxOrbsAfter(selector) {
  if (document.documentElement.classList.contains('fx-reduce')) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const anchor""")

# ---------- css/app.css ----------
rep('css/app.css', """.toast {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 110;
  display: flex; align-items: center; gap: 12px; max-width: min(92vw, 460px);
  padding: 12px 14px 12px 18px; border-radius: 999px;""",
""".toast {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 110;
  display: flex; align-items: center; gap: 12px; max-width: min(92vw, 420px);
  max-height: 34vh; overflow: auto; word-break: break-word;
  padding: 12px 14px 12px 18px; border-radius: 16px;""")
rep('css/app.css', """@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}""",
"""@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}

/* Manual motion toggle (Settings > Motion) mirrors the system preference above. */
html.fx-reduce *, html.fx-reduce *::before, html.fx-reduce *::after { animation: none !important; transition: none !important; }
html.fx-reduce .fx-bars { display: none; }
summary.card-title { list-style: none; cursor: pointer; }
summary.card-title::-webkit-details-marker { display: none; }""")

# ---------- sw.js ----------
rep('sw.js', "const CACHE_NAME = 'bolo-shell-v1.2.0';", "const CACHE_NAME = 'bolo-shell-v1.2.5';")

if fails:
    print('FAILED:')
    print('\n'.join(fails))
    sys.exit(1)
print('all patches applied OK')
