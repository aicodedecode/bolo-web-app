/* Bolo v1.0 SPA — Notes, Ask, Journal, Insights, Settings.
 * v1.0: Insights tab (on-device charts + CSV), local-time streaks, entry duration/language.
 * New in v0.3:
 *   - Custom user-defined note modes (name + prompt) + mode filter pills in Notes
 *   - Voice shortcuts / text expansion (e.g. "my email => you@example.com")
 *   - Optional Journal passcode lock (SHA-256 hash via Web Crypto API)
 *   - 14-day Mood distribution chart on Journal
 *   - Clickable inline [1][2] citations in Ask answers
 */

import {
  saveEntry,
  listEntries,
  deleteEntry,
  saveAudio,
  getAudio,
  getStorageUsage,
  cleanOrphanedAudio,
  exportAllData,
  importEntries,
  wipeAllData
} from './db.js';
import { pushEntriesToSupabase, pullEntriesFromSupabase } from './sync.js';
import { searchBM25 } from './search.js';
import { getDictionaryTerms, makeTitle } from './cleanup.js';
import { getAllModes, getTodayPrompt } from './prompts.js';
import { processNote, answerQuestion, generateWeeklyReflection } from './llm.js';
import { LANGUAGE_PACKS, isPackCached, downloadPack, deletePack, normalizePackId, getPack } from './asr/packs.js';
import { supportsThreads } from './asr/threads.js';
import { formatDuration, getBestMimeType } from './asr/helper.js';
import { SpeechEngine, hasTinyASRWasm } from './asr/engine.js';
import { computeInsights, barChartSvg, heatmapSvg, donutSvg, hbarsHtml, formatSpoken, localDayKey, streaks } from './insights.js';

const SETTINGS_KEY = 'bolo-settings-v1';
const DEFAULT_SETTINGS = {
  theme: 'light',
  packId: 'en',
  aiProvider: 'off',
  webllmModel: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  openaiUrl: 'http://localhost:11434/v1',
  openaiModel: 'qwen2.5:1.5b',
  openaiKey: '',
  dictionary: '',
  shortcuts: '',
  customRules: '',
  customModes: [],
  journalPinHash: '',
  supabaseUrl: '',
  supabaseKey: '',
  supabaseTable: 'bolo_entries',
  dismissedNotice: false
};

const MOODS = ['Calm', 'Focused', 'Tired', 'Grateful', 'Stressed', 'Energized'];

const state = {
  settings: loadSettings(),
  route: 'notes',
  activeMode: 'clean',
  filterMode: 'all',
  searchQuery: '',
  notesCache: [],
  isRecording: false,
  recordTarget: 'note',
  mediaRecorder: null,
  audioChunks: [],
  audioStream: null,
  timerInterval: null,
  recordSeconds: 0,
  liveTranscript: '',
  rafId: null,
  audioCtx: null,
  engine: new SpeechEngine(),
  engineMode: 'webspeech',
  askQuestion: '',
  askAnswer: '',
  askResults: [],
  reflectionText: '',
  selectedMood: 'Calm',
  journalTags: '',
  journalUnlocked: false,
  activeAudioUrls: new Map()
};

function loadSettings() {
  try {
    const s = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
    s.packId = normalizePackId(s.packId);
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  applyTheme();
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', state.settings.theme === 'dark' ? '#0C0C0E' : '#F5F5F2');
  const label = document.getElementById('themeToggleLabel');
  if (label) {
    label.textContent = state.settings.theme === 'dark' ? 'Light mode' : 'Dark mode';
  }
}

async function sha256Hex(text) {
  const buf = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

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

async function updateEngineBadge() {
  const badge = document.getElementById('engineStatus');
  const text = document.getElementById('engineStatusText');
  if (!badge || !text) return;
  const mode = await state.engine.detectMode(state.settings.packId);
  state.engineMode = mode;
  // warm the offline model up so the first recording starts listening immediately
  if (mode === 'tinyasr' && !state.isRecording) state.engine.ensureModel(state.settings.packId).catch(() => {});
  badge.classList.remove('is-ready', 'is-recording');
  if (state.isRecording) {
    badge.classList.add('is-recording');
    text.textContent = 'Recording…';
  } else if (mode === 'tinyasr') {
    badge.classList.add('is-ready');
    text.textContent = `Offline · ${getPack(state.settings.packId).label}`;
  } else if (mode === 'webspeech') {
    badge.classList.add('is-ready');
    text.textContent = 'Online speech (browser)';
  } else {
    text.textContent = 'Upload / manual mode';
  }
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
        <span class="mic-core">${rec ? ICONS.stop : ICONS.mic}</span>
      </button>
      <div class="rec-meta">
        <span class="record-timer" id="recordTimer">${formatDuration(state.recordSeconds)}</span>
        <span class="rec-hint">${rec ? 'Listening · tap to save' : escapeHtml(idleLabel)}</span>
      </div>
    </div>
    <p class="live-transcript ${rec ? 'is-recording' : ''} ${state.liveTranscript ? 'has-text' : ''}" id="liveTranscript">${escapeHtml(state.liveTranscript || (rec ? 'Listening…' : 'Your words appear here as you speak.'))}</p>
  `;
}

function engineChipHtml() {
  const off = state.engineMode === 'tinyasr';
  return `<span class="engine-chip ${off ? 'is-offline' : ''}"><span class="status-dot"></span>${off ? 'Offline' : 'Online'} · ${escapeHtml(getPack(state.settings.packId).label.split(' (')[0])}</span>`;
}

/* Recording */
// Offer the offline model the first time someone records in a language that has one but isn't downloaded
async function ensureOfflineModel() {
  const packId = state.settings.packId;
  if (!(await hasTinyASRWasm()) || (await isPackCached(packId))) return;
  const pack = getPack(packId);
  const hasWebSpeech = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const ok = window.confirm(
    `Download the offline ${pack.label} speech model (about ${pack.sizeMB} MB, one time)?` +
    (hasWebSpeech ? '\n\nCancel uses your browser\'s online speech recognition instead.' : '')
  );
  if (!ok) return;
  try {
    await downloadPack(packId, (pct) => showToast(`Downloading ${pack.label} model… ${pct}%`));
    showToast('Model saved. Dictation now works offline.');
  } catch (err) {
    showToast(`Download failed: ${err.message}`);
  }
}

async function startRecording(onUpdate, targetKind = 'note') {
  if (state.isRecording || state.recordStarting) return;
  state.recordStarting = true;
  try {
    await ensureOfflineModel();
    const mode = await state.engine.detectMode(state.settings.packId);
    state.engineMode = mode;
    if (mode === 'none') {
      showToast('This browser has no speech recognition. Download a language model in Settings, or upload audio.');
      return;
    }
    state.audioChunks = [];
    state.liveTranscript = '';
    const spokenSeconds = state.recordSeconds;
  state.recordSeconds = 0;
    state.recordTarget = targetKind;
    state.mediaRecorder = null;
    state.audioStream = null;
    const onPartial = (txt) => {
      state.liveTranscript = txt;
      if (onUpdate) onUpdate();
    };

    if (mode === 'tinyasr') {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
      state.audioStream = stream;
      const mimeType = getBestMimeType();
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mr.ondataavailable = (e) => { if (e.data.size > 0) state.audioChunks.push(e.data); };
      mr.start(250);
      state.mediaRecorder = mr;
      try {
        await state.engine.startLive(stream, state.settings.packId, {
          keywords: getDictionaryTerms(state.settings.dictionary),
          onPartial,
          onStatus: (msg) => showToast(msg)
        });
      } catch (err) {
        mr.stop();
        stream.getTracks().forEach((t) => t.stop());
        state.audioStream = null;
        state.mediaRecorder = null;
        throw err;
      }
      startWaveformLater(stream);
    } else {
      // Web Speech owns the microphone itself; on Android a parallel getUserMedia stream starves it
      const started = state.engine.startWebSpeech(state.settings.packId, {
        onPartial,
        onError: (err) => showToast(err.message)
      });
      if (!started) return;
    }

    state.isRecording = true;
    state.timerInterval = setInterval(() => {
      state.recordSeconds++;
      const timerEl = document.getElementById('recordTimer');
      if (timerEl) timerEl.textContent = formatDuration(state.recordSeconds);
    }, 1000);
    updateEngineBadge();
    render();
    if (onUpdate) onUpdate();
  } catch (err) {
    const name = err && err.name;
    showToast(name === 'NotAllowedError'
      ? 'Microphone permission denied. Allow the mic for this site in browser settings.'
      : `Mic error: ${err.message}`);
  } finally {
    state.recordStarting = false;
  }
}

function startWaveformLater(stream) {
  // after render() has drawn the canvas
  setTimeout(() => { if (state.isRecording) startWaveform(stream); }, 0);
}

function startWaveform(stream) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  state.audioCtx = ctx;
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.7;
  src.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  const levels = [];

  const draw = () => {
    if (!state.isRecording) return;
    const canvas = document.getElementById('waveformCanvas');
    if (canvas) {
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.round(canvas.clientWidth * dpr), ch = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
      const rms = Math.min(1, Math.sqrt(sum / data.length) * 4.5);
      const bar = 3 * dpr, gap = 3 * dpr, n = Math.floor(cw / (bar + gap));
      levels.push(rms);
      while (levels.length > n) levels.shift();
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, cw, ch);
      const color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#F0442C';
      const mid = cw / 2, hole = 70 * dpr; // keep the mic button area clear
      for (let i = 0; i < levels.length; i++) {
        const x = cw - (levels.length - i) * (bar + gap);
        if (Math.abs(x - mid) < hole) continue;
        const h = Math.max(3 * dpr, levels[i] * ch * 0.9);
        c.globalAlpha = 0.25 + 0.75 * (i / levels.length);
        c.fillStyle = color;
        const y = (ch - h) / 2, r = bar / 2;
        c.beginPath();
        if (c.roundRect) c.roundRect(x, y, bar, h, r); else c.rect(x, y, bar, h);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    state.rafId = requestAnimationFrame(draw);
  };
  draw();
}

async function stopRecording(targetKind = state.recordTarget) {
  if (!state.isRecording) return null;
  state.isRecording = false;
  clearInterval(state.timerInterval);
  cancelAnimationFrame(state.rafId);
  const wasMode = state.engineMode;
  let liveText = '';
  if (wasMode === 'tinyasr') {
    try { liveText = await state.engine.stopLive(); } catch (err) { showToast(err.message); }
  } else {
    liveText = state.engine.stopWebSpeech();
  }

  const mr = state.mediaRecorder;
  const blob = await new Promise((resolve) => {
    if (!mr || mr.state === 'inactive') return resolve(state.audioChunks.length ? new Blob(state.audioChunks) : null);
    mr.onstop = () => {
      resolve(new Blob(state.audioChunks, { type: mr.mimeType || 'audio/webm' }));
    };
    mr.stop();
  });

  if (state.audioStream) {
    state.audioStream.getTracks().forEach((t) => t.stop());
    state.audioStream = null;
  }
  if (state.audioCtx) {
    state.audioCtx.close().catch(() => {});
    state.audioCtx = null;
  }

  updateEngineBadge();

  let raw = (liveText || state.liveTranscript || '').trim();
  state.recordSeconds = 0;

  if (!raw && targetKind !== 'ask') {
    showToast('No speech captured. Try speaking clearly or upload audio.');
    render();
    return null;
  }

  if (targetKind === 'ask') {
    state.askQuestion = raw;
    await runAskSearch(raw);
    render();
    return raw;
  }

  const chosenMode = targetKind === 'journal' ? 'journal' : state.activeMode;
  showToast('Formatting note…');
  const body = await processNote(raw, chosenMode, state.settings, (msg) => showToast(msg));
  const id = uid();
  const entry = {
    id,
    kind: targetKind,
    mode: chosenMode,
    title: targetKind === 'journal' ? `Journal — ${new Date().toLocaleDateString()}` : makeTitle(body),
    raw,
    body,
    mood: targetKind === 'journal' ? state.selectedMood : null,
    tags: targetKind === 'journal'
      ? state.journalTags.split(',').map((t) => t.trim()).filter(Boolean)
      : [],
    hasAudio: Boolean(blob && blob.size > 0),
    durationSec: spokenSeconds,
    lang: state.settings.packId,
    createdAt: new Date().toISOString()
  };

  await saveEntry(entry);
  if (blob && blob.size > 0) {
    await saveAudio(id, blob, blob.type || 'audio/webm');
  }
  state.liveTranscript = '';
  state.journalTags = '';
  showToast(targetKind === 'journal' ? 'Journal entry saved.' : 'Note saved.');
  render();
  return entry;
}

async function runAskSearch(question) {
  const all = await listEntries();
  const searchable = state.settings.journalPinHash && !state.journalUnlocked
    ? all.filter((e) => e.kind !== 'journal')
    : all;
  const results = searchBM25(searchable, question, { topK: 5 });
  state.askResults = results;
  state.askAnswer = await answerQuestion(question, results, state.settings, (m) => showToast(m));
}

function downloadMarkdown(entry) {
  const content = `# ${entry.title}\n\n*${formatDate(entry.createdAt)} · ${entry.mode}*\n\n${entry.body}\n`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(entry.title || 'note').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function computeStreak(journalEntries) {
  return streaks(journalEntries).current;
}

function renderFilteredNotesList() {
  const listEl = document.getElementById('notesList');
  if (!listEl) return;
  let pool = state.notesCache;
  if (state.filterMode !== 'all') {
    pool = pool.filter((e) => e.mode === state.filterMode);
  }
  const entries = state.searchQuery.trim()
    ? searchBM25(pool, state.searchQuery, { topK: 30 }).map((r) => r.entry)
    : pool;

  if (entries.length) {
    listEl.innerHTML = entries.map(renderEntryCard).join('');
    bindEntryActions(listEl);
  } else if (state.searchQuery.trim() || state.filterMode !== 'all') {
    listEl.innerHTML = `<div class="empty-state"><p>No notes match your current filter.</p></div>`;
  } else {
    listEl.innerHTML = `
      <div class="empty-state">
        <p>No notes yet. Press <strong>R</strong> or click below to capture your first thought.</p>
        <button type="button" class="btn btn-primary" id="emptyRecordBtn">Record your first note</button>
      </div>
    `;
    document.getElementById('emptyRecordBtn')?.addEventListener('click', () => {
      startRecording(() => {
        const el = document.getElementById('liveTranscript');
        if (el) el.textContent = state.liveTranscript || 'Listening…';
      }, 'note');
    });
  }
}

/* Views */
async function renderNotesView(main) {
  state.notesCache = await listEntries('note');
  const allModes = getAllModes(state.settings.customModes);
  const showNotice = !state.settings.dismissedNotice && state.engineMode !== 'tinyasr' && (await hasTinyASRWasm());

  main.innerHTML = `
    <div class="page-header">
      <div>
        <p class="eyebrow">${escapeHtml(greeting())}</p>
        <h1 class="page-title">What's on your mind?</h1>
      </div>
      <label class="icon-btn" for="audioFileInput" title="Transcribe an audio or video file" aria-label="Upload audio or video">
        ${ICONS.upload}
        <input id="audioFileInput" type="file" accept="audio/*,video/*" class="sr-only" />
      </label>
    </div>

    ${showNotice ? `
      <div class="notice-banner" id="engineNotice">
        <span class="notice-icon">${ICONS.offline}</span>
        <div class="notice-text">
          <strong>Go fully offline</strong>
          <span>Get the ${escapeHtml(getPack(state.settings.packId).label.split(' (')[0])} model once (${getPack(state.settings.packId).sizeMB} MB). Faster, private, works without internet.</span>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="getModelBtn">Get</button>
        <button type="button" class="notice-close" id="dismissNoticeBtn" aria-label="Dismiss">&times;</button>
      </div>
    ` : ''}

    <section class="card recorder-card">
      <div class="recorder-top">
        <div class="mode-pills" role="group" aria-label="Note mode">
          ${allModes.map((m) => `
            <button type="button" class="pill ${state.activeMode === m.id ? 'active' : ''}" data-mode="${escapeHtml(m.id)}">${escapeHtml(m.label)}</button>
          `).join('')}
        </div>
      </div>
      ${recorderHtml('recordBtn', 'Tap to record')}
      <div class="recorder-foot">${engineChipHtml()}<span class="kbd-hint">Press <kbd class="nav-kbd">R</kbd></span></div>
    </section>

    <div class="section-head"><h2 class="section-title">Your notes</h2><span class="section-count">${state.notesCache.length}</span></div>

    <div class="search-row">
      <span class="search-icon">${ICONS.search}</span>
      <input class="input" id="notesSearch" type="search" placeholder="Search notes in any language" value="${escapeHtml(state.searchQuery)}" />
    </div>

    <div class="filter-pills" role="group" aria-label="Filter by mode">
      <button type="button" class="pill ${state.filterMode === 'all' ? 'active' : ''}" data-filter="all">All</button>
      ${allModes.map((m) => `
        <button type="button" class="pill ${state.filterMode === m.id ? 'active' : ''}" data-filter="${escapeHtml(m.id)}">${escapeHtml(m.label)}</button>
      `).join('')}
    </div>

    <section class="entry-list" id="notesList"></section>
  `;

  renderFilteredNotesList();

  document.getElementById('getModelBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await downloadPack(state.settings.packId, (pct) => { btn.textContent = `${pct}%`; });
      showToast('Model saved. Dictation now works offline.');
      await updateEngineBadge();
    } catch (err) {
      showToast(`Download failed: ${err.message}`);
    }
    render();
  });

  document.getElementById('dismissNoticeBtn')?.addEventListener('click', () => {
    saveSettings({ dismissedNotice: true });
    document.getElementById('engineNotice')?.remove();
  });

  main.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeMode = btn.dataset.mode;
      render();
    });
  });

  main.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filterMode = btn.dataset.filter;
      main.querySelectorAll('[data-filter]').forEach((b) => b.classList.toggle('active', b === btn));
      renderFilteredNotesList();
    });
  });

  document.getElementById('recordBtn')?.addEventListener('click', () => {
    if (state.isRecording) stopRecording('note');
    else startRecording(() => {
      const el = document.getElementById('liveTranscript');
      if (el) el.textContent = state.liveTranscript || 'Listening…';
    }, 'note');
  });

  document.getElementById('audioFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      showToast('Transcribing uploaded file locally…');
      const raw = await state.engine.transcribeBlobOrFile(
        file,
        state.settings.packId,
        getDictionaryTerms(state.settings.dictionary)
      );
      const body = await processNote(raw, state.activeMode, state.settings, (m) => showToast(m));
      const id = uid();
      await saveEntry({
        id,
        kind: 'note',
        mode: state.activeMode,
        title: file.name.replace(/\.[^.]+$/, ''),
        raw,
        body,
        tags: ['upload'],
        hasAudio: true,
        lang: state.settings.packId,
        createdAt: new Date().toISOString()
      });
      await saveAudio(id, file, file.type || 'audio/mpeg');
      showToast('File transcribed.');
      render();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById('notesSearch')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderFilteredNotesList();
  });
}


function hasTodoLines(text) {
  return /^\s*-\s*\[[ xX]\]\s+/m.test(text || '');
}

function renderTodoChecklist(text) {
  const lines = (text || '').split('\n');
  let idx = 0;
  const rows = lines.map((line) => {
    const m = line.match(/^\s*-\s*\[([ xX])\]\s+(.*)$/);
    if (!m) {
      return line.trim() ? `<p style="margin:2px 0; color:var(--ink-muted); font-size:14px;">${escapeHtml(line)}</p>` : '';
    }
    const done = m[1].toLowerCase() === 'x';
    const currentIdx = idx++;
    return `
      <label class="todo-row ${done ? 'is-done' : ''}">
        <input type="checkbox" data-todo-idx="${currentIdx}" ${done ? 'checked' : ''} />
        <span>${escapeHtml(m[2])}</span>
      </label>
    `;
  }).join('');
  return `<div class="todo-list">${rows}</div>`;
}

function renderEntryCard(entry) {
  const words = wordCount(entry.body);
  const allModes = getAllModes(state.settings.customModes);
  const modeLabel = allModes.find((m) => m.id === entry.mode)?.label || entry.mode || 'clean';
  return `
    <article class="entry-card" data-id="${escapeHtml(entry.id)}">
      <div class="entry-meta">
        <span>${escapeHtml(formatDate(entry.createdAt))}</span>
        <span class="entry-tag">${escapeHtml(modeLabel)}</span>
        ${entry.mood ? `<span class="entry-tag">${escapeHtml(entry.mood)}</span>` : ''}
        ${(entry.tags || []).map((t) => `<span class="entry-tag">#${escapeHtml(t)}</span>`).join('')}
        <span class="entry-words">${words} ${words === 1 ? 'word' : 'words'}</span>
      </div>
      <input class="entry-title-input" data-action="title" value="${escapeHtml(entry.title)}" aria-label="Note title" />
      ${hasTodoLines(entry.body) ? renderTodoChecklist(entry.body) : ''}
      <div class="entry-body" contenteditable="true" data-action="body" aria-label="Note body" ${hasTodoLines(entry.body) ? 'hidden' : ''}>${escapeHtml(entry.body)}</div>
      <div class="audio-slot" id="audio-${escapeHtml(entry.id)}"></div>
      <div class="entry-actions">
        ${entry.hasAudio ? `<button type="button" class="chip-btn" data-action="play">${ICONS.play}<span>Play</span></button>` : ''}
        <select class="select chip-select" data-action="rewrite" aria-label="Rewrite into mode">
          <option value="">Rewrite</option>
          ${allModes.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`).join('')}
        </select>
        ${hasTodoLines(entry.body) ? `<button type="button" class="chip-btn" data-action="toggle-raw">${ICONS.edit}<span>Edit</span></button>` : ""}
        <button type="button" class="chip-btn icon-only" data-action="copy" aria-label="Copy" title="Copy">${ICONS.copy}</button>
        <button type="button" class="chip-btn icon-only" data-action="md" aria-label="Export Markdown" title="Export .md">${ICONS.download}</button>
        <button type="button" class="chip-btn icon-only danger" data-action="delete" aria-label="Delete" title="Delete">${ICONS.trash}</button>
      </div>
    </article>
  `;
}

function bindEntryActions(container) {
  container.querySelectorAll('.entry-card').forEach((card) => {
    const id = card.dataset.id;

    card.querySelector('[data-action="title"]')?.addEventListener('blur', async (e) => {
      const entries = await listEntries();
      const target = entries.find((x) => x.id === id);
      if (!target) return;
      const next = e.target.value.trim() || 'Untitled note';
      if (next === target.title) return;
      target.title = next;
      await saveEntry(target);
      showToast('Saved.');
    });

    card.querySelector('[data-action="body"]')?.addEventListener('blur', async (e) => {
      const entries = await listEntries();
      const target = entries.find((x) => x.id === id);
      if (!target) return;
      const next = e.target.innerText.trim();
      if (next === target.body) return;
      target.body = next;
      await saveEntry(target);
      const wc = card.querySelector('.entry-words');
      const count = wordCount(next);
      if (wc) wc.textContent = `${count} ${count === 1 ? 'word' : 'words'}`;
      showToast('Saved.');
    });

    card.querySelector('[data-action="play"]')?.addEventListener('click', async () => {
      const slot = document.getElementById(`audio-${id}`);
      if (!slot) return;
      const rec = await getAudio(id);
      if (!rec?.blob) return showToast('Audio not found locally.');
      let url = state.activeAudioUrls.get(id);
      if (!url) {
        url = URL.createObjectURL(rec.blob);
        state.activeAudioUrls.set(id, url);
      }
      slot.innerHTML = `<audio class="entry-audio" controls autoplay src="${url}"></audio>`;
    });

    card.querySelector('[data-action="rewrite"]')?.addEventListener('change', async (e) => {
      const newMode = e.target.value;
      if (!newMode) return;
      const entries = await listEntries();
      const target = entries.find((x) => x.id === id);
      if (!target) return;
      showToast(`Rewriting…`);
      target.body = await processNote(target.raw || target.body, newMode, state.settings, (m) => showToast(m));
      target.mode = newMode;
      await saveEntry(target);
      render();
    });

    
    card.querySelector('[data-action="toggle-raw"]')?.addEventListener('click', (e) => {
      const bodyEl = card.querySelector('[data-action="body"]');
      const todoEl = card.querySelector('.todo-list');
      if (!bodyEl) return;
      const showRaw = bodyEl.hidden;
      bodyEl.hidden = !showRaw;
      if (todoEl) todoEl.hidden = showRaw;
      e.target.textContent = showRaw ? 'Done' : 'Edit text';
      if (!showRaw) render();
    });

    card.querySelectorAll('[data-todo-idx]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const entries = await listEntries();
        const target = entries.find((x) => x.id === id);
        if (!target) return;
        const idxToToggle = Number(cb.dataset.todoIdx);
        let seen = 0;
        const updated = (target.body || '').split('\n').map((line) => {
          const m = line.match(/^(\s*-\s*\[)([ xX])(\]\s+.*)$/);
          if (!m) return line;
          if (seen === idxToToggle) {
            seen++;
            return `${m[1]}${cb.checked ? 'x' : ' '}${m[3]}`;
          }
          seen++;
          return line;
        }).join('\n');
        target.body = updated;
        await saveEntry(target);
        cb.closest('.todo-row')?.classList.toggle('is-done', cb.checked);
      });
    });

    card.querySelector('[data-action="copy"]')?.addEventListener('click', async () => {
      const body = card.querySelector('[data-action="body"]')?.innerText || '';
      await navigator.clipboard.writeText(body);
      showToast('Copied to clipboard.');
    });

    card.querySelector('[data-action="md"]')?.addEventListener('click', async () => {
      const entries = await listEntries();
      const target = entries.find((x) => x.id === id);
      if (target) downloadMarkdown(target);
    });

    card.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
      const entries = await listEntries();
      const backupEntry = entries.find((x) => x.id === id);
      const backupAudio = backupEntry?.hasAudio ? await getAudio(id) : null;
      await deleteEntry(id);
      render();
      if (backupEntry) {
        showToast('Entry deleted.', {
          actionLabel: 'Undo',
          duration: 5500,
          onAction: async () => {
            await saveEntry(backupEntry);
            if (backupAudio?.blob) {
              await saveAudio(id, backupAudio.blob, backupAudio.mimeType);
            }
            showToast('Entry restored.');
            render();
          }
        });
      }
    });
  });
}

async function renderAskView(main) {
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Ask your notes</h1>
        <p class="page-subtitle">Search everything you’ve said. Answers cite your notes, all on this device.</p>
      </div>
    </div>

    <section class="card">
      <div class="ask-box">
        <span class="search-icon">${ICONS.search}</span>
        <input class="input" id="askInput" type="text" placeholder="What did I say about…" value="${escapeHtml(state.askQuestion)}" />
        <button type="button" class="icon-btn ${state.isRecording ? 'is-recording' : ''}" id="askVoiceBtn" aria-label="${state.isRecording ? 'Stop' : 'Ask by voice'}">${state.isRecording ? ICONS.stop : ICONS.micSm}</button>
        <button type="button" class="icon-btn icon-btn-primary" id="askBtn" aria-label="Ask">${ICONS.arrow}</button>
      </div>
    </section>

    ${state.askAnswer ? `
      <section class="card">
        <h2 class="card-title">Answer</h2>
        <div class="ask-answer" id="askAnswerText">${formatAnswerWithCitations(state.askAnswer)}</div>
        ${state.askResults.length ? `
          <div class="citation-list">
            ${state.askResults.map((r, i) => `
              <div class="citation-item" id="cite-card-${i + 1}">
                <span class="citation-num">[${i + 1}]</span>
                <div>
                  <strong>${escapeHtml(r.entry.title)}</strong> · ${escapeHtml(formatDate(r.entry.createdAt))}<br />
                  ${escapeHtml(r.snippet)}
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>
    ` : `
      <div class="empty-state"><p>Type a question or tap <strong>Voice</strong> to search across all your notes and journal entries.</p></div>
    `}
  `;

  main.querySelectorAll('[data-cite]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const n = btn.dataset.cite;
      main.querySelectorAll('.citation-item').forEach((el) => el.classList.remove('is-highlight'));
      const card = document.getElementById(`cite-card-${n}`);
      if (card) {
        card.classList.add('is-highlight');
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  });

  const triggerAsk = async () => {
    const q = document.getElementById('askInput')?.value.trim();
    if (!q) return;
    state.askQuestion = q;
    await runAskSearch(q);
    render();
  };

  document.getElementById('askBtn')?.addEventListener('click', triggerAsk);
  document.getElementById('askInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') triggerAsk();
  });
  document.getElementById('askVoiceBtn')?.addEventListener('click', () => {
    if (state.isRecording) stopRecording('ask');
    else startRecording(() => {}, 'ask');
  });
}

async function renderJournalView(main) {
  if (state.settings.journalPinHash && !state.journalUnlocked) {
    main.innerHTML = `
      <div class="card lock-card">
        <h1 class="page-title" style="font-size:26px;">Journal Locked</h1>
        <p class="page-subtitle">Enter your passcode to view and record journal entries.</p>
        <form class="lock-form" id="unlockForm">
          <input class="input" id="unlockInput" type="password" inputmode="numeric" placeholder="Passcode" autocomplete="off" />
          <button type="submit" class="btn btn-primary">Unlock</button>
        </form>
      </div>
    `;
    document.getElementById('unlockForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = document.getElementById('unlockInput')?.value || '';
      const hash = await sha256Hex(val);
      if (hash === state.settings.journalPinHash) {
        state.journalUnlocked = true;
        render();
      } else {
        showToast('Incorrect passcode.');
      }
    });
    return;
  }

  const entries = await listEntries('journal');
  const streak = computeStreak(entries);
  const weekAgo = Date.now() - 7 * 86400000;
  const twoWeeksAgo = Date.now() - 14 * 86400000;
  const recent = entries.filter((e) => new Date(e.createdAt).getTime() >= weekAgo);
  const fortnight = entries.filter((e) => new Date(e.createdAt).getTime() >= twoWeeksAgo);

  const moodCounts = {};
  for (const e of fortnight) {
    const m = e.mood || 'Calm';
    moodCounts[m] = (moodCounts[m] || 0) + 1;
  }
  const maxMood = Math.max(1, ...Object.values(moodCounts));

  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = localDayKey(d);
    const match = entries.find((e) => localDayKey(e.createdAt) === key);
    days.push({
      label: d.toLocaleDateString(undefined, { weekday: 'short' }),
      mood: match?.mood || '—',
      has: Boolean(match)
    });
  }

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Journal</h1>
        <p class="page-subtitle">Two minutes a day. Track your mood and see the week take shape.</p>
      </div>
      <div style="display:flex; gap:6px;">
        ${state.settings.journalPinHash ? `<button type="button" class="btn btn-ghost btn-sm" id="lockJournalBtn">Lock</button>` : ''}
        <button type="button" class="btn btn-sm" id="reflectionBtn">Weekly reflection</button>
      </div>
    </div>

    <div class="stats-row">
      <div class="stat-box">
        <div class="stat-value">${streak} ${streak === 1 ? 'day' : 'days'}</div>
        <div class="stat-label">Current streak</div>
      </div>
      <div class="stat-box">
        <div class="stat-value">${recent.length}</div>
        <div class="stat-label">Entries this week</div>
      </div>
      <div class="stat-box">
        <div class="stat-value">${entries.length}</div>
        <div class="stat-label">Total journal entries</div>
      </div>
    </div>

    <section class="card">
      <h2 class="card-title">Today's prompt</h2>
      <p class="prompt-quote">${escapeHtml(getTodayPrompt())}</p>

      <div class="mode-pills" style="margin-bottom: 12px;" role="group" aria-label="Mood">
        ${MOODS.map((m) => `
          <button type="button" class="pill ${state.selectedMood === m ? 'active' : ''}" data-mood="${m}">${m}</button>
        `).join('')}
      </div>

      <input class="input" id="journalTags" style="margin-bottom: 12px;" placeholder="Tags (comma separated, e.g. work, health)" value="${escapeHtml(state.journalTags)}" />

      ${recorderHtml('journalRecordBtn', 'Tap to record today’s entry')}

      <div class="mood-strip" aria-label="7-day mood strip">
        ${days.map((d) => `
          <div class="mood-day ${d.has ? 'has-entry' : ''}">
            <div class="mood-day-label">${escapeHtml(d.label)}</div>
            <div class="mood-day-value">${escapeHtml(d.mood)}</div>
          </div>
        `).join('')}
      </div>

      ${fortnight.length ? `
        <div class="mood-chart-wrap">
          <p class="mood-chart-title">14-day mood breakdown</p>
          <div class="mood-bars">
            ${Object.entries(moodCounts).sort((a, b) => b[1] - a[1]).map(([m, c]) => `
              <div class="mood-bar-row">
                <span>${escapeHtml(m)}</span>
                <div class="mood-bar-track"><div class="mood-bar-fill" style="width:${Math.round((c / maxMood) * 100)}%"></div></div>
                <span style="font-family:var(--font-mono); text-align:right;">${c}</span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </section>

    ${state.reflectionText ? `
      <section class="card">
        <h2 class="card-title">Weekly reflection</h2>
        <p style="margin:0; white-space: pre-wrap;">${escapeHtml(state.reflectionText)}</p>
      </section>
    ` : ''}

    <section class="entry-list">
      ${entries.length ? entries.map(renderEntryCard).join('') : `
        <div class="empty-state"><p>No journal entries yet. Speak your first daily check-in above.</p></div>
      `}
    </section>
  `;

  document.getElementById('lockJournalBtn')?.addEventListener('click', () => {
    state.journalUnlocked = false;
    render();
  });

  main.querySelectorAll('[data-mood]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedMood = btn.dataset.mood;
      render();
    });
  });

  document.getElementById('journalTags')?.addEventListener('input', (e) => {
    state.journalTags = e.target.value;
  });

  document.getElementById('journalRecordBtn')?.addEventListener('click', () => {
    if (state.isRecording) stopRecording('journal');
    else startRecording(() => {}, 'journal');
  });

  document.getElementById('reflectionBtn')?.addEventListener('click', async () => {
    showToast('Building weekly reflection…');
    state.reflectionText = await generateWeeklyReflection(recent, state.settings, (m) => showToast(m));
    render();
  });

  bindEntryActions(main);
}

async function renderInsightsView(main) {
  const all = await listEntries();
  const locked = state.settings.journalPinHash && !state.journalUnlocked;
  const entries = locked ? all.filter((e) => e.kind !== 'journal') : all;
  const range = state.insightsRange || 30;
  const ins = computeInsights(entries, { days: range });
  const langName = (id) => (getPack(id)?.label || id).split(' (')[0];
  const delta = ins.thisWeek - ins.lastWeek;
  const deltaText = ins.lastWeek || ins.thisWeek
    ? `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)} vs last week`
    : 'No entries in the last two weeks';

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Insights</h1>
        <p class="page-subtitle">How you use your voice, computed on this device.</p>
      </div>
      <button type="button" class="btn btn-sm" id="insightsCsvBtn" ${entries.length ? '' : 'disabled'}>Export CSV</button>
    </div>

    ${entries.length ? `
    <div class="stats-grid">
      <div class="stat-box"><div class="stat-value">${ins.total}</div><div class="stat-label">Entries · ${ins.notes} notes, ${ins.journal} journal</div></div>
      <div class="stat-box"><div class="stat-value">${ins.totalWords.toLocaleString()}</div><div class="stat-label">Words · ${ins.avgWords} per entry</div></div>
      <div class="stat-box"><div class="stat-value">${formatSpoken(ins.totalSeconds)}</div><div class="stat-label">Speaking time</div></div>
      <div class="stat-box"><div class="stat-value">${ins.streak.current}<span class="stat-unit">d</span></div><div class="stat-label">Streak · best ${ins.streak.longest}d</div></div>
    </div>

    <section class="card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Activity</h2>
          <p class="card-sub ${delta > 0 ? 'is-up' : delta < 0 ? 'is-down' : ''}">${ins.thisWeek} this week · ${deltaText}</p>
        </div>
        <div class="seg" role="group" aria-label="Range">
          ${[7, 30, 90].map((d) => `<button type="button" class="seg-btn ${range === d ? 'active' : ''}" data-range="${d}">${d}d</button>`).join('')}
        </div>
      </div>
      ${barChartSvg(ins.daily)}
      <div class="chart-legend"><span><i class="ch-a-dot"></i>Notes</span><span><i class="ch-b-dot"></i>Journal</span></div>
    </section>

    <div class="insight-grid">
      <section class="card">
        <h2 class="card-title">When you record</h2>
        ${heatmapSvg(ins.heat)}
      </section>
      <section class="card">
        <h2 class="card-title">Mood</h2>
        ${ins.moods.length ? donutSvg(ins.moods, 'entries') : `<p class="muted-text">${locked ? 'Unlock the journal to see moods.' : 'Record a journal entry to track your mood.'}</p>`}
      </section>
      <section class="card">
        <h2 class="card-title">Top words</h2>
        ${ins.topWords.length ? `<div class="word-cloud">${ins.topWords.map(([w, c], i) => `<button type="button" class="word-chip" data-word="${escapeHtml(w)}" style="--w:${(1 - i / ins.topWords.length * 0.45).toFixed(2)}">${escapeHtml(w)}<span>${c}</span></button>`).join('')}</div><p class="muted-text small">Tap a word to find it in your notes.</p>` : '<p class="muted-text">Words you repeat will show up here.</p>'}
      </section>
      <section class="card">
        <h2 class="card-title">Note styles</h2>
        ${ins.modes.length ? hbarsHtml(ins.modes.map(([k, c]) => [getAllModes(state.settings.customModes).find((m) => m.id === k)?.label || k, c])) : '<p class="muted-text">No notes yet.</p>'}
        ${ins.langs.length ? `<h2 class="card-title" style="margin-top:18px">Languages</h2>${hbarsHtml(ins.langs.map(([k, c]) => [langName(k), c]))}` : ''}
      </section>
    </div>

    <section class="card">
      <h2 class="card-title">At a glance</h2>
      <div class="glance">
        <div><b>${ins.streak.activeDays}</b><span>active days</span></div>
        <div><b>${ins.withAudio}</b><span>with audio</span></div>
        <div><b>${ins.todoDone}/${ins.todoOpen + ins.todoDone}</b><span>to-dos done</span></div>
        <div><b>${ins.journalStreak.longest}d</b><span>best journal streak</span></div>
        <div><b>${ins.first ? escapeHtml(new Date(ins.first).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })) : '—'}</b><span>first entry</span></div>
        <div><b>${ins.tags[0] ? escapeHtml(ins.tags[0][0]) : '—'}</b><span>top tag</span></div>
      </div>
    </section>
    ` : `
      <div class="empty-state">
        <p>Your charts appear after your first note. Record something on the Notes tab.</p>
        <a class="btn btn-record" href="#/notes">Record a note</a>
      </div>
    `}
  `;

  main.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => {
    state.insightsRange = Number(b.dataset.range);
    render();
  }));
  main.querySelectorAll('[data-word]').forEach((b) => b.addEventListener('click', () => {
    state.searchQuery = b.dataset.word;
    location.hash = '#/notes';
  }));
  document.getElementById('insightsCsvBtn')?.addEventListener('click', () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['date', 'kind', 'mode', 'title', 'words', 'seconds', 'mood', 'language', 'tags']];
    for (const e of entries) {
      rows.push([e.createdAt, e.kind, e.mode, e.title, (e.body || '').trim().split(/\s+/).filter(Boolean).length,
        e.durationSec ?? '', e.mood ?? '', e.lang ?? '', (e.tags || []).join('; ')]);
    }
    const blob = new Blob([rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bolo-insights-${localDayKey(new Date())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    showToast('CSV exported.');
  });
}

async function renderSettingsView(main) {
  const packStatuses = await Promise.all(
    LANGUAGE_PACKS.map(async (p) => ({ ...p, cached: await isPackCached(p.id) }))
  );
  const isolated = supportsThreads();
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
          <option value="webllm" ${state.settings.aiProvider === 'webllm' ? 'selected' : ''}>WebLLM in browser (Qwen2.5 1.5B)</option>
          <option value="openai" ${state.settings.aiProvider === 'openai' ? 'selected' : ''}>OpenAI-compatible server (Ollama, LM Studio)</option>
        </select>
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
      <h2 class="card-title">Journal Passcode Lock</h2>
      <p class="field-help">Stored locally as a SHA-256 hash. Protects your Journal tab and hides journal entries from Ask while locked.</p>
      <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
        <input class="input" id="pinInput" type="password" inputmode="numeric" style="max-width:200px;" placeholder="Set 4–8 digit PIN" />
        <button type="button" class="btn btn-sm" id="savePinBtn">${state.settings.journalPinHash ? 'Update PIN' : 'Enable PIN'}</button>
        ${state.settings.journalPinHash ? `<button type="button" class="btn btn-ghost btn-sm" id="clearPinBtn">Remove PIN</button>` : ''}
      </div>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Local Database &amp; Backups (IndexedDB v2)</h2>
      <div class="status-row">
        <span><strong>${usage.entryCount}</strong> entries · <strong>${usage.audioCount}</strong> audio files (${fmtMB(usage.audioBytes)})</span>
        <span style="font-family:var(--font-mono); font-size:12px; color:var(--ink-muted);">Quota: ${fmtMB(usage.usedBytes)} / ${fmtMB(usage.quotaBytes)}</span>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:8px;">
        <button type="button" class="btn" id="exportBtn">Export text JSON</button>
        <button type="button" class="btn" id="exportFullBtn">Export text + audio</button>
        <label class="btn" for="importInput">
          Import backup
          <input type="file" id="importInput" accept="application/json" class="sr-only" />
        </label>
        <button type="button" class="btn btn-ghost btn-sm" id="cleanOrphansBtn">Clean unused audio</button>
        <button type="button" class="btn btn-ghost" id="wipeBtn" style="color: var(--accent); margin-left:auto;">Wipe all data</button>
      </div>
    </section>

    <section class="card settings-grid">
      <h2 class="card-title">Optional Cloud Sync (Bring Your Own Supabase)</h2>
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
    </section>
  `;

  document.getElementById('reloadIsolationBtn')?.addEventListener('click', () => location.reload());

  document.getElementById('aiProvider')?.addEventListener('change', (e) => {
    const box = document.getElementById('openaiFields');
    if (box) box.hidden = e.target.value !== 'openai';
  });

  document.getElementById('saveSettingsBtn')?.addEventListener('click', () => {
    saveSettings({
      aiProvider: document.getElementById('aiProvider').value,
      openaiUrl: document.getElementById('openaiUrl').value.trim(),
      openaiModel: document.getElementById('openaiModel').value.trim(),
      openaiKey: document.getElementById('openaiKey').value.trim(),
      dictionary: document.getElementById('dictionary').value,
      shortcuts: document.getElementById('shortcuts').value,
      customRules: document.getElementById('customRules').value
    });
    showToast('Settings saved.');
  });

  document.getElementById('addModeBtn')?.addEventListener('click', () => {
    const label = document.getElementById('newModeLabel').value.trim();
    const prompt = document.getElementById('newModePrompt').value.trim();
    if (!label || !prompt) return showToast('Enter both a mode name and prompt.');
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
    const hash = await sha256Hex(pin);
    saveSettings({ journalPinHash: hash });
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

  const triggerExport = async (includeAudio) => {
    if (includeAudio) showToast('Bundling text and audio recordings…');
    const payload = await exportAllData({ includeAudio });
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bolo-backup-${includeAudio ? 'full-' : ''}${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(includeAudio ? 'Full backup exported.' : 'Text backup exported.');
  };

  document.getElementById('exportBtn')?.addEventListener('click', () => triggerExport(false));
  document.getElementById('exportFullBtn')?.addEventListener('click', () => triggerExport(true));

  document.getElementById('cleanOrphansBtn')?.addEventListener('click', async () => {
    const removed = await cleanOrphanedAudio();
    showToast(removed ? `Removed ${removed} unused audio ${removed === 1 ? 'file' : 'files'}.` : 'No unused audio found.');
    render();
  });

  document.getElementById('importInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await importEntries(parsed.entries || [], parsed.audio || []);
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

/* Global Keyboard Shortcuts */
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const isEditing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    location.hash = '#/ask';
    setTimeout(() => document.getElementById('askInput')?.focus(), 60);
    return;
  }

  if (e.key === 'Escape') {
    if (modalResolver) {
      document.getElementById('confirmCancel')?.click();
      return;
    }
    if (state.isRecording) {
      stopRecording(state.recordTarget);
    }
    return;
  }

  if (!isEditing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'r') {
    if (state.route === 'notes' || state.route === 'journal') {
      e.preventDefault();
      const target = state.route === 'journal' ? 'journal' : 'note';
      if (state.isRecording) stopRecording(target);
      else startRecording(() => {
        const el = document.getElementById('liveTranscript');
        if (el) el.textContent = state.liveTranscript || 'Listening…';
      }, target);
    }
  }
});

/* Router & Init */
function syncNav() {
  document.querySelectorAll('[data-route]').forEach((el) => {
    el.classList.toggle('active', el.dataset.route === state.route);
  });
}

function parseRoute() {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (['notes', 'ask', 'journal', 'insights', 'settings'].includes(hash)) return hash;
  return 'notes';
}

function render() {
  const main = document.getElementById('appMain');
  if (!main) return;
  syncNav();
  if (state.route === 'notes') renderNotesView(main);
  else if (state.route === 'ask') renderAskView(main);
  else if (state.route === 'journal') renderJournalView(main);
  else if (state.route === 'insights') renderInsightsView(main);
  else if (state.route === 'settings') renderSettingsView(main);
}

window.addEventListener('hashchange', () => {
  state.route = parseRoute();
  window.scrollTo(0, 0);
  render();
});

['themeToggle', 'themeToggleMobile'].forEach((id) => document.getElementById(id)?.addEventListener('click', () => {
  saveSettings({ theme: state.settings.theme === 'dark' ? 'light' : 'dark' });
}));

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A new version took over: reload once so HTML, CSS and JS all match.
    if (hadController && !reloaded && !state.isRecording) { reloaded = true; location.reload(); }
  });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => reg.update()).catch(() => {});
}

state.route = parseRoute();
applyTheme();
updateEngineBadge();
render();
