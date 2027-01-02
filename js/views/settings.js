/* Bolo Settings view. Extracted from app.js in v1.1. */

import { state, saveSettings, derivePinRecord } from '../state.js';
import { escapeHtml, showToast, openConfirmModal } from '../ui.js';
import { fxShake, fxDoneTick } from '../effects.js';
import { updateEngineBadge, render } from '../app.js';
import { getStorageUsage, cleanOrphanedAudio, exportAllData, importEntries, wipeAllData, listAllAudio } from '../db.js';
import { pushEntriesToSupabase, pullEntriesFromSupabase } from '../sync.js';
import { LANGUAGE_PACKS, isPackCached, downloadPack, deletePack } from '../asr/packs.js';
import { hasTinyASRWasm } from '../asr/engine.js';
import { supportsThreads } from '../asr/threads.js';
import { WEBLLM_MODELS, isWebLLMCached, ensureWebLLMModel, removeWebLLMModel } from '../llm.js';

async function renderSettingsView(main) {
  const packStatuses = await Promise.all(
    LANGUAGE_PACKS.map(async (p) => ({ ...p, cached: await isPackCached(p.id) }))
  );
  const isolated = supportsThreads();
  const webllmCached = state.settings.aiProvider === 'webllm' ? await isWebLLMCached(state.settings) : false;
  const webllmMeta = WEBLLM_MODELS.find((m) => m.id === (state.settings.webllmModel || WEBLLM_MODELS[0].id)) || WEBLLM_MODELS[0];
  const wasmOk = await hasTinyASRWasm();
  const customModes = state.settings.customModes || [];
  const usage = await getStorageUsage();
  const fmtMB = (b) => b == null ? '—' : `${(b / (1024 * 1024)).toFixed(2)} MB`;

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Settings</h1>
        <p class="page-subtitle">Languages, modes, privacy and backups.</p>
      </div>
    </div>

    <section class="card settings-grid">
      <h2 class="card-title">Speech language</h2>
      <select class="select" id="langSelect" aria-label="Speech language">
        ${packStatuses.map((p) => `<option value="${p.id}" ${state.settings.packId === p.id ? 'selected' : ''}>${escapeHtml(p.label)}${p.cached ? ' · offline' : ''}</option>`).join('')}
      </select>
      ${(() => {
        const cur = packStatuses.find((p) => p.id === state.settings.packId) || packStatuses[0];
        return `<div class="status-row">
          <span>${cur.cached ? '<strong>Offline model ready.</strong> Dictation runs on this device.' : `Offline model not downloaded <span class="pack-meta">· ${cur.sizeMB} MB, one time</span>`}</span>
          ${cur.cached
            ? `<button type="button" class="btn btn-ghost btn-sm" data-del-pack="${cur.id}">Remove</button>`
            : (wasmOk ? `<button type="button" class="btn btn-primary btn-sm" data-dl-pack="${cur.id}">Download</button>` : '<strong>Not supported here</strong>')}
        </div>`;
      })()}
      <p class="field-help">${wasmOk ? 'Without the model, Bolo uses your browser’s online speech recognition. Languages sharing a model download it only once.' : 'This browser can’t run the offline engine (needs WebAssembly SIMD). Use a recent Chrome, Edge, Firefox or Safari.'}</p>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">AI writing, dictionary &amp; voice shortcuts</h2>
      <div>
        <label class="field-label" for="aiProvider">Provider</label>
        <select class="select" id="aiProvider">
          <option value="off" ${state.settings.aiProvider === 'off' ? 'selected' : ''}>Off (instant rule-based cleanup)</option>
          <option value="webllm" ${state.settings.aiProvider === 'webllm' ? 'selected' : ''}>WebLLM in browser (on-device model)</option>
          <option value="openai" ${state.settings.aiProvider === 'openai' ? 'selected' : ''}>OpenAI-compatible server (Ollama, LM Studio)</option>
        </select>
      </div>
      <div id="webllmFields" ${state.settings.aiProvider === 'webllm' ? '' : 'hidden'}>
        <label class="field-label" for="webllmModelSelect">Local model</label>
        <select class="select" id="webllmModelSelect">
          ${WEBLLM_MODELS.map((m) => `<option value="${m.id}" ${webllmMeta.id === m.id ? 'selected' : ''}>${m.label} · ~${m.sizeMB} MB download</option>`).join('')}
        </select>
        <p class="field-help" id="webllmStatus">${webllmCached ? `<strong>${escapeHtml(webllmMeta.label)} is downloaded and runs on this device.</strong>` : `${escapeHtml(webllmMeta.label)} · ~${webllmMeta.sizeMB} MB, one time, stored only in this browser.${state.settings.aiDeclined ? ' You chose Don\'t ask again, so notes save without AI until you download it here.' : ''}`}</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn btn-sm" id="webllmDlBtn">${webllmCached ? 'Re-download' : 'Download model'}</button>
          <button type="button" class="btn btn-ghost btn-sm" id="webllmRmBtn">Remove model</button>
        </div>
      </div>
      <div id="openaiFields" ${state.settings.aiProvider === 'openai' ? '' : 'hidden'}>
        <label class="field-label" for="openaiUrl">Server Base URL</label>
        <input class="input" id="openaiUrl" value="${escapeHtml(state.settings.openaiUrl)}" placeholder="http://localhost:11434/v1" />
        <label class="field-label" for="openaiModel" style="margin-top:8px;">Model Name</label>
        <input class="input" id="openaiModel" value="${escapeHtml(state.settings.openaiModel)}" placeholder="qwen2.5:1.5b" />
        <label class="field-label" for="openaiKey" style="margin-top:8px;">API Key (optional)</label>
        <input class="input" id="openaiKey" type="password" value="${escapeHtml(state.settings.openaiKey)}" />
      </div>
      <div>
        <label class="field-label" for="dictionary">Personal dictionary (one per line, optional <code>heard =&gt; spelled</code>)</label>
        <textarea class="textarea" id="dictionary" placeholder="kubernetes&#10;ebit da => EBITDA">${escapeHtml(state.settings.dictionary)}</textarea>
      </div>
      <div>
        <label class="field-label" for="shortcuts">Voice shortcuts (<code>phrase =&gt; expansion</code>, one per line)</label>
        <textarea class="textarea" id="shortcuts" placeholder="my email => you@example.com&#10;my sign-off => Best regards,">${escapeHtml(state.settings.shortcuts)}</textarea>
      </div>
      <div>
        <label class="field-label" for="customRules">Custom writing rules</label>
        <textarea class="textarea" id="customRules" placeholder="Use British English. Keep bullet points under 12 words.">${escapeHtml(state.settings.customRules)}</textarea>
      </div>
      <div>
        <button type="button" class="btn btn-primary" id="saveSettingsBtn">Save preferences</button>
      </div>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Custom Note Modes</h2>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${customModes.length ? customModes.map((m) => `
          <div class="custom-mode-row">
            <div>
              <div class="pack-name">${escapeHtml(m.label)}</div>
              <div class="field-help">${escapeHtml(m.prompt)}</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-del-mode="${escapeHtml(m.id)}">Remove</button>
          </div>
        `).join('') : `<p class="field-help">No custom modes yet. Add one below (e.g., LinkedIn post, Meeting recap).</p>`}
      </div>
      <div style="display:grid; gap:8px; margin-top:6px;">
        <input class="input" id="newModeLabel" placeholder="Mode name (e.g., LinkedIn post)" />
        <textarea class="textarea" id="newModePrompt" placeholder="Instruction prompt (e.g., Turn this transcript into a concise LinkedIn post with short lines.)"></textarea>
        <div><button type="button" class="btn btn-sm" id="addModeBtn">Add custom mode</button></div>
      </div>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Motion</h2>
      <label style="display:flex; gap:10px; align-items:center;">
        <input type="checkbox" id="reduceMotionChk" ${state.settings.reduceMotion ? 'checked' : ''} />
        <span>Reduce decorative animations (mic glow, wave bars, orbs)</span>
      </label>
      <p class="field-help">Also follows the device reduce-motion setting automatically.</p>
    </section>

    <section class="card settings-grid">
    <section class="card settings-grid">
      <h2 class="card-title">Recording</h2>
      <label style="display:flex; gap:10px; align-items:center;">
        <input type="checkbox" id="autoStopChk" ${state.settings.autoStop ? 'checked' : ''} />
        <span>Stop and save automatically when I stop talking</span>
      </label>
      <p class="field-help">Saves about 5 seconds after speech ends. Leave it off to always stop by hand.</p>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Journal Passcode Lock</h2>
      <p class="field-help">Stored locally as a salted PBKDF2 hash (150,000 iterations). A privacy curtain over the Journal tab, not device security: entries stay unencrypted in this browser, so use this on a device you control.</p>
      <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
        <input class="input" id="pinInput" type="password" inputmode="numeric" style="max-width:200px;" placeholder="Set 4–8 digit PIN" />
        <button type="button" class="btn btn-sm" id="savePinBtn">${state.settings.journalPinHash ? 'Update PIN' : 'Enable PIN'}</button>
        ${state.settings.journalPinHash ? `<button type="button" class="btn btn-ghost btn-sm" id="clearPinBtn">Remove PIN</button>` : ''}
      </div>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Local Database &amp; Backups (IndexedDB v3)</h2>
      <div class="status-row">
        <span><strong>${usage.entryCount}</strong> entries · <strong>${usage.audioCount}</strong> audio files (${fmtMB(usage.audioBytes)})</span>
        <span style="font-family:var(--font-mono); font-size:12px; color:var(--ink-muted);">Quota: ${fmtMB(usage.usedBytes)} / ${fmtMB(usage.quotaBytes)}</span>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button type="button" class="btn" id="exportBtn">Export text JSON</button>
        <button type="button" class="btn" id="exportFullBtn">Export text + audio</button>
        <label class="btn" for="importInput">
          Import backup
          <input type="file" id="importInput" accept="application/json,.json,.webm,.m4a,.mp3,.ogg,audio/*" multiple class="sr-only" />
        </label>
        <button type="button" class="btn btn-ghost btn-sm" id="cleanOrphansBtn">Clean unused audio</button>
        <button type="button" class="btn btn-ghost" id="wipeBtn" style="color: var(--accent); margin-left:auto;">Wipe all data</button>
      </div>
      <p class="field-help">With audio, the JSON backup downloads first and each recording follows as a separate file named by note id. To restore, select the JSON and all the audio files together.</p>
    </section>

    <details class="card settings-grid">
      <summary class="card-title">Optional Cloud Sync (Bring Your Own Supabase)</summary>
      <p class="field-help">Off by default. Bolo sends zero data anywhere unless you configure your own Supabase project table (<code>bolo_entries</code>).</p>
      <div style="display:grid; gap:8px;">
        <input class="input" id="sbUrl" value="${escapeHtml(state.settings.supabaseUrl)}" placeholder="https://your-project.supabase.co" />
        <input class="input" id="sbKey" type="password" value="${escapeHtml(state.settings.supabaseKey)}" placeholder="Supabase anon key" />
        <input class="input" id="sbTable" value="${escapeHtml(state.settings.supabaseTable || 'bolo_entries')}" placeholder="Table name (bolo_entries)" />
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button type="button" class="btn btn-sm" id="saveSbBtn">Save sync config</button>
        <button type="button" class="btn btn-sm" id="sbPushBtn">Push entries</button>
        <button type="button" class="btn btn-sm" id="sbPullBtn">Pull &amp; merge</button>
      </div>
    </details>
  `;

  document.getElementById('reloadIsolationBtn')?.addEventListener('click', () => location.reload());

  document.getElementById('aiProvider')?.addEventListener('change', (e) => {
    const box = document.getElementById('openaiFields');
    if (box) box.hidden = e.target.value !== 'openai';
    const wbox = document.getElementById('webllmFields');
    if (wbox) wbox.hidden = e.target.value !== 'webllm';
  });

  document.getElementById('webllmModelSelect')?.addEventListener('change', (e) => {
    saveSettings({ webllmModel: e.target.value, aiDeclined: false });
    render();
  });

  document.getElementById('webllmDlBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Loading…';
    try {
      saveSettings({ aiDeclined: false });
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


  document.getElementById('saveSettingsBtn')?.addEventListener('click', () => {
    const urlInput = document.getElementById('openaiUrl');
    const urlVal = urlInput.value.trim();
    if (document.getElementById('aiProvider').value === 'openai' && urlVal && !/^https?:\/\//i.test(urlVal)) {
      fxShake(urlInput);
      showToast('Server Base URL must start with http:// or https://.');
      return;
    }
    saveSettings({
      aiProvider: document.getElementById('aiProvider').value,
      openaiUrl: document.getElementById('openaiUrl').value.trim(),
      openaiModel: document.getElementById('openaiModel').value.trim(),
      openaiKey: document.getElementById('openaiKey').value.trim(),
      dictionary: document.getElementById('dictionary').value,
      shortcuts: document.getElementById('shortcuts').value,
      customRules: document.getElementById('customRules').value,
      webllmModel: document.getElementById('webllmModelSelect')?.value || state.settings.webllmModel,
      reduceMotion: !!document.getElementById('reduceMotionChk')?.checked,
      autoStop: !!document.getElementById('autoStopChk')?.checked
    });
    document.documentElement.classList.toggle('fx-reduce', !!document.getElementById('reduceMotionChk')?.checked);
    fxDoneTick(document.getElementById('saveSettingsBtn'));
    showToast('Settings saved.');
  });

  document.getElementById('addModeBtn')?.addEventListener('click', () => {
    const label = document.getElementById('newModeLabel').value.trim();
    const prompt = document.getElementById('newModePrompt').value.trim();
    if (!label || !prompt) {
      fxShake(document.getElementById('newModeLabel'));
      fxShake(document.getElementById('newModePrompt'));
      return showToast('Enter both a mode name and prompt.');
    }
    const id = `custom-${Date.now()}`;
    saveSettings({ customModes: [...(state.settings.customModes || []), { id, label, prompt }] });
    showToast('Custom mode added.');
    render();
  });

  main.querySelectorAll('[data-del-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delMode;
      saveSettings({ customModes: (state.settings.customModes || []).filter((m) => m.id !== id) });
      if (state.activeMode === id) state.activeMode = 'clean';
      if (state.filterMode === id) state.filterMode = 'all';
      render();
    });
  });

  document.getElementById('savePinBtn')?.addEventListener('click', async () => {
    const pin = (document.getElementById('pinInput').value || '').trim();
    if (pin.length < 4) return showToast('Use at least 4 characters for your passcode.');
    saveSettings({ journalPinHash: JSON.stringify(await derivePinRecord(pin)) });
    state.journalUnlocked = true;
    showToast('Journal passcode saved.');
    render();
  });

  document.getElementById('clearPinBtn')?.addEventListener('click', () => {
    saveSettings({ journalPinHash: '' });
    state.journalUnlocked = false;
    showToast('Journal passcode removed.');
    render();
  });

  document.getElementById('langSelect')?.addEventListener('change', async (e) => {
    saveSettings({ packId: e.target.value });
    await updateEngineBadge();
    render();
  });

  main.querySelectorAll('[data-use-pack]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveSettings({ packId: btn.dataset.usePack });
      updateEngineBadge();
      render();
    });
  });

  main.querySelectorAll('[data-dl-pack]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.dlPack;
      btn.disabled = true;
      btn.textContent = '…';
      try {
        await downloadPack(id, (pct) => { btn.textContent = `${pct}%`; });
        showToast('Model saved. Dictation now works offline.');
        await updateEngineBadge();
      } catch (err) {
        showToast(err.message);
      }
      render();
    });
  });

  main.querySelectorAll('[data-del-pack]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deletePack(btn.dataset.delPack);
      showToast('Pack removed.');
      render();
    });
  });

  const extFor = (mime) => {
    if (/mp4|m4a/i.test(mime || '')) return '.m4a';
    if (/mpeg|mp3/i.test(mime || '')) return '.mp3';
    if (/ogg/i.test(mime || '')) return '.ogg';
    return '.webm';
  };

  const triggerExport = async (includeAudio) => {
    const payload = await exportAllData({ includeAudio: false });
    let audioFiles = [];
    if (includeAudio) {
      audioFiles = (await listAllAudio()).filter((a) => a.blob && a.blob.size > 0);
      payload.includesAudio = 'separate-files';
      payload.audio = audioFiles.map((a) => ({ id: a.id, filename: `${a.id}${extFor(a.mimeType)}`, mimeType: a.mimeType }));
    }
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bolo-backup-${includeAudio ? 'full-' : ''}${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    // one audio file per download so a phone never builds one giant base64 string
    for (const item of audioFiles) {
      const au = document.createElement('a');
      au.href = URL.createObjectURL(item.blob);
      au.download = `${item.id}${extFor(item.mimeType)}`;
      au.click();
      URL.revokeObjectURL(au.href);
      await new Promise((r) => setTimeout(r, 350));
    }
    showToast(includeAudio ? `Backup exported: JSON plus ${audioFiles.length} audio ${audioFiles.length === 1 ? 'file' : 'files'}.` : 'Text backup exported.');
  };

  document.getElementById('exportBtn')?.addEventListener('click', () => triggerExport(false));
  document.getElementById('exportFullBtn')?.addEventListener('click', () => triggerExport(true));

  document.getElementById('cleanOrphansBtn')?.addEventListener('click', async () => {
    const removed = await cleanOrphanedAudio();
    showToast(removed ? `Removed ${removed} unused audio ${removed === 1 ? 'file' : 'files'}.` : 'No unused audio found.');
    render();
  });

  document.getElementById('importInput')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    try {
      const jsonFile = files.find((f) => /\.json$/i.test(f.name)) || files.find((f) => f.type === 'application/json');
      if (!jsonFile) throw new Error('Select the backup .json file (you can add the audio files too).');
      const parsed = JSON.parse(await jsonFile.text());
      const audioItems = [];
      for (const f of files) {
        if (f === jsonFile) continue;
        const dot = f.name.lastIndexOf('.');
        if (dot <= 0) continue;
        audioItems.push({ id: f.name.slice(0, dot), blob: f, mimeType: f.type || 'audio/webm' });
      }
      const legacy = (parsed.audio || []).map((a) => ({ id: a.id, dataUrl: a.dataUrl, mimeType: a.mimeType }));
      const res = await importEntries(parsed.entries || [], audioItems.concat(legacy), parsed.tombstones || []);
      showToast(`Imported ${res.entriesImported} entries${res.audioImported ? ` and ${res.audioImported} audio files` : ''}.`);
      render();
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    }
  });

  const saveSb = () => saveSettings({
    supabaseUrl: document.getElementById('sbUrl').value.trim(),
    supabaseKey: document.getElementById('sbKey').value.trim(),
    supabaseTable: document.getElementById('sbTable').value.trim() || 'bolo_entries'
  });

  document.getElementById('saveSbBtn')?.addEventListener('click', () => {
    saveSb();
    showToast('Sync configuration saved.');
  });

  document.getElementById('sbPushBtn')?.addEventListener('click', async () => {
    saveSb();
    try {
      const count = await pushEntriesToSupabase(state.settings);
      showToast(`Pushed ${count} entries to Supabase.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('sbPullBtn')?.addEventListener('click', async () => {
    saveSb();
    try {
      const merged = await pullEntriesFromSupabase(state.settings);
      showToast(`Merged ${merged} updated ${merged === 1 ? 'entry' : 'entries'}.`);
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('wipeBtn')?.addEventListener('click', async () => {
    const confirmed = await openConfirmModal(
      'Wipe all local data?',
      'This permanently deletes all saved notes, journal entries, and audio recordings from this browser. Export a JSON backup first if you want to keep a copy.',
      'Wipe everything'
    );
    if (!confirmed) return;
    await wipeAllData();
    showToast('All local data wiped.');
    render();
  });
}

export { renderSettingsView };
