/* Bolo Insights view. Extracted from app.js in v1.1. */

import { state } from '../state.js';
import { escapeHtml, showToast } from '../ui.js';
import { render } from '../app.js';
import { listEntries } from '../db.js';
import { getAllModes } from '../prompts.js';
import { computeInsights, barChartSvg, heatmapSvg, donutSvg, hbarsHtml, formatSpoken, localDayKey } from '../insights.js';
import { getPack } from '../asr/packs.js';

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
export { renderInsightsView };
