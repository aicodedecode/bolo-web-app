/* Bolo Insights — on-device analytics for notes and journal entries.
 * Pure functions + dependency-free SVG charts. Nothing leaves the browser.
 */

const WPM = 130; // average speaking pace, used when an entry has no recorded duration

const STOPWORDS = new Set((
  'the a an and or but if then so to of in on at for with from by as is are was were be been being it its this that these those ' +
  'i me my we our you your he she they them his her their what which who whom when where why how all any both each few more most ' +
  'other some such no nor not only own same than too very can will just do does did done have has had having about into over ' +
  'again also here there up down out off once get got going go like really um uh okay ok yeah yes one two im dont thats its ' +
  'hai ka ki ke ko se me mein aur bhi to ye yeh wo woh hain tha thi the kya nahi na kar karna raha rahi ek par ho gaya hum tum aap kiya kaam liya diya hua hui gayi wala wali'
).split(/\s+/));

export function localDayKey(dateLike) {
  const d = new Date(dateLike);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function countWords(text) {
  const t = (text || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

export function entrySeconds(e) {
  if (Number.isFinite(e.durationSec) && e.durationSec > 0) return e.durationSec;
  return Math.round((countWords(e.raw || e.body) / WPM) * 60);
}

export function streaks(entries) {
  const days = new Set(entries.map((e) => localDayKey(e.createdAt)));
  // current streak: today (or yesterday if nothing yet today) counting back
  let current = 0;
  const cursor = new Date();
  if (!days.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(localDayKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }
  // longest streak
  const sorted = [...days].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const k of sorted) {
    const t = new Date(`${k}T12:00:00`).getTime();
    run = prev !== null && Math.round((t - prev) / 86400000) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = t;
  }
  return { current, longest, activeDays: days.size };
}

export function computeInsights(entries, { days = 30 } = {}) {
  const notes = entries.filter((e) => e.kind !== 'journal');
  const journal = entries.filter((e) => e.kind === 'journal');
  const totalWords = entries.reduce((s, e) => s + countWords(e.body), 0);
  const totalSeconds = entries.reduce((s, e) => s + entrySeconds(e), 0);

  // daily activity (last N days)
  const byDay = new Map();
  for (const e of entries) {
    const k = localDayKey(e.createdAt);
    const row = byDay.get(k) || { notes: 0, journal: 0, words: 0 };
    if (e.kind === 'journal') row.journal++;
    else row.notes++;
    row.words += countWords(e.body);
    byDay.set(k, row);
  }
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = localDayKey(d);
    daily.push({ key: k, date: d, ...(byDay.get(k) || { notes: 0, journal: 0, words: 0 }) });
  }

  // weekday x time-of-day heatmap (7 x 6 four-hour blocks)
  const heat = Array.from({ length: 7 }, () => Array(6).fill(0));
  for (const e of entries) {
    const d = new Date(e.createdAt);
    heat[(d.getDay() + 6) % 7][Math.floor(d.getHours() / 4)]++;
  }

  const tally = (list, fn) => {
    const m = new Map();
    for (const e of list) {
      const k = fn(e);
      if (k) m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  const moods = tally(journal, (e) => e.mood || null);
  const modes = tally(notes, (e) => e.mode || 'clean');
  const langs = tally(entries, (e) => e.lang || null);
  const tags = tally(entries.flatMap((e) => (e.tags || []).map((t) => ({ t }))), (x) => x.t.toLowerCase());

  // top words
  const wc = new Map();
  for (const e of entries) {
    const tokens = (e.body || '').toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) || [];
    for (const w of tokens) {
      if (STOPWORDS.has(w)) continue;
      wc.set(w, (wc.get(w) || 0) + 1);
    }
  }
  const topWords = [...wc.entries()].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 12);

  // this week vs previous week
  const now = Date.now();
  const inRange = (from, to) => entries.filter((e) => {
    const t = new Date(e.createdAt).getTime();
    return t >= now - from * 86400000 && t < now - to * 86400000;
  });
  const thisWeek = inRange(7, 0);
  const lastWeek = inRange(14, 7);

  const todoOpen = entries.reduce((s, e) => s + ((e.body || '').match(/^\s*[-*]\s*\[ \]/gm) || []).length, 0);
  const todoDone = entries.reduce((s, e) => s + ((e.body || '').match(/^\s*[-*]\s*\[x\]/gim) || []).length, 0);

  return {
    total: entries.length,
    notes: notes.length,
    journal: journal.length,
    totalWords,
    totalSeconds,
    avgWords: entries.length ? Math.round(totalWords / entries.length) : 0,
    withAudio: entries.filter((e) => e.hasAudio).length,
    streak: streaks(entries),
    journalStreak: streaks(journal),
    daily,
    heat,
    moods,
    modes,
    langs,
    tags: tags.slice(0, 10),
    topWords,
    thisWeek: thisWeek.length,
    lastWeek: lastWeek.length,
    todoOpen,
    todoDone,
    first: entries.length ? entries.reduce((a, e) => (e.createdAt < a ? e.createdAt : a), entries[0].createdAt) : null
  };
}

/* ---------- SVG charts (theme-aware via CSS variables) ---------- */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function barChartSvg(daily) {
  const W = 600, H = 150, pad = 18, bw = (W - pad * 2) / daily.length;
  const max = Math.max(1, ...daily.map((d) => d.notes + d.journal));
  const bars = daily.map((d, i) => {
    const x = pad + i * bw + bw * 0.18;
    const w = bw * 0.64;
    const hn = ((H - 34) * d.notes) / max;
    const hj = ((H - 34) * d.journal) / max;
    const base = H - 20;
    const title = `${d.date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: ${d.notes} notes, ${d.journal} journal`;
    const empty = !d.notes && !d.journal
      ? `<rect x="${x}" y="${base - 2}" width="${w}" height="2" rx="1" class="ch-empty"/>` : '';
    return `<g><title>${esc(title)}</title>${empty}
      <rect x="${x}" y="${base - hn}" width="${w}" height="${hn}" rx="3" class="ch-a"/>
      <rect x="${x}" y="${base - hn - hj}" width="${w}" height="${hj}" rx="3" class="ch-b"/></g>`;
  }).join('');
  const labels = daily.map((d, i) => (i % 7 === daily.length % 7 || i === daily.length - 1)
    ? `<text x="${pad + i * bw + bw / 2}" y="${H - 4}" class="ch-label" text-anchor="middle">${esc(d.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))}</text>` : '').join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Entries per day, last ${daily.length} days">${bars}${labels}</svg>`;
}

export function heatmapSvg(heat) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const blocks = ['12a', '4a', '8a', '12p', '4p', '8p'];
  const cell = 34, gap = 5, left = 38, top = 20;
  const max = Math.max(1, ...heat.flat());
  let out = blocks.map((b, j) => `<text x="${left + j * (cell + gap) + cell / 2}" y="12" class="ch-label" text-anchor="middle">${b}</text>`).join('');
  heat.forEach((row, i) => {
    out += `<text x="0" y="${top + i * (cell * 0.62 + gap) + cell * 0.43}" class="ch-label">${days[i]}</text>`;
    row.forEach((v, j) => {
      const op = v ? 0.18 + 0.82 * (v / max) : 0;
      out += `<rect x="${left + j * (cell + gap)}" y="${top + i * (cell * 0.62 + gap)}" width="${cell}" height="${cell * 0.62}" rx="5" class="${v ? 'ch-heat' : 'ch-empty'}" style="${v ? `opacity:${op.toFixed(2)}` : ''}"><title>${days[i]} ${blocks[j]}: ${v}</title></rect>`;
    });
  });
  const W = left + 6 * (cell + gap), H = top + 7 * (cell * 0.62 + gap);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart chart-heat" role="img" aria-label="When you record">${out}</svg>`;
}

const PALETTE = ['var(--accent)', 'var(--accent-2)', '#8B5CF6', '#0EA5E9', '#1F9D61', '#EAB308', '#EC4899', '#64748B'];

export function donutSvg(pairs, centerLabel) {
  const total = pairs.reduce((s, [, c]) => s + c, 0) || 1;
  const r = 52, C = 2 * Math.PI * r;
  let offset = 0;
  const arcs = pairs.map(([k, c], i) => {
    const len = (c / total) * C;
    const a = `<circle cx="70" cy="70" r="${r}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 70 70)"><title>${esc(k)}: ${c}</title></circle>`;
    offset += len;
    return a;
  }).join('');
  const legend = pairs.map(([k, c], i) => `
    <div class="legend-row"><span class="legend-dot" style="background:${PALETTE[i % PALETTE.length]}"></span>
    <span class="legend-name">${esc(k)}</span><span class="legend-val">${Math.round((c / total) * 100)}%</span></div>`).join('');
  return `<div class="donut-wrap">
    <svg viewBox="0 0 140 140" class="donut" role="img" aria-label="${esc(centerLabel)}">
      <circle cx="70" cy="70" r="${r}" fill="none" class="ch-track" stroke-width="18"/>${arcs}
      <text x="70" y="68" text-anchor="middle" class="donut-num">${pairs.reduce((s, [, c]) => s + c, 0)}</text>
      <text x="70" y="86" text-anchor="middle" class="ch-label">${esc(centerLabel)}</text>
    </svg><div class="legend">${legend}</div></div>`;
}

export function hbarsHtml(pairs) {
  const max = Math.max(1, ...pairs.map(([, c]) => c));
  return `<div class="hbars">${pairs.map(([k, c]) => `
    <div class="hbar-row"><span class="hbar-name">${esc(k)}</span>
    <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(4, Math.round((c / max) * 100))}%"></div></div>
    <span class="hbar-val">${c}</span></div>`).join('')}</div>`;
}

export function formatSpoken(seconds) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
