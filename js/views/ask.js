/* Bolo Ask view. Extracted from app.js in v1.1. */

import { state } from '../state.js';
import { ICONS, escapeHtml, formatDate, formatAnswerWithCitations } from '../ui.js';
import { startRecording, stopRecording, runAskSearch, render } from '../app.js';
import { fxOrbsAfter } from '../effects.js';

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
        <input class="input" id="askInput" type="text" dir="auto" placeholder="What did I say about…" value="${escapeHtml(state.askQuestion)}" />
        <button type="button" class="icon-btn ${state.isRecording ? 'is-recording' : ''}" id="askVoiceBtn" aria-label="${state.isRecording ? 'Stop' : 'Ask by voice'}">${state.isRecording ? ICONS.stop : ICONS.micSm}</button>
        <button type="button" class="icon-btn icon-btn-primary" id="askBtn" aria-label="Ask">${ICONS.arrow}</button>
      </div>
    </section>

    ${state.askAnswer ? `
      <section class="card${state.askGlow ? ' fx-edge' : ''}">
        <h2 class="card-title">Answer</h2>
        <div class="ask-answer" dir="auto" id="askAnswerText">${formatAnswerWithCitations(state.askAnswer)}</div>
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
    fxOrbsAfter('.ask-box');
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
  state.askGlow = false;
}
export { renderAskView };
