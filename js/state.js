/* Bolo shared state, settings and passcode hashing. Extracted from app.js in v1.1. */

import { SpeechEngine } from './asr/engine.js';
import { normalizePackId } from './asr/packs.js';

const SETTINGS_KEY = 'bolo-settings-v1';
const DEFAULT_SETTINGS = {
  theme: 'light',
  packId: 'en',
  aiProvider: 'off',
  webllmModel: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  openaiUrl: 'http://localhost:11434/v1',
  openaiModel: 'qwen2.5:1.5b',
  openaiKey: '',
  dictionary: '',
  shortcuts: '',
  customRules: '',
  customModes: [],
  journalPinHash: '',
  supabaseUrl: '',
  supabaseKey: '',
  supabaseTable: 'bolo_entries',
  dismissedNotice: false,
  aiDeclined: false,
  autoStop: true,
  autoStopMigrated: false
};

const MOODS = ['Calm', 'Focused', 'Tired', 'Grateful', 'Stressed', 'Energized'];

const state = {
  settings: loadSettings(),
  route: 'notes',
  activeMode: 'clean',
  filterMode: 'all',
  searchQuery: '',
  notesCache: [],
  isRecording: false,
  recordTarget: 'note',
  mediaRecorder: null,
  audioChunks: [],
  audioStream: null,
  timerInterval: null,
  recordSeconds: 0,
  liveTranscript: '',
  recordError: '',
  rafId: null,
  audioCtx: null,
  vad: null,
  pauseHintShown: false,
  autoStopFired: false,
  autoModelStarted: false,
  engine: new SpeechEngine(),
  engineMode: 'webspeech',
  askQuestion: '',
  askAnswer: '',
  askResults: [],
  reflectionText: '',
  selectedMood: 'Calm',
  journalTags: '',
  journalUnlocked: false,
  activeAudioUrls: new Map()
};

function loadSettings() {
  try {
    const s = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
    s.packId = normalizePackId(s.packId);
    if (!s.autoStopMigrated) {
      s.autoStop = true;
      s.autoStopMigrated = true;
    }
    return s;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  applyTheme();
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', state.settings.theme === 'dark' ? '#0C0C0E' : '#F5F5F2');
  const label = document.getElementById('themeToggleLabel');
  if (label) {
    label.textContent = state.settings.theme === 'dark' ? 'Light mode' : 'Dark mode';
  }
}


async function sha256Hex(text) {
  const buf = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* Journal PIN: salted PBKDF2 (150k iterations). Legacy values were a plain
 * SHA-256 hex string; pinMatches() still accepts those and callers upgrade them. */
const PIN_ITERATIONS = 150000;

function bytesToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function derivePinRecord(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PIN_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return { v: 2, salt: bytesToHex(salt), hash: bytesToHex(new Uint8Array(bits)), iterations: PIN_ITERATIONS };
}

function parsePinRecord(raw) {
  if (!raw) return null;
  if (/^[0-9a-f]{64}$/.test(raw)) return { legacy: raw };
  try {
    const p = JSON.parse(raw);
    return p && p.salt && p.hash ? p : null;
  } catch {
    return null;
  }
}

async function pinMatches(storedRaw, pin) {
  const rec = parsePinRecord(storedRaw);
  if (!rec) return { ok: false };
  if (rec.legacy) {
    return { ok: (await sha256Hex(pin)) === rec.legacy, legacy: true };
  }
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(rec.salt), iterations: rec.iterations || PIN_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return { ok: bytesToHex(new Uint8Array(bits)) === rec.hash };
}

export { DEFAULT_SETTINGS, MOODS, state, saveSettings, applyTheme, sha256Hex, derivePinRecord, pinMatches };
