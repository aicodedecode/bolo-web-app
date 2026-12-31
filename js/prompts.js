/* System prompts for Bolo note modes, custom modes, Ask citations, and weekly reflection. */

export const NOTE_MODES = [
  { id: 'clean', label: 'Clean note' },
  { id: 'bullets', label: 'Key points' },
  { id: 'todos', label: 'To-do list' },
  { id: 'email', label: 'Email' },
  { id: 'journal', label: 'Journal' }
];

export const JOURNAL_PROMPTS = [
  'What took most of your energy today, and why?',
  'One small thing that went right today.',
  'What is sitting unfinished in your head right now?',
  'What would make tomorrow feel lighter?',
  'A conversation or moment from today worth remembering.',
  'What did you avoid today, and what is the smallest first step?',
  'Where did you feel most focused today?'
];

export function getTodayPrompt() {
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000);
  return JOURNAL_PROMPTS[dayOfYear % JOURNAL_PROMPTS.length];
}

export function getAllModes(customModes = []) {
  const custom = (customModes || [])
    .filter((m) => m && m.id && m.label)
    .map((m) => ({ id: m.id, label: m.label, prompt: m.prompt || '', isCustom: true }));
  return [...NOTE_MODES, ...custom];
}

export function buildNotePrompt(mode, raw, customRules = '', dictionaryTerms = [], customModes = []) {
  const modeInstructions = {
    clean: 'Rewrite this spoken transcript into a clear, natural, well-punctuated note. Remove filler words and false starts. Keep the speaker\'s exact meaning and language.',
    bullets: 'Turn this spoken transcript into concise bullet points using "- ". Remove filler words. Preserve the speaker\'s language.',
    todos: 'Extract actionable tasks as Markdown checkboxes using "- [ ] ". Keep them crisp and specific.',
    email: 'Draft a clear, polite email from this spoken transcript. Include a short greeting and sign-off placeholder only if natural.',
    journal: 'Edit this spoken diary entry for clarity and flow while preserving the speaker\'s voice and first-person tone.'
  };

  const customMatch = (customModes || []).find((m) => m.id === mode);
  const basePrompt = customMatch?.prompt || modeInstructions[mode] || modeInstructions.clean;
  const parts = [basePrompt];

  if (dictionaryTerms.length) {
    parts.push(`Spell these terms accurately: ${dictionaryTerms.join(', ')}.`);
  }
  if (customRules.trim()) {
    parts.push(`User formatting rules: ${customRules.trim()}`);
  }
  parts.push('Output only the finished text with no preamble.');

  return {
    system: parts.join('\n'),
    user: raw
  };
}

export function buildAskPrompt(question, results) {
  const sources = results
    .map((r, i) => `[${i + 1}] (${r.entry.createdAt.slice(0, 10)}) ${r.entry.title || 'Note'}: ${r.entry.body}`)
    .join('\n\n');

  return {
    system:
      'Answer the user\'s question using only the numbered notes provided. Cite sources inline as [1], [2], etc. If the notes do not contain the answer, say so plainly.',
    user: `Question: ${question}\n\nNotes:\n${sources}`
  };
}

export function buildReflectionPrompt(entries) {
  const digest = entries
    .map((e) => `- ${e.createdAt.slice(0, 10)} [mood: ${e.mood || 'unspecified'}]: ${e.body.slice(0, 300)}`)
    .join('\n');

  return {
    system:
      'Write a calm, grounded 1-paragraph weekly reflection based only on these journal entries. Mention recurring themes and one gentle observation. No hype or clichés.',
    user: digest
  };
}
