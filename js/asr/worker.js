/* TinyASR Web Worker (module). Runs the WebAssembly recognizer off the main thread.
 * Messages in:
 *   {type:'init', requestId, wasm}                         -> {type:'ready'}
 *   {type:'model', requestId, file, model, vad, para}      -> {type:'loaded'}   (gzipped or plain bytes)
 *   {type:'start', requestId, file, lang, keywords}        -> {type:'started'}  then 'events' per audio chunk
 *   {type:'audio', pcm}                                    -> {type:'events', ev}
 *   {type:'stop', requestId}                               -> {type:'events', ev, final:true} + {type:'stopped'}
 *   {type:'file', requestId, file, lang, pcm, keywords}    -> {type:'progress'} ... {type:'result', text}
 */
import { TinyASR, wordsToText } from './tinyasr-core.js';

let asr = null;
let session = null;

async function gunzip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 2 || b[0] !== 0x1f || b[1] !== 0x8b) return b;
  const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function stopSession() {
  if (!session) return [];
  let ev = [];
  try { ev = session.finish(); } finally { session.free(); session = null; }
  return ev;
}

self.onmessage = async (event) => {
  const m = event.data || {};
  const { requestId } = m;
  try {
    if (m.type === 'init') {
      if (!asr) asr = await TinyASR.create(m.wasm);
      self.postMessage({ type: 'ready', requestId });
    } else if (m.type === 'model') {
      if (!asr.models[m.file]) {
        self.postMessage({ type: 'status', requestId, status: 'Unpacking speech model…' });
        const [model, vad, para] = await Promise.all([gunzip(m.model), gunzip(m.vad), m.para ? gunzip(m.para) : null]);
        self.postMessage({ type: 'status', requestId, status: 'Loading speech model…' });
        asr.load(m.file, model, vad, para);
      }
      self.postMessage({ type: 'loaded', requestId, langs: asr.langs(m.file) });
    } else if (m.type === 'start') {
      stopSession();
      session = asr.session(m.file, m.lang, { keywords: m.keywords || [] });
      self.postMessage({ type: 'started', requestId });
    } else if (m.type === 'audio') {
      if (session) {
        const ev = session.push(m.pcm);
        if (ev.length) self.postMessage({ type: 'events', ev });
      }
    } else if (m.type === 'stop') {
      self.postMessage({ type: 'events', ev: stopSession(), final: true });
      self.postMessage({ type: 'stopped', requestId });
    } else if (m.type === 'file') {
      stopSession();
      const pieces = asr.transcribe(m.file, m.lang, m.pcm, {
        keywords: m.keywords || [],
        onProgress: (p) => self.postMessage({ type: 'progress', requestId, progress: p })
      });
      self.postMessage({ type: 'result', requestId, text: wordsToText(pieces) });
    }
  } catch (err) {
    self.postMessage({ type: 'error', requestId, error: err?.message || String(err) });
  }
};
