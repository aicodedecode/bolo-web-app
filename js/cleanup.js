/* Deterministic, zero-cost rule-based text cleanup.
 * v0.3: Adds voice shortcuts / text expansion on top of personal dictionary
 *       and filler-word stripping.
 */

const FILLER_REGEX = /\b(um+|uh+|er+|ah+|hmm+|you know|i mean)\b[,\s]*/gi;

export function parsePairs(raw) {
  if (!raw) return [];
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('=>');
      if (parts.length >= 2) {
        return {
          find: parts[0].trim(),
          replace: parts.slice(1).join('=>').trim()
        };
      }
      return { find: line, replace: line };
    });
}

export function applyDictionary(text, dictionaryRaw) {
  const entries = parsePairs(dictionaryRaw);
  let out = text;
  for (const { find, replace } of entries) {
    if (!find || find === replace) continue;
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), replace);
  }
  return out;
}

export function applyShortcuts(text, shortcutsRaw) {
  const entries = parsePairs(shortcutsRaw);
  let out = text;
  for (const { find, replace } of entries) {
    if (!find || !replace || find === replace) continue;
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), replace);
  }
  return out;
}

export function getDictionaryTerms(dictionaryRaw) {
  return parsePairs(dictionaryRaw).map((e) => e.replace).filter(Boolean);
}

export function cleanTranscript(raw, settings = {}) {
  if (!raw) return '';
  let text = raw.replace(/\s+/g, ' ').trim();
  text = text.replace(FILLER_REGEX, '');
  text = text.replace(/\s+([,.!?;:])/g, '$1');
  text = text.replace(/([,.!?;:])(?=\S)/g, '$1 ');
  text = text.replace(/\s{2,}/g, ' ').trim();

  text = applyShortcuts(text, settings.shortcuts || '');
  text = applyDictionary(text, settings.dictionary || '');

  if (text && /^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }
  if (text && !/[.!?।]$/.test(text)) {
    text += '.';
  }
  return text;
}

export function formatRuleBased(raw, mode = 'clean', settings = {}) {
  const cleaned = cleanTranscript(raw, settings);
  if (!cleaned) return '';

  const sentences = cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  switch (mode) {
    case 'bullets':
      return sentences.map((s) => `- ${s}`).join('\n');
    case 'todos':
      return sentences.map((s) => `- [ ] ${s.replace(/[.!?।]+$/, '')}`).join('\n');
    case 'email':
      return `Hi,\n\n${cleaned}\n\nBest regards,`;
    case 'journal':
    case 'clean':
    default:
      return cleaned;
  }
}

export function makeTitle(text) {
  const first = (text || '').replace(/^[-*#\[\]\s]+/, '').split(/[\n.!?।]/)[0].trim();
  if (!first) return 'Untitled note';
  return first.length > 56 ? `${first.slice(0, 56).trim()}…` : first;
}
