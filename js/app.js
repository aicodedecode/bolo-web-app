/* Bolo v1.2 SPA core - router, recorder, waveform, shared entry rendering.
 * v1.1: module split (views/ per tab, shared state and UI helpers), PBKDF2 journal PIN,
 * sync tombstones, multi-file backup export, dir="auto" for RTL transcripts,
 * audio object-URL cleanup, journal prompt off-by-one fix.
 * Views live in ./views/*.js; shared state in ./state.js; UI helpers in ./ui.js.
 * v1.2.3: fatal mic/recognition errors abort the recording at once instead of
 * v1.2.4: thinking orbs cover the whole stop-to-save wait (transcription finalize,
 * recorder flush, save), held at least 600 ms so they read as feedback.
 * v1.2.5: AI model downloads are sized and confirmed before they start, WebLLM
 * progress is shaped into a short toast, 0.5B model option, Settings model card,
 * sync section collapsed, motion toggle (html.fx-reduce mirrors the media query).
 * v1.2.6: the download prompt is answered once. Don't ask again persists in
 * settings, Not now holds for the session, notes still save with rule-based
 * cleanup when AI is off, and downloading from Settings clears the choice.
 * v1.2.7: the pause hint reacts to real speech end (adaptive energy VAD riding the
 * waveform analyser, zero downloads) and an opt-in auto-save after a long pause;
 * the fixed 15-second mic-muted hint stays as the fallback before any speech.
 * v1.2.8: craft pass from the transitions reel — staggered note lists, odometer
 * rolls on timer and word count, ring-to-checkbox todo animation, mic-to-stop
 * icon swap, squash-and-stretch save pop, transcript-to-note masked reveal.
 * leaving the UI listening against a dead engine; recorder shows the reason inline.
 */

import { saveEntry, listEntries, deleteEntry, saveAudio, getAudio } from './db.js';
import { fxOrbsAfter, markPop, popClass, rollText, fxGenieOut } from './effects.js';
import { searchBM25 } from './search.js';
import { getDictionaryTerms, makeTitle } from './cleanup.js';
import { getAllModes } from './prompts.js';
import { processNote, answerQuestion } from './llm.js';
import { isPackCached, downloadPack, getPack } from './asr/packs.js';
import { getBestMimeType, formatDuration } from './asr/helper.js';
import { hasTinyASRWasm } from './asr/engine.js';
import { streaks } from './insights.js';
import { createVad } from './vad.js';
import { state, saveSettings, applyTheme } from './state.js';
import { ICONS, escapeHtml, formatDate, uid, showToast, wordCount, modalResolver, confirmModelDownload } from './ui.js';
import { renderNotesView } from './views/notes.js';
import { renderAskView } from './views/ask.js';
import { renderJournalView } from './views/journal.js';
import { renderInsightsView } from './views/insights.js';
import { renderSettingsView } from './views/settings.js';

async function updateEngineBadge() {
  const badge = document.getElementById('engineStatus');
  const text = document.getElementById('engineStatusText');
  if (!badge || !text) return;
  const prevMode = state.engineMode;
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
  // The first paint runs before detectMode resolves, so the engine chip and
  // the model banner can show a stale mode for the whole session. Repaint
  // the current view once the real mode lands.
  if (prevMode !== mode && !state.isRecording) render();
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
    state.recordSeconds = 0;
    state.recordError = '';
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
        onError: (err) => abortRecording(err.message)
      });
      if (!started) return;
    }

    state.vad = createVad();
    state.pauseHintShown = false;
    state.autoStopFired = false;
    state.isRecording = true;
    state.timerInterval = setInterval(() => {
      state.recordSeconds++;
      const timerEl = document.getElementById('recordTimer');
      if (timerEl) rollText(timerEl, formatDuration(state.recordSeconds));
      updatePauseHint();
      maybeAutoStop();
    }, 1000);
    updateEngineBadge();
    render();
    if (onUpdate) onUpdate();
  } catch (err) {
    const name = err && err.name;
    const msg = name === 'NotAllowedError'
      ? 'Microphone permission denied. Allow the mic for this site in browser settings.'
      : `Mic error: ${err.message}`;
    state.recordError = msg;
    showToast(msg);
  } finally {
    state.recordStarting = false;
  }
}

// The pause hint reacts to actual speech instead of the clock. Once real speech
// has been detected and 2.5 s of quiet follow it, offer to save; when talking
// resumes the hint resets. Before any speech, the old 15-second mic-muted hint
// still applies.
function updatePauseHint() {
  const hintEl = document.querySelector('.rec-hint');
  if (!hintEl) return;
  const recBox = hintEl.closest('.recorder');
  if (recBox) recBox.classList.toggle('is-paused', !!state.pauseHintShown);
  const vad = state.vad;
  if (vad && vad.speaking()) {
    if (state.pauseHintShown) {
      state.pauseHintShown = false;
      hintEl.textContent = 'Listening \u00b7 tap to save';
    }
    return;
  }
  if (vad && vad.speechSeen() && vad.silenceMs() >= 2500) {
    if (!state.pauseHintShown) {
      state.pauseHintShown = true;
      hintEl.textContent = 'Paused. Tap stop to save, or keep talking.';
    }
    return;
  }
  if (state.recordSeconds === 15 && !state.liveTranscript) {
    hintEl.textContent = 'Still listening. Check that your mic is not muted.';
  }
}

// Opt-in auto-save: after 5 s of quiet following real speech, stop and save.
// Talking during the window cancels it; fires once per recording.
function maybeAutoStop() {
  if (!state.settings.autoStop || state.autoStopFired) return;
  const vad = state.vad;
  if (!vad || !vad.speechSeen() || vad.speaking() || vad.silenceMs() < 3000) return;
  state.autoStopFired = true;
  showToast('Saved automatically after the pause.');
  stopRecording(state.recordTarget);
}

// A fatal mic or recognition error (permission denied, no mic, network): tear the
// recording down at once instead of leaving the UI listening against a dead engine.
function abortRecording(message) {
  if (!state.isRecording) { if (message) showToast(message); return; }
  state.isRecording = false;
  clearInterval(state.timerInterval);
  cancelAnimationFrame(state.rafId);
  try { state.engine.stopWebSpeech(); } catch (err) { /* ignore */ }
  const mr = state.mediaRecorder;
  if (mr && mr.state !== 'inactive') { try { mr.stop(); } catch (err) { /* ignore */ } }
  state.mediaRecorder = null;
  if (state.audioStream) {
    state.audioStream.getTracks().forEach((t) => t.stop());
    state.audioStream = null;
  }
  if (state.audioCtx) {
    state.audioCtx.close().catch(() => {});
    state.audioCtx = null;
  }
  state.audioChunks = [];
  state.liveTranscript = '';
  state.recordSeconds = 0;
  state.recordError = message || '';
  updateEngineBadge();
  if (message) showToast(message);
  render();
}

// Keep the orbs (or the formatting state) on screen long enough to read as feedback.
async function minOrbDelay(fromMs) {
  const elapsed = Date.now() - fromMs;
  if (elapsed < 600) await new Promise((resolve) => setTimeout(resolve, 600 - elapsed));
}

function startWaveformLater(stream) {
  // after render() has drawn the canvas
  setTimeout(() => { if (state.isRecording) startWaveform(stream); }, 0);
}

/* MediaRecorder webm recordings carry no duration metadata, so players report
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

/* Auto-download the offline model in the background on first load so new users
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
  let lastVadAt = performance.now();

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
      const rawRms = Math.sqrt(sum / data.length);
      const rms = Math.min(1, rawRms * 4.5);
      if (state.vad) {
        const t = performance.now();
        state.vad.feed(rawRms, t - lastVadAt);
        lastVadAt = t;
      }
      const micBtn = document.querySelector('.mic-btn');
      if (micBtn) micBtn.style.setProperty('--mic-level', rms.toFixed(3));
      const bar = 3 * dpr, gap = 3 * dpr, n = Math.floor(cw / (bar + gap));
      levels.push(rms);
      while (levels.length > n) levels.shift();
      if (!draw.peaks) draw.peaks = [];
      const peaks = draw.peaks;
      const prevPeak = peaks.length ? peaks[peaks.length - 1] : 0;
      peaks.push(Math.max(rms, prevPeak - 0.012));
      while (peaks.length > n) peaks.shift();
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
        const pk = peaks[i];
        if (pk !== undefined && pk > levels[i] + 0.02) {
          const ph = Math.max(3 * dpr, pk * ch * 0.9);
          const py = (ch - ph) / 2;
          c.globalAlpha = 0.6;
          c.fillRect(x, Math.max(0, py - 3 * dpr), bar, 2 * dpr);
          c.fillRect(x, Math.min(ch - 2 * dpr, ch - py + dpr), bar, 2 * dpr);
          c.globalAlpha = 0.25 + 0.75 * (i / levels.length);
        }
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
  fxOrbsAfter('#liveTranscript');
  const stopShownAt = Date.now();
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
  const spokenSeconds = state.recordSeconds;
  state.recordSeconds = 0;

  if (!raw && targetKind !== 'ask') {
    showToast('No speech captured. Try speaking clearly or upload audio.');
    render();
    return null;
  }

  if (targetKind === 'ask') {
    state.askQuestion = raw;
    fxOrbsAfter('#liveTranscript');
    await runAskSearch(raw);
    await minOrbDelay(stopShownAt);
    render();
    return raw;
  }

  const chosenMode = targetKind === 'journal' ? 'journal' : state.activeMode;
  fxOrbsAfter('#liveTranscript');
  showToast('Formatting note…');
  const body = await processNote(raw, chosenMode, state.settings, (msg) => showToast(msg), confirmModelDownload);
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
  markPop(entry.id);
  if (blob && blob.size > 0) {
    await saveAudio(id, blob, blob.type || 'audio/webm');
  }
  state.liveTranscript = '';
  state.journalTags = '';
  const savedToast = targetKind === 'journal' ? 'Journal entry saved.'
    : chosenMode === 'todos' ? 'To-dos saved.'
    : chosenMode === 'bullets' ? 'Key points saved.'
    : chosenMode === 'email' ? 'Email draft saved.'
    : 'Note saved.';
  showToast(savedToast);
  await minOrbDelay(stopShownAt);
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
  state.askAnswer = await answerQuestion(question, results, state.settings, (m) => showToast(m), confirmModelDownload);
  state.askGlow = true;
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
    <article class="entry-card${popClass(entry.id)}" data-id="${escapeHtml(entry.id)}">
      <div class="fx-swipe-zone" aria-hidden="true">${ICONS.trash}</div>
      <div class="entry-meta">
        <span>${escapeHtml(formatDate(entry.createdAt))}</span>
        <span class="entry-tag">${escapeHtml(modeLabel)}</span>
        ${entry.mood ? `<span class="entry-tag">${escapeHtml(entry.mood)}</span>` : ''}
        ${(entry.tags || []).map((t) => `<span class="entry-tag">#${escapeHtml(t)}</span>`).join('')}
        <span class="entry-words">${words} ${words === 1 ? 'word' : 'words'}</span>
      </div>
      <input class="entry-title-input" dir="auto" data-action="title" value="${escapeHtml(entry.title)}" aria-label="Note title" />
      ${hasTodoLines(entry.body) ? renderTodoChecklist(entry.body) : ''}
      <div class="entry-body" dir="auto" contenteditable="true" data-action="body" aria-label="Note body" ${hasTodoLines(entry.body) ? 'hidden' : ''}>${escapeHtml(entry.body)}</div>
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
      if (wc) rollText(wc, `${count} ${count === 1 ? 'word' : 'words'}`);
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
      fixWebmDuration(slot.querySelector('audio'));
    });

    card.querySelector('[data-action="rewrite"]')?.addEventListener('change', async (e) => {
      const newMode = e.target.value;
      if (!newMode) return;
      const entries = await listEntries();
      const target = entries.find((x) => x.id === id);
      if (!target) return;
      showToast(`Rewriting…`);
      target.body = await processNote(target.raw || target.body, newMode, state.settings, (m) => showToast(m), confirmModelDownload);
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

    const doDelete = async () => {
      fxGenieOut(card);
      const entries = await listEntries();
      const backupEntry = entries.find((x) => x.id === id);
      const backupAudio = backupEntry?.hasAudio ? await getAudio(id) : null;
      const staleUrl = state.activeAudioUrls.get(id);
      if (staleUrl) {
        URL.revokeObjectURL(staleUrl);
        state.activeAudioUrls.delete(id);
      }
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
    };

    card.querySelector('[data-action="delete"]')?.addEventListener('click', doDelete);

    /* Swipe left to delete: reveal the danger strip, spring back under the
       threshold, run the same delete flow (with its undo toast) past it. */
    const interactiveSel = 'button, a, input, select, textarea, audio, [contenteditable="true"]';
    let swipeX0 = 0, swipeY0 = 0, swipeDx = 0, swiping = false, swipeHoriz = false;
    card.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target.closest(interactiveSel)) return;
      swipeX0 = e.clientX; swipeY0 = e.clientY; swipeDx = 0; swiping = true; swipeHoriz = false;
      card.classList.add('fx-swiping');
    });
    card.addEventListener('pointermove', (e) => {
      if (!swiping) return;
      const mx = e.clientX - swipeX0, my = e.clientY - swipeY0;
      if (!swipeHoriz) {
        if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
        swipeHoriz = Math.abs(mx) > Math.abs(my) * 1.3;
        if (!swipeHoriz) { swiping = false; card.classList.remove('fx-swiping'); return; }
        try { card.setPointerCapture(e.pointerId); } catch (err) { /* capture is best-effort */ }
      }
      swipeDx = Math.min(0, Math.max(-84, mx));
      card.style.transform = 'translateX(' + swipeDx + 'px)';
      card.classList.toggle('fx-swipe-arm', swipeDx < -52);
    });
    const endSwipe = () => {
      if (!swiping) return;
      swiping = false;
      card.classList.remove('fx-swiping', 'fx-swipe-arm');
      card.style.transform = '';
      if (swipeDx <= -64) { swipeDx = 0; doDelete(); }
    };
    card.addEventListener('pointerup', endSwipe);
    card.addEventListener('pointercancel', endSwipe);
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
  const next = parseRoute();
  if (next === state.route) { render(); return; }
  const mainEl = document.getElementById('appMain');
  const fxOff = document.documentElement.classList.contains('fx-reduce')
    || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    || !mainEl || mainEl.dataset.arcPending;
  if (fxOff) { state.route = next; window.scrollTo(0, 0); render(); return; }
  mainEl.dataset.arcPending = '1';
  mainEl.classList.add('fx-arc-out');
  setTimeout(() => {
    state.route = next;
    window.scrollTo(0, 0);
    render();
    mainEl.classList.remove('fx-arc-out');
    mainEl.classList.add('fx-arc-in');
    delete mainEl.dataset.arcPending;
    setTimeout(() => mainEl.classList.remove('fx-arc-in'), 380);
  }, 170);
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
document.documentElement.classList.toggle('fx-reduce', !!state.settings.reduceMotion);
updateEngineBadge();
render();
autoDownloadPack();

export { updateEngineBadge, startRecording, stopRecording, runAskSearch, downloadMarkdown, computeStreak, renderEntryCard, bindEntryActions, render };
