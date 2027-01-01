/* Pluggable AI writing layer for Bolo v0.3.
 * Supports custom modes alongside built-in note modes.
 */

import { formatRuleBased, getDictionaryTerms } from './cleanup.js';
import { buildNotePrompt, buildAskPrompt, buildReflectionPrompt } from './prompts.js';

let webllmEngine = null;
let webllmLoadedId = null;
const confirmedThisSession = new Set();
const declinedThisSession = new Set();

export const WEBLLM_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 1.5B', sizeMB: 800 },
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', label: 'Qwen2.5 0.5B', sizeMB: 400 }
];

function webllmModelId(settings) {
  const known = WEBLLM_MODELS.some((m) => m.id === settings.webllmModel);
  return known ? settings.webllmModel : WEBLLM_MODELS[0].id;
}

/* WebLLM progress lines are long multi-sentence strings; keep the toast readable. */
function shapeProgress(text) {
  const t = String(text || '');
  const pct = (t.match(/(\d+%)/) || [])[1] || '';
  if (/finish|ready/i.test(t)) return 'AI model ready.';
  if (/fetch/i.test(t)) return pct ? `Downloading AI model… ${pct}` : 'Downloading AI model…';
  return pct ? `Loading AI model… ${pct}` : 'Loading AI model…';
}

function webllmCacheKey(modelId) {
  return modelId.replace(/-MLC$/, '').toLowerCase();
}

export async function isWebLLMCached(settings) {
  try {
    const key = webllmCacheKey(webllmModelId(settings));
    const names = await caches.keys();
    return names.some((n) => n.toLowerCase().includes(key));
  } catch {
    return false;
  }
}

export async function ensureWebLLMModel(settings, onProgress) {
  const modelId = webllmModelId(settings);
  if (webllmEngine && webllmLoadedId === modelId) return webllmEngine;
  if (webllmEngine) {
    try { await webllmEngine.unload(); } catch { /* older builds have no unload */ }
    webllmEngine = null;
    webllmLoadedId = null;
  }
  const webllm = await import('https://esm.run/@mlc-ai/web-llm');
  webllmEngine = await webllm.CreateMLCEngine(modelId, {
    initProgressCallback: (info) => {
      if (onProgress) onProgress(shapeProgress(info.text));
    }
  });
  webllmLoadedId = modelId;
  return webllmEngine;
}

export async function removeWebLLMModel(settings) {
  try {
    const key = webllmCacheKey(webllmModelId(settings));
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.toLowerCase().includes(key)).map((n) => caches.delete(n)));
  } catch { /* cache API unavailable */ }
  if (webllmEngine) {
    try { await webllmEngine.unload(); } catch { /* ignore */ }
  }
  webllmEngine = null;
  webllmLoadedId = null;
}

async function callOpenAICompatible(settings, system, user) {
  const baseUrl = (settings.openaiUrl || 'http://localhost:11434/v1').replace(/\/+$/, '');
  const model = settings.openaiModel || 'qwen2.5:1.5b';
  const headers = { 'Content-Type': 'application/json' };
  if (settings.openaiKey) {
    headers.Authorization = `Bearer ${settings.openaiKey}`;
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ]
    })
  });

  if (!res.ok) throw new Error(`LLM server responded with ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function callWebLLM(settings, system, user, onProgress, confirmDownload) {
  const modelId = webllmModelId(settings);
  if (!webllmEngine || webllmLoadedId !== modelId) {
    const meta = WEBLLM_MODELS.find((m) => m.id === modelId) || WEBLLM_MODELS[0];
    if (!confirmedThisSession.has(modelId)) {
      let cached = false;
      try { cached = await isWebLLMCached(settings); } catch { cached = false; }
      if (!cached) {
        if (settings.aiDeclined || declinedThisSession.has(modelId)) {
          throw new Error('AI model download declined; using rule-based cleanup.');
        }
        if (typeof confirmDownload === 'function') {
          const ok = await confirmDownload(modelId, meta.sizeMB);
          if (!ok) {
            declinedThisSession.add(modelId);
            throw new Error('AI model download declined; using rule-based cleanup.');
          }
          confirmedThisSession.add(modelId);
        }
      }
    }
    await ensureWebLLMModel(settings, onProgress);
  }

  const reply = await webllmEngine.chat.completions.create({
    temperature: 0.2,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ]
  });
  return reply.choices?.[0]?.message?.content?.trim() || '';
}

async function runLLM(settings, system, user, onProgress, confirmDownload) {
  const provider = settings.aiProvider || 'off';
  if (provider === 'openai') return callOpenAICompatible(settings, system, user);
  if (provider === 'webllm') return callWebLLM(settings, system, user, onProgress, confirmDownload);
  return null;
}

export async function processNote(raw, mode, settings, onProgress, confirmDownload) {
  const provider = settings.aiProvider || 'off';
  if (provider === 'off') {
    return formatRuleBased(raw, mode, settings);
  }
  try {
    const { system, user } = buildNotePrompt(
      mode,
      raw,
      settings.customRules || '',
      getDictionaryTerms(settings.dictionary || ''),
      settings.customModes || []
    );
    const result = await runLLM(settings, system, user, onProgress, confirmDownload);
    return result || formatRuleBased(raw, mode, settings);
  } catch (err) {
    console.warn('AI formatting failed, falling back to rule-based cleanup:', err);
    return formatRuleBased(raw, mode, settings);
  }
}

export async function answerQuestion(question, results, settings, onProgress, confirmDownload) {
  if (!results.length) {
    return 'No matching notes found yet. Try another keyword or record a note first.';
  }
  const provider = settings.aiProvider || 'off';
  if (provider !== 'off') {
    try {
      const { system, user } = buildAskPrompt(question, results);
      const ans = await runLLM(settings, system, user, onProgress, confirmDownload);
      if (ans) return ans;
    } catch (err) {
      console.warn('Ask LLM fallback to extractive citations:', err);
    }
  }
  const lines = results.slice(0, 3).map((r, i) => `${r.snippet} [${i + 1}]`);
  return `From your saved notes:\n\n${lines.join('\n\n')}`;
}

export async function generateWeeklyReflection(entries, settings, onProgress, confirmDownload) {
  if (!entries.length) return 'Record a few journal entries this week to see your reflection.';
  const provider = settings.aiProvider || 'off';
  if (provider !== 'off') {
    try {
      const { system, user } = buildReflectionPrompt(entries);
      const text = await runLLM(settings, system, user, onProgress, confirmDownload);
      if (text) return text;
    } catch (err) {
      console.warn('Reflection LLM fallback:', err);
    }
  }

  const moods = {};
  for (const e of entries) {
    const m = e.mood || 'unspecified';
    moods[m] = (moods[m] || 0) + 1;
  }
  const topMood = Object.entries(moods).sort((a, b) => b[1] - a[1])[0]?.[0] || 'mixed';
  const totalWords = entries.reduce((sum, e) => sum + (e.body || '').split(/\s+/).filter(Boolean).length, 0);
  return `You recorded ${entries.length} journal ${entries.length === 1 ? 'entry' : 'entries'} (${totalWords} words) over the past 7 days. Your most frequent mood was "${topMood}". Enable WebLLM or Ollama in Settings for an AI-written narrative summary.`;
}
