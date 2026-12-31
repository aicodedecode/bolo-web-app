/* Unified ASR Engine for Bolo.
 * 1. Checks if vendor/tinyasr/tinyasr.wasm is installed + pack is cached -> uses TinyASR WASM worker.
 * 2. Otherwise falls back cleanly to browser Web Speech API so live dictation works immediately.
 */

import { LANGUAGE_PACKS, readCachedPack } from './packs.js';
import { recommendedThreadCount } from './threads.js';
import { decodeAudioFileToPCM } from './helper.js';

export async function hasTinyASRWasm() {
  try {
    const res = await fetch('./vendor/tinyasr/tinyasr.wasm', { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

export class SpeechEngine {
  constructor() {
    this.mode = 'idle'; // 'tinyasr' | 'webspeech' | 'none'
    this.worker = null;
    this.recognition = null;
    this.pendingReq = 0;
  }

  async detectMode(packId) {
    const hasWasm = await hasTinyASRWasm();
    if (hasWasm) {
      const bytes = await readCachedPack(packId);
      if (bytes) {
        this.mode = 'tinyasr';
        return 'tinyasr';
      }
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      this.mode = 'webspeech';
      return 'webspeech';
    }
    this.mode = 'none';
    return 'none';
  }

  async ensureWorker(packId, keywords = []) {
    if (this.worker) return;
    const modelBytes = await readCachedPack(packId);
    if (!modelBytes) throw new Error('Selected language pack is not downloaded yet.');
    this.worker = new Worker('./js/asr/worker.js', { type: 'module' });

    await new Promise((resolve, reject) => {
      const requestId = ++this.pendingReq;
      const onMsg = (e) => {
        if (e.data.requestId !== requestId) return;
        this.worker.removeEventListener('message', onMsg);
        if (e.data.type === 'ready') resolve();
        else reject(new Error(e.data.error || 'Failed to initialize TinyASR'));
      };
      this.worker.addEventListener('message', onMsg);
      this.worker.postMessage({
        type: 'init',
        requestId,
        payload: { modelBytes, threads: recommendedThreadCount(), keywords }
      });
    });
  }

  startWebSpeech(packId, { onPartial, onFinal, onError } = {}) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      if (onError) onError(new Error('Web Speech API is not supported in this browser.'));
      return;
    }
    const pack = LANGUAGE_PACKS.find((p) => p.id === packId);
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = pack?.langCode || 'en-US';

    let finalText = '';
    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalText += chunk + ' ';
          if (onFinal) onFinal(finalText.trim());
        } else {
          interim += chunk;
        }
      }
      if (onPartial) onPartial((finalText + interim).trim());
    };
    rec.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted' && onError) {
        onError(new Error(`Speech recognition error: ${event.error}`));
      }
    };
    rec.start();
    this.recognition = rec;
  }

  stopWebSpeech() {
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        /* ignore */
      }
      this.recognition = null;
    }
  }

  async transcribeBlobOrFile(blobOrFile, packId, keywords = []) {
    const hasWasm = await hasTinyASRWasm();
    if (!hasWasm) {
      throw new Error(
        'Offline file transcription requires TinyASR WASM binaries in vendor/tinyasr/. See vendor/tinyasr/README.md.'
      );
    }
    await this.ensureWorker(packId, keywords);
    const pcm = await decodeAudioFileToPCM(blobOrFile, 16000);
    return new Promise((resolve, reject) => {
      const requestId = ++this.pendingReq;
      const onMsg = (e) => {
        if (e.data.requestId !== requestId) return;
        this.worker.removeEventListener('message', onMsg);
        if (e.data.type === 'result') resolve(e.data.text || '');
        else reject(new Error(e.data.error || 'Transcription failed'));
      };
      this.worker.addEventListener('message', onMsg);
      this.worker.postMessage({
        type: 'transcribe',
        requestId,
        payload: { pcm, sampleRate: 16000 }
      });
    });
  }
}
