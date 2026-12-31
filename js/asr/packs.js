/* TinyASR languages, model files and Cache API storage.
 * Models: huggingface.co/TelegramMessenger/TinyASR (models/*.tzf.gz, Apache-2.0). One model file serves several
 * languages; a recognition always runs in exactly one language code, so the user picks a language here.
 */

export const HF_BASE = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models';
const PACK_CACHE = 'bolo-tinyasr-packs-v2';
export const VAD_FILE = 'silero_vad.onnx.gz';
export const PARA_FILE = 'tinypar.tpar.gz';

// id: Bolo's setting value; lang: TinyASR language code; langCode: BCP-47 for the Web Speech fallback
export const LANGUAGE_PACKS = [
  { id: 'en', lang: 'en', label: 'English', langCode: 'en-IN', file: 'en-ru-uk.tzf.gz', sizeMB: 33 },
  { id: 'hi', lang: 'hi', label: 'Hindi (Hinglish, English words kept)', langCode: 'hi-IN', file: 'hi-mr-ur.tzf.gz', sizeMB: 32 },
  { id: 'hi-Deva', lang: 'hi-Deva', label: 'Hindi (pure Devanagari)', langCode: 'hi-IN', file: 'hi-mr-ur.tzf.gz', sizeMB: 32 },
  { id: 'mr', lang: 'mr', label: 'Marathi', langCode: 'mr-IN', file: 'hi-mr-ur.tzf.gz', sizeMB: 32 },
  { id: 'ur', lang: 'ur', label: 'Urdu', langCode: 'ur-IN', file: 'hi-mr-ur.tzf.gz', sizeMB: 32 },
  { id: 'bn', lang: 'bn', label: 'Bengali', langCode: 'bn-IN', file: 'bn.tzf.gz', sizeMB: 34 },
  { id: 'gu', lang: 'gu', label: 'Gujarati', langCode: 'gu-IN', file: 'gu-bn-pa-si-or-as.tzf.gz', sizeMB: 37 },
  { id: 'pa', lang: 'pa', label: 'Punjabi', langCode: 'pa-IN', file: 'gu-bn-pa-si-or-as.tzf.gz', sizeMB: 37 },
  { id: 'or', lang: 'or', label: 'Odia', langCode: 'or-IN', file: 'gu-bn-pa-si-or-as.tzf.gz', sizeMB: 37 },
  { id: 'as', lang: 'as', label: 'Assamese', langCode: 'as-IN', file: 'gu-bn-pa-si-or-as.tzf.gz', sizeMB: 37 },
  { id: 'ta', lang: 'ta', label: 'Tamil', langCode: 'ta-IN', file: 'ta-te-kn-ml.tzf.gz', sizeMB: 37 },
  { id: 'te', lang: 'te', label: 'Telugu', langCode: 'te-IN', file: 'ta-te-kn-ml.tzf.gz', sizeMB: 37 },
  { id: 'kn', lang: 'kn', label: 'Kannada', langCode: 'kn-IN', file: 'ta-te-kn-ml.tzf.gz', sizeMB: 37 },
  { id: 'ml', lang: 'ml', label: 'Malayalam', langCode: 'ml-IN', file: 'ta-te-kn-ml.tzf.gz', sizeMB: 37 },
  { id: 'es', lang: 'es', label: 'Spanish', langCode: 'es-ES', file: 'en-es-it-pt.tzf.gz', sizeMB: 32 },
  { id: 'pt', lang: 'pt', label: 'Portuguese', langCode: 'pt-BR', file: 'en-es-it-pt.tzf.gz', sizeMB: 32 },
  { id: 'it', lang: 'it', label: 'Italian', langCode: 'it-IT', file: 'en-es-it-pt.tzf.gz', sizeMB: 32 },
  { id: 'fr', lang: 'fr', label: 'French', langCode: 'fr-FR', file: 'fr-de.tzf.gz', sizeMB: 32 },
  { id: 'de', lang: 'de', label: 'German', langCode: 'de-DE', file: 'fr-de.tzf.gz', sizeMB: 32 },
  { id: 'ru', lang: 'ru', label: 'Russian', langCode: 'ru-RU', file: 'en-ru-uk.tzf.gz', sizeMB: 33 },
  { id: 'ar', lang: 'ar', label: 'Arabic', langCode: 'ar-SA', file: 'ar.tzf.gz', sizeMB: 31 },
  { id: 'zh', lang: 'zh-Hans', label: 'Chinese (Simplified)', langCode: 'zh-CN', file: 'zh.tzf.gz', sizeMB: 37 },
  { id: 'ja', lang: 'ja', label: 'Japanese', langCode: 'ja-JP', file: 'ja.tzf.gz', sizeMB: 37 },
  { id: 'ko', lang: 'ko', label: 'Korean', langCode: 'ko-KR', file: 'ko.tzf.gz', sizeMB: 36 },
  { id: 'tr', lang: 'tr', label: 'Turkish', langCode: 'tr-TR', file: 'tr-az.tzf.gz', sizeMB: 31 },
  { id: 'id', lang: 'id', label: 'Indonesian', langCode: 'id-ID', file: 'id-ms.tzf.gz', sizeMB: 31 },
  { id: 'vi', lang: 'vi', label: 'Vietnamese', langCode: 'vi-VN', file: 'vi.tzf.gz', sizeMB: 35 },
  { id: 'fa', lang: 'fa', label: 'Persian', langCode: 'fa-IR', file: 'fa.tzf.gz', sizeMB: 36 },
  { id: 'pl', lang: 'pl', label: 'Polish', langCode: 'pl-PL', file: 'pl-cs-sk.tzf.gz', sizeMB: 32 },
  { id: 'nl', lang: 'nl', label: 'Dutch', langCode: 'nl-NL', file: 'nl-sv-no-da-is-af.tzf.gz', sizeMB: 37 }
];

// v0.7 stored pack ids that never matched real files; map them to a language
const LEGACY_IDS = {
  'en-ru-uk': 'en', 'hi-mr-ur': 'hi', 'en-es-it-pt': 'es', 'fr-de': 'fr', 'gu': 'gu', 'pa': 'pa', 'bn': 'bn',
  'ta': 'ta', 'te': 'te', 'kn': 'kn', 'ml': 'ml', 'pl-cs': 'pl', 'nl-sv': 'nl', 'id-ms': 'id'
};

export function normalizePackId(id) {
  if (LANGUAGE_PACKS.some((p) => p.id === id)) return id;
  return LEGACY_IDS[id] || 'en';
}

export function getPack(id) {
  return LANGUAGE_PACKS.find((p) => p.id === normalizePackId(id));
}

export function fileUrl(file) {
  return `${HF_BASE}/${file}`;
}

export function getPackUrl(packId) {
  const pack = getPack(packId);
  return pack ? fileUrl(pack.file) : null;
}

async function cacheMatch(url) {
  if (!('caches' in self)) return null;
  const cache = await caches.open(PACK_CACHE);
  return cache.match(url);
}

export async function isPackCached(packId) {
  const url = getPackUrl(packId);
  return Boolean(url && (await cacheMatch(url)));
}

/* Download one file into the cache (with progress 0..100); returns its bytes (still gzipped). */
async function downloadFile(file, onProgress) {
  const url = fileUrl(file);
  const hit = await cacheMatch(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${file}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (onProgress && total) onProgress(Math.round((loaded / total) * 100));
  }
  const blob = new Blob(chunks, { type: 'application/gzip' });
  if ('caches' in self) {
    const cache = await caches.open(PACK_CACHE);
    await cache.put(url, new Response(blob));
  }
  return new Uint8Array(await blob.arrayBuffer());
}

export async function downloadPack(packId, onProgress) {
  const pack = getPack(packId);
  if (!pack) throw new Error(`Unknown language: ${packId}`);
  await downloadFile(VAD_FILE);
  await downloadFile(PARA_FILE).catch(() => null);
  return downloadFile(pack.file, onProgress);
}

export async function deletePack(packId) {
  if (!('caches' in self)) return;
  const pack = getPack(packId);
  if (!pack) return;
  const cache = await caches.open(PACK_CACHE);
  await cache.delete(fileUrl(pack.file));
}

export async function readCachedFile(file) {
  const hit = await cacheMatch(fileUrl(file));
  return hit ? new Uint8Array(await hit.arrayBuffer()) : null;
}

export async function readCachedPack(packId) {
  const pack = getPack(packId);
  return pack ? readCachedFile(pack.file) : null;
}

export { downloadFile };
