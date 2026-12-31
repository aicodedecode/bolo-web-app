/* Web Worker bridge for TinyASR WASM inference (v0.7).
 * Handles native gzip decompression for Hugging Face .tzf.gz packs via
 * DecompressionStream('gzip'), then initializes TinyASR WASM off the main thread.
 */

let asrInstance = null;

async function decompressIfGzip(bytes) {
  // Check gzip magic header: 0x1f, 0x8b
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support DecompressionStream("gzip").');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  return bytes;
}

self.onmessage = async (event) => {
  const { type, payload, requestId } = event.data || {};
  try {
    if (type === 'init') {
      self.postMessage({ type: 'status', requestId, status: 'Decompressing language pack…' });
      const rawBytes = await decompressIfGzip(payload.modelBytes);

      self.postMessage({ type: 'status', requestId, status: 'Loading TinyASR WASM module…' });
      const mod = await import('../../vendor/tinyasr/tinyasr.js');
      const factory = mod.createTinyASR || mod.default;
      if (typeof factory !== 'function') {
        throw new Error('vendor/tinyasr/tinyasr.js must export createTinyASR() or default factory.');
      }

      asrInstance = await factory({
        modelBytes: rawBytes,
        threads: payload.threads || 1,
        keywords: payload.keywords || []
      });

      self.postMessage({ type: 'ready', requestId });
      return;
    }

    if (type === 'transcribe') {
      if (!asrInstance) throw new Error('TinyASR worker is not initialized.');
      self.postMessage({ type: 'status', requestId, status: 'Transcribing locally…' });
      const text = await asrInstance.transcribe(payload.pcm, payload.sampleRate || 16000);
      self.postMessage({ type: 'result', requestId, text });
      return;
    }

    if (type === 'dispose') {
      if (asrInstance && typeof asrInstance.dispose === 'function') {
        await asrInstance.dispose();
      }
      asrInstance = null;
      self.postMessage({ type: 'disposed', requestId });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      error: err?.message || String(err)
    });
  }
};
