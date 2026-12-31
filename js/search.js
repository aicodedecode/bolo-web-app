/* Unicode-aware BM25 search engine for Ask your Notes & Notes list filtering.
 * Uses Unicode property escapes (\p{L}\p{N}\p{M}) so Devanagari/Hindi, Tamil,
 * Bengali, Telugu, Arabic, CJK, and Latin all tokenize cleanly.
 */

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'this', 'that', 'these',
  'those', 'i', 'you', 'we', 'they', 'he', 'she', 'my', 'your', 'our', 'what', 'when',
  'where', 'why', 'how', 'did', 'do', 'does', 'have', 'has', 'had', 'about', 'from'
]);

export function tokenize(text) {
  if (!text) return [];
  const lower = text.toLocaleLowerCase();
  const tokens = lower.match(/[\p{L}\p{N}\p{M}]+/gu) || [];
  return tokens.filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export function searchBM25(entries, query, { topK = 6, k1 = 1.5, b = 0.75 } = {}) {
  const qTokens = tokenize(query);
  if (!qTokens.length || !entries.length) return [];

  const docs = entries.map((entry) => {
    const combined = [
      entry.title || '',
      entry.body || '',
      entry.raw || '',
      (entry.tags || []).join(' ')
    ].join(' ');
    const tokens = tokenize(combined);
    const tf = new Map();
    for (const tok of tokens) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }
    return { entry, tokens, tf, len: tokens.length };
  });

  const avgdl = docs.reduce((sum, d) => sum + d.len, 0) / docs.length || 1;
  const N = docs.length;
  const df = new Map();

  for (const term of new Set(qTokens)) {
    let count = 0;
    for (const d of docs) {
      if (d.tf.has(term)) count++;
    }
    df.set(term, count);
  }

  const scored = [];
  for (const d of docs) {
    let score = 0;
    for (const term of qTokens) {
      const f = d.tf.get(term) || 0;
      if (!f) continue;
      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = f * (k1 + 1);
      const denom = f + k1 * (1 - b + b * (d.len / avgdl));
      score += idf * (num / denom);
    }
    if (score > 0) {
      scored.push({
        entry: d.entry,
        score,
        snippet: buildSnippet(d.entry.body || d.entry.raw || '', qTokens)
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

function buildSnippet(text, qTokens) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= 220) return clean;
  const lower = clean.toLocaleLowerCase();
  let hit = -1;
  for (const tok of qTokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (hit === -1 || idx < hit)) hit = idx;
  }
  const start = Math.max(0, hit === -1 ? 0 : hit - 60);
  const end = Math.min(clean.length, start + 220);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return prefix + clean.slice(start, end).trim() + suffix;
}
