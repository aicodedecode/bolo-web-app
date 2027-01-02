/* Bolo Notes view. Extracted from app.js in v1.1. */

import { state, saveSettings } from '../state.js';
import { ICONS, escapeHtml, greeting, uid, showToast, recorderHtml, engineChipHtml, confirmModelDownload } from '../ui.js';
import { startRecording, stopRecording, updateEngineBadge, renderEntryCard, bindEntryActions, render } from '../app.js';
import { markPop } from '../effects.js';
import { saveEntry, saveAudio, listEntries } from '../db.js';
import { searchBM25 } from '../search.js';
import { getDictionaryTerms } from '../cleanup.js';
import { getAllModes } from '../prompts.js';
import { processNote } from '../llm.js';
import { getPack, downloadPack } from '../asr/packs.js';
import { hasTinyASRWasm } from '../asr/engine.js';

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
    Array.from(listEl.children).forEach((el, i) => {
      if (i < 14 && !el.classList.contains('fx-pop')) {
        el.classList.add('fx-stagger');
        el.style.animationDelay = `${Math.min(i * 45, 400)}ms`;
      }
    });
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
      <input class="input" id="notesSearch" type="search" dir="auto" placeholder="Search notes in any language" value="${escapeHtml(state.searchQuery)}" />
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
      const body = await processNote(raw, state.activeMode, state.settings, (m) => showToast(m), confirmModelDownload);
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
      markPop(id);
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

export { renderNotesView };
