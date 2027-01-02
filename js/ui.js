/* Bolo UI helpers: icons, escaping, toasts, modals, recorder chrome. Extracted from app.js in v1.1. */

import { state, saveSettings } from './state.js';
import { getPack } from './asr/packs.js';
import { formatDuration } from './asr/helper.js';
import { fxGrowFrom } from './effects.js';

let toastTimer = null;
function showToast(message, { actionLabel = null, onAction = null, duration = 3000 } = {}) {
  const el = document.getElementById('toast');
  const txt = document.getElementById('toastText');
  const btn = document.getElementById('toastAction');
  if (!el || !txt || !btn) return;
  txt.textContent = message;
  if (actionLabel && onAction) {
    btn.textContent = actionLabel;
    btn.hidden = false;
    btn.onclick = () => {
      el.hidden = true;
      onAction();
    };
  } else {
    btn.hidden = true;
    btn.onclick = null;
  }
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, duration);
}

let modalResolver = null;
function openConfirmModal(title, body, okLabel = 'Confirm') {
  const backdrop = document.getElementById('confirmModal');
  const t = document.getElementById('confirmTitle');
  const b = document.getElementById('confirmBody');
  const ok = document.getElementById('confirmOk');
  const cancel = document.getElementById('confirmCancel');
  if (!backdrop) return Promise.resolve(false);

  t.textContent = title;
  b.textContent = body;
  ok.textContent = okLabel;
  backdrop.hidden = false;
  fxGrowFrom(backdrop.querySelector('.modal-card'));
  cancel.focus();

  return new Promise((resolve) => {
    modalResolver = resolve;
    const close = (val) => {
      backdrop.hidden = true;
      modalResolver = null;
      resolve(val);
    };
    ok.onclick = () => close(true);
    cancel.onclick = () => close(false);
    backdrop.onclick = (e) => { if (e.target === backdrop) close(false); };
  });
}

function openModelDownloadModal(modelId, sizeMB) {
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
  fxGrowFrom(backdrop.querySelector('.modal-card'));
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
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatAnswerWithCitations(text) {
  return escapeHtml(text).replace(
    /\[(\d+)\]/g,
    '<button type="button" class="cite-link" data-cite="$1">[$1]</button>'
  );
}

function wordCount(text) {
  const trimmed = (text || '').trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function formatDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function uid() {
  return `bolo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
const ICONS = {
  mic: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="21.5"/></svg>',
  stop: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="3" fill="currentColor"/></svg>',
  upload: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  micSm: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="21.5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
  offline: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M5 21h14"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><polyline points="7 10 12 15 17 10"/><path d="M5 20h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>'
};

function recorderHtml(btnId, idleLabel) {
  const rec = state.isRecording;
  return `
    <div class="recorder ${rec ? 'is-recording' : ''}">
      <canvas class="waveform-canvas" id="waveformCanvas" width="640" height="72" aria-hidden="true"></canvas>
      <button type="button" class="mic-btn" id="${btnId}" aria-label="${rec ? 'Stop and save' : escapeHtml(idleLabel)}">
        <span class="mic-ring" aria-hidden="true"></span>
        <span class="mic-ring mic-ring-2" aria-hidden="true"></span>
        <span class="mic-core">
          <span class="mic-ic ${rec ? '' : 'is-on'}" aria-hidden="true">${ICONS.mic}</span>
          <span class="mic-ic ${rec ? 'is-on' : ''}" aria-hidden="true">${ICONS.stop}</span>
        </span>
        <span class="fx-dotring" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<span style="--a:${i * 36}deg"></span>`).join('')}</span>
      </button>
      <div class="rec-meta">
        <span class="record-timer" id="recordTimer">${formatDuration(state.recordSeconds)}</span>
        <span class="rec-hint">${rec ? 'Listening · tap to save' : escapeHtml(idleLabel)}</span>
      </div>
    </div>
    <p class="live-transcript ${rec ? 'is-recording' : ''} ${state.liveTranscript ? 'has-text' : ''}" dir="auto" id="liveTranscript">${escapeHtml(state.liveTranscript || (rec ? 'Listening…' : 'Your words appear here as you speak.'))}</p>
    ${state.recordError && !rec ? `<p class="rec-error" role="alert">${escapeHtml(state.recordError)}</p>` : ''}
  `;
}

function engineChipHtml() {
  const off = state.engineMode === 'tinyasr';
  const label = off ? 'Offline' : state.engineMode === 'idle' ? 'Checking' : 'Online';
  return `<span class="engine-chip ${off ? 'is-offline' : ''}"><span class="status-dot"></span>${label} · ${escapeHtml(getPack(state.settings.packId).label.split(' (')[0])}</span>`;
}

export { ICONS, escapeHtml, formatAnswerWithCitations, wordCount, formatDate, greeting, uid, showToast, openConfirmModal, confirmModelDownload, recorderHtml, engineChipHtml, modalResolver };
