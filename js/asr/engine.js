/* Bolo speech engine.
 * 1. TinyASR (WebAssembly, fully offline) once the chosen language's model is downloaded: live streaming dictation
 *    from the mic (AudioWorklet -> 16 kHz chunks -> worker) and full-context transcription of uploaded files.
 * 2. Otherwise the browser's Web Speech API for live dictation (needs internet in Chrome; Bolo does not open the mic
 *    itself in this mode, because on Android the two can't share the microphone).
 */

import { getPack, normalizePackId, readCachedPack, readCachedFile, isPackCached, VAD_FILE, PARA_FILE } from './packs.js';
import { decodeAudioFileToPCM } from './helper.js';
import { wordsToText } from './tinyasr-core.js';

const WASM_DIR = new URL('../../vendor/tinyasr/', import.meta.url);
let wasmCheck = null;

export function hasTinyASRWasm() {
  if (!wasmCheck) {
    wasmCheck = (async () => {
      if (typeof WebAssembly !== 'object' || typeof DecompressionStream === 'undefined') return false;
      try {
        const res = await fetch(new URL('tinyasr.wasm', WASM_DIR), { method: 'HEAD', cache: 'no-store' });
        return res.ok;
      } catch {
        return false;
      }
    })();
  }
  return wasmCheck;
}

async function fetchWasm() {
  // relaxed-SIMD build where the browser supports it (faster, same results), else the plain SIMD build
  try {
    const r = await fetch(new URL('tinyasr-relaxed.wasm', WASM_DIR));
    if (r.ok) {
      const b = await r.arrayBuffer();
      if (WebAssembly.validate(b)) return b;
    }
  } catch { /* fall through */ }
  const r = await fetch(new URL('tinyasr.wasm', WASM_DIR));
  if (!r.ok) throw new Error(`TinyASR engine missing (${r.status})`);
  const b = await r.arrayBuffer();
  if (!WebAssembly.validate(b)) throw new Error('This browser cannot run the TinyASR engine (needs WebAssembly SIMD).');
  return b;
}

/* Mic feed for the ASR worker: downsampled to 16 kHz; 40 ms chunks under the
   adaptive noise floor are zeroed so room noise (fan, traffic, hum) is not
   transcribed as words. Speech must clear the floor by 2.5x to pass. */
const WORKLET = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[];this.floor=0.004}
process(i){const c=i[0]&&i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){let o=Float32Array.from(this.o);this.o=[];let s=0;for(let j=0;j<o.length;j++)s+=o[j]*o[j];const rms=Math.sqrt(s/o.length);if(rms<this.floor*2.5){this.floor=Math.min(0.03,Math.max(0.0008,this.floor+(rms-this.floor)*0.08));o=new Float32Array(o.length)}else if(rms<this.floor*10){this.floor=Math.min(0.03,this.floor+(rms-this.floor)*0.01)}else{this.floor=Math.max(0.0008,this.floor*0.998)}this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("bolo-16k",P)`;

export class SpeechEngine {
  constructor() {
    this.mode = 'idle'; // 'tinyasr' | 'webspeech' | 'none'
    this.worker = null;
    this.workerReady = null;
    this.loadedFile = null;
    this.reqId = 0;
    this.recognition = null;
    this.live = null;
  }

  async detectMode(packId) {
    if ((await hasTinyASRWasm()) && (await isPackCached(packId))) return (this.mode = 'tinyasr');
    if (window.SpeechRecognition || window.webkitSpeechRecognition) return (this.mode = 'webspeech');
    return (this.mode = 'none');
  }

  /* ---- worker plumbing ---- */
  _request(msg, transfer = [], { onStatus, onProgress, until = ['ready', 'loaded', 'started', 'stopped', 'result'] } = {}) {
    const requestId = ++this.reqId;
    return new Promise((resolve, reject) => {
      const onMsg = (e) => {
        const d = e.data;
        if (d.requestId !== requestId) return;
        if (d.type === 'status') { onStatus?.(d.status); return; }
        if (d.type === 'progress') { onProgress?.(d.progress); return; }
        this.worker.removeEventListener('message', onMsg);
        if (d.type === 'error') reject(new Error(d.error));
        else if (until.includes(d.type)) resolve(d);
      };
      this.worker.addEventListener('message', onMsg);
      this.worker.postMessage({ ...msg, requestId }, transfer);
    });
  }

  async _ensureWorker() {
    if (!this.workerReady) {
      this.workerReady = (async () => {
        this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        this.worker.addEventListener('error', (e) => console.error('TinyASR worker error', e.message || e));
        const wasm = await fetchWasm();
        await this._request({ type: 'init', wasm }, [wasm]);
      })().catch((err) => {
        this.workerReady = null;
        this.worker?.terminate();
        this.worker = null;
        throw err;
      });
    }
    return this.workerReady;
  }

  async ensureModel(packId, onStatus) {
    const pack = getPack(packId);
    await this._ensureWorker();
    if (this.loadedFile === pack.file) return pack;
    if (this.loading?.file === pack.file) { onStatus?.('Loading speech model…'); await this.loading.p; return pack; }
    const p = this._loadModel(pack, onStatus);
    this.loading = { file: pack.file, p };
    try { await p; } finally { if (this.loading?.p === p) this.loading = null; }
    return pack;
  }

  async _loadModel(pack, onStatus) {
    onStatus?.('Loading speech model…');
    const [model, vad, para] = await Promise.all([
      readCachedPack(pack.id),
      readCachedFile(VAD_FILE),
      readCachedFile(PARA_FILE)
    ]);
    if (!model || !vad) throw new Error(`The ${pack.label} model is not downloaded yet. Download it in Settings.`);
    const transfer = [model.buffer, vad.buffer].concat(para ? [para.buffer] : []);
    await this._request({ type: 'model', file: pack.file, model, vad, para }, transfer, { onStatus });
    this.loadedFile = pack.file;
  }

  /* ---- TinyASR live dictation on an already-open mic stream ---- */
  async startLive(stream, packId, { keywords = [], onPartial, onStatus } = {}) {
    const pack = await this.ensureModel(packId, onStatus);
    await this._request({ type: 'start', file: pack.file, lang: pack.lang, keywords });

    const committed = [];
    let partial = [];
    const emit = () => onPartial?.(wordsToText(committed.concat(partial)));
    const onEvents = (e) => {
      if (e.data.type !== 'events') return;
      for (const ev of e.data.ev) {
        if (ev.type === 'commit') { committed.push(...ev.words); partial = []; }
        else if (ev.type === 'replace') { committed.splice(0, committed.length, ...ev.words); partial = []; }
        else if (ev.type === 'partial') partial = [...(ev.open || []), ...(ev.tail || [])];
      }
      emit();
    };
    this.worker.addEventListener('message', onEvents);

    const ctx = new AudioContext();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'bolo-16k');
    node.port.onmessage = (ev) => {
      const pcm = ev.data;
      this.worker.postMessage({ type: 'audio', pcm }, [pcm.buffer]);
    };
    src.connect(node);
    if (ctx.state === 'suspended') await ctx.resume();
    this.live = { ctx, src, node, onEvents, committed, getText: () => wordsToText(committed.concat(partial)) };
  }

  async stopLive() {
    const live = this.live;
    if (!live) return '';
    this.live = null;
    try { live.src.disconnect(); live.node.port.onmessage = null; } catch { /* ignore */ }
    live.ctx.close().catch(() => {});
    await this._request({ type: 'stop' });
    this.worker.removeEventListener('message', live.onEvents);
    return wordsToText(live.committed) || live.getText();
  }

  /* ---- Web Speech fallback ---- */
  startWebSpeech(packId, { onPartial, onError } = {}) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      onError?.(new Error('Live dictation is not supported in this browser. Download a language model in Settings.'));
      return false;
    }
    const pack = getPack(packId);
    const state = { finalText: '', interim: '', active: true, rec: null };
    const begin = () => {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = pack?.langCode || 'en-IN';
      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const chunk = event.results[i][0].transcript;
          if (event.results[i].isFinal) state.finalText += chunk.trim() + ' ';
          else interim += chunk;
        }
        state.interim = interim;
        onPartial?.((state.finalText + interim).trim());
      };
      rec.onerror = (event) => {
        if (['no-speech', 'aborted'].includes(event.error)) return;
        state.active = false;
        const hint = {
          'not-allowed': 'Mic blocked. Click the icon left of the address bar, set Microphone to Allow, then record again.',
          'audio-capture': 'No microphone found. Connect one, or pick it in your browser sound settings, then record again.',
          network: 'Web Speech needs internet. Download a language model in Settings for offline dictation.'
        }[event.error];
        onError?.(new Error(hint || `Speech recognition error: ${event.error}`));
      };
      // Android Chrome ends a "continuous" session after each pause: keep it going until the user stops
      rec.onend = () => {
        if (state.interim) { state.finalText += state.interim.trim() + ' '; state.interim = ''; }
        if (state.active) { try { begin(); } catch { /* ignore */ } }
      };
      rec.start();
      state.rec = rec;
    };
    begin();
    this.recognition = state;
    return true;
  }

  stopWebSpeech() {
    const s = this.recognition;
    if (!s) return '';
    this.recognition = null;
    s.active = false;
    try { s.rec?.stop(); } catch { /* ignore */ }
    return (s.finalText + s.interim).trim();
  }

  /* ---- whole file / recording ---- */
  async transcribeBlobOrFile(blobOrFile, packId, keywords = [], { onProgress, onStatus } = {}) {
    if (!(await hasTinyASRWasm())) throw new Error('This browser cannot run offline transcription.');
    if (!(await isPackCached(packId))) {
      throw new Error(`Download the ${getPack(packId).label} model in Settings to transcribe files offline.`);
    }
    const pack = await this.ensureModel(packId, onStatus);
    onStatus?.('Decoding audio…');
    const pcm = await decodeAudioFileToPCM(blobOrFile, 16000);
    onStatus?.('Transcribing locally…');
    const d = await this._request(
      { type: 'file', file: pack.file, lang: pack.lang, pcm, keywords },
      [pcm.buffer],
      { onProgress }
    );
    return d.text || '';
  }
}

export { normalizePackId };
