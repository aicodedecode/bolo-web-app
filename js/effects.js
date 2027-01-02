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

/* ---- v1.2.9: dialogs grow from their button, genie pour, shake, tick ---- */

function fxReduced() {
  return document.documentElement.classList.contains('fx-reduce')
    || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/* Track the last pointer press so dialogs can grow out of the control that
   opened them. Cheap: stores two numbers per press. */
let lastPoint = null;
document.addEventListener('pointerdown', (e) => { lastPoint = { x: e.clientX, y: e.clientY }; }, true);

export function fxGrowFrom(card) {
  if (!card || fxReduced()) return;
  const r = card.getBoundingClientRect();
  let ox = 50, oy = 40;
  if (lastPoint && r.width > 0 && r.height > 0) {
    ox = Math.min(94, Math.max(6, ((lastPoint.x - r.left) / r.width) * 100));
    oy = Math.min(94, Math.max(6, ((lastPoint.y - r.top) / r.height) * 100));
  }
  card.style.setProperty('--fx-ox', ox + '%');
  card.style.setProperty('--fx-oy', oy + '%');
  card.classList.remove('fx-grow');
  void card.offsetWidth;
  card.classList.add('fx-grow');
}

/* Genie pour: clone the card into thinning strips that funnel off the bottom
   edge, macOS-dock style. Purely visual; the caller removes the real card. */
export function fxGenieOut(card) {
  if (!card || fxReduced()) return;
  const r = card.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const host = document.createElement('div');
  host.className = 'fx-genie-host';
  host.setAttribute('aria-hidden', 'true');
  const strips = 5;
  const fall = Math.max(120, window.innerHeight - r.top + 24);
  for (let i = 0; i < strips; i++) {
    const strip = card.cloneNode(true);
    strip.classList.add('fx-genie-strip');
    strip.classList.remove('fx-pop', 'fx-stagger', 'fx-playing', 'fx-swipe-arm');
    strip.removeAttribute('style');
    strip.style.top = r.top + 'px';
    strip.style.left = r.left + 'px';
    strip.style.width = r.width + 'px';
    strip.style.height = r.height + 'px';
    strip.style.clipPath = 'inset(' + (i / strips) * 100 + '% -8% ' + (100 - ((i + 1) / strips) * 100) + '% -8%)';
    strip.style.setProperty('--fy', fall + 'px');
    strip.style.animationDelay = (i * 40) + 'ms';
    host.appendChild(strip);
  }
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 950);
}

/* Horizontal shake for an invalid field. */
export function fxShake(el) {
  if (!el || fxReduced()) return;
  el.classList.remove('fx-shake');
  void el.offsetWidth;
  el.classList.add('fx-shake');
}

/* Swap a button's label for a drawn tick, then restore it. */
export function fxDoneTick(btn) {
  if (!btn || btn.dataset.fxBusy || fxReduced()) return;
  btn.dataset.fxBusy = '1';
  const prev = btn.textContent;
  btn.innerHTML = '<svg class="fx-tick-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Saved';
  setTimeout(() => { btn.textContent = prev; delete btn.dataset.fxBusy; }, 1700);
}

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
