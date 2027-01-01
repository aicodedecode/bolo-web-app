/* Bolo Journal view. Extracted from app.js in v1.1. */

import { state, MOODS, derivePinRecord, pinMatches, saveSettings } from '../state.js';
import { escapeHtml, showToast, recorderHtml, confirmModelDownload } from '../ui.js';
import { startRecording, stopRecording, render, renderEntryCard, bindEntryActions, computeStreak } from '../app.js';
import { listEntries } from '../db.js';
import { getTodayPrompt } from '../prompts.js';
import { localDayKey } from '../insights.js';
import { generateWeeklyReflection } from '../llm.js';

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
      const res = await pinMatches(state.settings.journalPinHash, val);
      if (res.ok) {
        if (res.legacy) {
          // upgrade the old plain SHA-256 hash to a salted PBKDF2 record
          saveSettings({ journalPinHash: JSON.stringify(await derivePinRecord(val)) });
        }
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

      <input class="input" id="journalTags" dir="auto" style="margin-bottom: 12px;" placeholder="Tags (comma separated, e.g. work, health)" value="${escapeHtml(state.journalTags)}" />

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
    state.reflectionText = await generateWeeklyReflection(recent, state.settings, (m) => showToast(m), confirmModelDownload);
    render();
  });

  bindEntryActions(main);
}
export { renderJournalView };
