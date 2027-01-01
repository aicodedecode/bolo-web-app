import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, searchBM25 } from '../js/search.js';
import { cleanTranscript, formatRuleBased, makeTitle, applyDictionary } from '../js/cleanup.js';
import { buildNotePrompt, buildAskPrompt, getAllModes } from '../js/prompts.js';
import { computeInsights, streaks, localDayKey, entrySeconds } from '../js/insights.js';
import { createVad } from '../js/vad.js';

test('tokenize keeps Unicode letters and drops stop words', () => {
  const t = tokenize('The kubernetes cluster है और यह strong');
  assert.ok(t.includes('kubernetes') && t.includes('cluster') && t.includes('है'));
  assert.ok(!t.includes('the'));
});

test('BM25 ranks the matching note first and returns a snippet', () => {
  const entries = [
    { id: 'a', title: 'Grocery list', body: 'buy milk and eggs', createdAt: '2026-01-01T10:00:00Z' },
    { id: 'b', title: 'Standup', body: 'shipping the auth service this week', createdAt: '2026-01-02T10:00:00Z' }
  ];
  const res = searchBM25(entries, 'auth service');
  assert.equal(res[0].entry.id, 'b');
  assert.ok(res[0].snippet.length > 0);
});

test('search works across scripts', () => {
  const entries = [{ id: 'x', title: 'मीटिंग', body: 'रविवार को मीटिंग है', createdAt: '2026-01-01T10:00:00Z' }];
  const res = searchBM25(entries, 'मीटिंग');
  assert.equal(res.length, 1);
});

test('cleanTranscript strips fillers and fixes punctuation', () => {
  const out = cleanTranscript('um so basically the deploy ,it failed . and then we fixed it', {});
  assert.ok(!/\bum\b/i.test(out));
  assert.ok(!/ ,/.test(out));
  assert.ok(out.endsWith('.'));
});

test('dictionary replacement is word-boundary safe', () => {
  assert.equal(applyDictionary('ebit da is fine', 'ebit da => EBITDA'), 'EBITDA is fine');
});

test('formatRuleBased todos, first word capitalised', () => {
  const out = formatRuleBased('call ravi. ship the build.', 'todos', {});
  assert.equal(out, '- [ ] Call ravi\n- [ ] ship the build');
});

test('makeTitle truncates long first lines', () => {
  assert.equal(makeTitle('x'.repeat(80)).length, 57);
});

test('custom modes flow into prompts', () => {
  const modes = getAllModes([{ id: 'c1', label: 'LinkedIn post', prompt: 'Make it punchy' }]);
  assert.ok(modes.some((m) => m.id === 'c1'));
  const p = buildNotePrompt('c1', 'raw text', '', [], [{ id: 'c1', label: 'LinkedIn post', prompt: 'Make it punchy' }]);
  assert.ok(p.system.includes('Make it punchy'));
});

test('ask prompt embeds numbered notes', () => {
  const p = buildAskPrompt('what did I say?', [
    { entry: { createdAt: '2026-01-01T10:00:00Z', title: 'Note', body: 'hello' }, snippet: 'hello' }
  ]);
  assert.ok(p.user.includes('[1]') && p.user.includes('hello'));
});

test('streaks and day keys', () => {
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(localDayKey(new Date())));
  const s = streaks([{ createdAt: new Date().toISOString() }]);
  assert.equal(s.current, 1);
});

test('insights compute', () => {
  const now = new Date().toISOString();
  const entries = [
    { kind: 'note', body: 'one two three four', createdAt: now, mode: 'clean' },
    { kind: 'journal', body: 'felt good', mood: 'Calm', createdAt: now }
  ];
  const ins = computeInsights(entries, { days: 7 });
  assert.equal(ins.total, 2);
  assert.equal(ins.journal, 1);
  assert.equal(ins.daily.length, 7);
  assert.equal(ins.todoOpen, 0);
});

test('entry seconds fall back to the WPM estimate', () => {
  assert.ok(entrySeconds({ body: 'word '.repeat(130), raw: '' }) >= 55);
});

test('vad flags a real utterance and reports silence after it ends', () => {
  const vad = createVad();
  for (let i = 0; i < 60; i++) vad.feed(0.002, 16.7); // room tone settles the floor
  for (let i = 0; i < 60; i++) vad.feed(0.08, 16.7); // about a second of speech
  assert.ok(vad.speaking(), 'speech should be active');
  for (let i = 0; i < 60; i++) vad.feed(0.002, 16.7); // about a second of quiet
  assert.ok(!vad.speaking(), 'speech should have ended');
  assert.ok(vad.speechSeen(), 'a finished utterance should be seen');
  assert.ok(vad.silenceMs() > 0, 'silence timer should be running');
});

test('vad ignores a single loud blip as speech', () => {
  const vad = createVad();
  for (let i = 0; i < 60; i++) vad.feed(0.002, 16.7);
  vad.feed(0.08, 16.7); // one loud frame
  for (let i = 0; i < 120; i++) vad.feed(0.002, 16.7);
  assert.ok(!vad.speechSeen(), 'a single loud frame is not speech');
});
