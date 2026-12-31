/* Thin JS binding over the TinyASR WebAssembly C API (include/tinyasr.h in github.com/dkaraush/tinyasr).
 * Single-threaded build (vendor/tinyasr/tinyasr*.wasm). Shared by the Web Worker and the Node test.
 * Audio: mono Float32, 16 kHz, [-1, 1]. One language per session or file.
 */

export class TinyASR {
  constructor(exports) {
    this.x = exports;
    this.models = {}; // file -> tinyasr_models*
  }

  static async create(wasmBytes) {
    const now = () => performance.now() / 1000;
    const { instance } = await WebAssembly.instantiate(wasmBytes, { env: { now } });
    return new TinyASR(instance.exports);
  }

  mem() { return new Uint8Array(this.x.memory.buffer); }

  str(p) {
    if (!p) return null;
    const m = this.mem();
    let e = p;
    while (m[e]) e++;
    return new TextDecoder().decode(m.slice(p, e));
  }

  put(bytes) {
    const p = this.x.tinyasr_alloc(bytes.length);
    this.mem().set(bytes, p);
    return [p, bytes.length];
  }

  cstr(s) { return this.put(new TextEncoder().encode(s + '\0')); }
  free([p, n]) { this.x.tinyasr_dealloc(p, n); }

  withPcm(a, f) {
    const p = this.x.tinyasr_alloc(a.length * 4);
    new Float32Array(this.x.memory.buffer, p, a.length).set(a);
    try { return f(p); } finally { this.x.tinyasr_dealloc(p, a.length * 4); }
  }

  /* model: uncompressed .tzf bytes; vad: uncompressed silero_vad.onnx; para: optional uncompressed .tpar */
  load(file, model, vad, para) {
    if (this.models[file]) return this.models[file];
    const x = this.x;
    const a = this.put(model);
    const v = this.put(vad);
    const err = x.tinyasr_alloc(512);
    this.mem()[err] = 0;
    const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 512);
    this.free(a); this.free(v);
    const e = this.str(err);
    x.tinyasr_dealloc(err, 512);
    if (!m) throw new Error(e || `Could not load ${file}`);
    if (para) {
      const pb = this.put(para), pe = x.tinyasr_alloc(256);
      x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
      this.free(pb); x.tinyasr_dealloc(pe, 256);
    }
    this.models[file] = m;
    return m;
  }

  langs(file) {
    const m = this.models[file];
    const out = [];
    const n = this.x.tinyasr_lang_count(m);
    for (let i = 0; i < n; i++) out.push(this.str(this.x.tinyasr_lang(m, i)));
    return out;
  }

  _create(make, lang) {
    const l = this.cstr(lang || ''), err = this.x.tinyasr_alloc(512);
    this.mem()[err] = 0;
    const p = make(l[0], err, 512);
    const e = this.str(err);
    this.free(l); this.x.tinyasr_dealloc(err, 512);
    if (!p) throw new Error(e || 'Could not start recognition');
    return p;
  }

  _context(setter, obj, keywords) {
    if (!keywords || !keywords.length) return;
    const t = this.cstr(keywords.join(', '));
    setter(obj, t[0], 0, 0, 0);
    this.free(t);
  }

  /* Live streaming session. Returns a handle with push(pcm) -> events[], finish() -> events[], free(). */
  session(file, lang, { beam = 1, keywords = [] } = {}) {
    const x = this.x, m = this.models[file];
    if (!m) throw new Error('Model not loaded');
    const s = this._create((l, err, n) => x.tinyasr_session_new(m, l, x.tinyasr_clock(), beam, 0, err, n), lang);
    this._context(x.tinyasr_session_set_context, s, keywords);
    const self = this;
    return {
      push(pcm) { return JSON.parse(self.str(self.withPcm(pcm, (p) => x.tinyasr_session_push(s, p, pcm.length))) || '[]'); },
      finish() { return JSON.parse(self.str(x.tinyasr_session_finish(s)) || '[]'); },
      free() { x.tinyasr_session_free(s); }
    };
  }

  /* Whole recording, full-context pass. onProgress(0..1). Returns array of words/pieces {text,start,end}. */
  transcribe(file, lang, pcm, { beam = 1, keywords = [], onProgress } = {}) {
    const x = this.x, m = this.models[file];
    if (!m) throw new Error('Model not loaded');
    const f = this._create((l, err, n) => x.tinyasr_file_new(m, l, beam, err, n), lang);
    this._context(x.tinyasr_file_set_context, f, keywords);
    const pieces = [];
    const total = pcm.length / 16000;
    const drain = () => {
      for (let r; (r = x.tinyasr_file_next(f));) {
        pieces.push(...JSON.parse(this.str(r)));
        if (onProgress && total > 0) onProgress(Math.min(1, x.tinyasr_file_position(f) / total));
      }
    };
    try {
      for (let off = 0; off < pcm.length; off += 80000) {
        const ch = pcm.subarray(off, Math.min(off + 80000, pcm.length));
        this.withPcm(ch, (p) => x.tinyasr_file_push(f, p, ch.length));
        drain();
      }
      x.tinyasr_file_finish(f);
      drain();
    } finally {
      x.tinyasr_file_free(f);
    }
    return pieces;
  }
}

/* Join TinyASR words into text: a word with join=true attaches to the previous one; "\n" words are line breaks. */
export function wordsToText(words) {
  let out = '';
  words.forEach((w, i) => {
    const t = w.text ?? '';
    if (t === '\n' || t === '\n\n') { out = out.trimEnd() + t; return; }
    out += (i && !w.join && !/\n$/.test(out) ? ' ' : '') + t;
  });
  return out.trim();
}
