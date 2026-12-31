/* TinyASR language pack definitions & Cache API downloader.
 * Packs mirror TelegramMessenger/TinyASR on Hugging Face (~30-38 MB each).
 */

const HF_BASE = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models';
const PACK_CACHE = 'bolo-tinyasr-packs-v1';

export const LANGUAGE_PACKS = [
  { id: 'hi-mr-ur', label: 'Hindi / Marathi / Urdu', langCode: 'hi-IN', file: 'hi-mr-ur.tzf.gz', sizeMB: 33 },
  { id: 'en-ru-uk', label: 'English / Russian / Ukrainian', langCode: 'en-US', file: 'en-ru-uk.tzf.gz', sizeMB: 34 },
  { id: 'en-es-it-pt', label: 'English / Spanish / Italian / Portuguese', langCode: 'en-US', file: 'en-es-it-pt.tzf.gz', sizeMB: 36 },
  { id: 'bn', label: 'Bengali', langCode: 'bn-IN', file: 'bn.tzf.gz', sizeMB: 32 },
  { id: 'ta', label: 'Tamil', langCode: 'ta-IN', file: 'ta.tzf.gz', sizeMB: 32 },
  { id: 'te', label: 'Telugu', langCode: 'te-IN', file: 'te.tzf.gz', sizeMB: 32 },
  { id: 'gu', label: 'Gujarati', langCode: 'gu-IN', file: 'gu.tzf.gz', sizeMB: 32 },
  { id: 'kn', label: 'Kannada', langCode: 'kn-IN', file: 'kn.tzf.gz', sizeMB: 32 },
  { id: 'ml', label: 'Malayalam', langCode: 'ml-IN', file: 'ml.tzf.gz', sizeMB: 32 },
  { id: 'pa', label: 'Punjabi', langCode: 'pa-IN', file: 'pa.tzf.gz', sizeMB: 32 },
  { id: 'fr-de', label: 'French / German', langCode: 'fr-FR', file: 'fr-de.tzf.gz', sizeMB: 35 },
  { id: 'ar', label: 'Arabic', langCode: 'ar-SA', file: 'ar.tzf.gz', sizeMB: 34 },
  { id: 'zh', label: 'Chinese (Mandarin)', langCode: 'zh-CN', file: 'zh.tzf.gz', sizeMB: 36 },
  { id: 'ja', label: 'Japanese', langCode: 'ja-JP', file: 'ja.tzf.gz', sizeMB: 35 },
  { id: 'ko', label: 'Korean', langCode: 'ko-KR', file: 'ko.tzf.gz', sizeMB: 34 },
  { id: 'tr', label: 'Turkish', langCode: 'tr-TR', file: 'tr.tzf.gz', sizeMB: 33 },
  { id: 'id-ms', label: 'Indonesian / Malay', langCode: 'id-ID', file: 'id-ms.tzf.gz', sizeMB: 33 },
  { id: 'vi', label: 'Vietnamese', langCode: 'vi-VN', file: 'vi.tzf.gz', sizeMB: 33 },
  { id: 'pl-cs', label: 'Polish / Czech', langCode: 'pl-PL', file: 'pl-cs.tzf.gz', sizeMB: 34 },
  { id: 'nl-sv', label: 'Dutch / Swedish', langCode: 'nl-NL', file: 'nl-sv.tzf.gz', sizeMB: 34 }
];

export function getPackUrl(packId) {
  const pack = LANGUAGE_PACKS.find((p) => p.id === packId);
  return pack ? `${HF_BASE}/${pack.file}` : null;
}

export async function isPackCached(packId) {
  if (!('caches' in window)) return false;
  const url = getPackUrl(packId);
  if (!url) return false;
  const cache = await caches.open(PACK_CACHE);
  const match = await cache.match(url);
  return Boolean(match);
}

export async function downloadPack(packId, onProgress) {
  const url = getPackUrl(packId);
  if (!url) throw new Error(`Unknown pack: ${packId}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);

  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (onProgress && total) {
      onProgress(Math.round((loaded / total) * 100));
    }
  }

  const blob = new Blob(chunks, { type: 'application/gzip' });
  const cache = await caches.open(PACK_CACHE);
  await cache.put(url, new Response(blob));
  return blob;
}

export async function deletePack(packId) {
  if (!('caches' in window)) return;
  const url = getPackUrl(packId);
  if (!url) return;
  const cache = await caches.open(PACK_CACHE);
  await cache.delete(url);
}

export async function readCachedPack(packId) {
  if (!('caches' in window)) return null;
  const url = getPackUrl(packId);
  if (!url) return null;
  const cache = await caches.open(PACK_CACHE);
  const match = await cache.match(url);
  if (!match) return null;
  return new Uint8Array(await match.arrayBuffer());
}
