/* Bolo v1.2 FX layer: playback wave bars + playing-card beam, save pop state,
   thinking-orb helper. Loaded once; wires through document-level capture
   listeners so it survives every view re-render. It never touches the audio
   graph, so playback behavior is unchanged. */

let active = null;
let lastSavedId = null;
let popTimer = 0;

function isEntryAudio(el) {
  return el instanceof HTMLAudioElement && el.classList.contains('entry-audio');
}

function startViz(audio) {
  stopViz();
  const card = audio.closest('.entry-card');
  if (!card) return;
  const bars = document.createElement('div');
  bars.className = 'fx-bars';
  bars.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 9; i++) bars.appendChild(document.createElement('span'));
  card.classList.add('fx-playing');
  if (audio.parentElement) audio.parentElement.insertBefore(bars, audio);
  active = { card, bars };
}

function stopViz() {
  if (!active) return;
  active.card.classList.remove('fx-playing');
  active.bars.remove();
  active = null;
}

/* Show three thinking orbs directly after an element while work is running.
   They disappear on the next render, which rebuilds the view. */
export function fxOrbsAfter(selector) {
  if (document.documentElement.classList.contains('fx-reduce')) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const anchor = document.querySelector(selector);
  if (!anchor || !anchor.parentElement) return;
  if (anchor.parentElement.querySelector(':scope > .fx-orbs')) return;
  const orbs = document.createElement('div');
  orbs.className = 'fx-orbs';
  orbs.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 3; i++) orbs.appendChild(document.createElement('span'));
  anchor.insertAdjacentElement('afterend', orbs);
}

/* Mark a just-saved entry so the next render pops its card in, then forget it
   so later re-renders stay still. */
export function markPop(id) {
  lastSavedId = id;
  clearTimeout(popTimer);
  popTimer = setTimeout(() => { lastSavedId = null; }, 900);
}

export function popClass(id) {
  return id && id === lastSavedId ? ' fx-pop' : '';
}

document.addEventListener('play', (e) => { if (isEntryAudio(e.target)) startViz(e.target); }, true);
document.addEventListener('pause', (e) => { if (isEntryAudio(e.target)) stopViz(); }, true);
document.addEventListener('ended', (e) => { if (e.target instanceof HTMLAudioElement) stopViz(); }, true);

/* Roll a value into place when it changes (odometer feel). */
export function rollText(el, text) {
  if (!el || el.textContent === text) return;
  el.textContent = text;
  if (document.documentElement.classList.contains('fx-reduce')) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove('fx-roll');
  void el.offsetWidth;
  el.classList.add('fx-roll');
}
