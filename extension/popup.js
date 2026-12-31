/* Bolo Companion Extension Popup Logic */
const textEl = document.getElementById('extText');
const langEl = document.getElementById('extLang');
const recBtn = document.getElementById('extRecordBtn');
const insertBtn = document.getElementById('extInsertBtn');
const copyBtn = document.getElementById('extCopyBtn');
const statusEl = document.getElementById('extStatus');

let recognition = null;
let recording = false;

chrome.storage?.local.get(['boloExtLang'], (res) => {
  if (res?.boloExtLang) langEl.value = res.boloExtLang;
});

langEl.addEventListener('change', () => {
  chrome.storage?.local.set({ boloExtLang: langEl.value });
});

function cleanText(raw) {
  let t = (raw || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/\b(um+|uh+|er+|ah+|hmm+)\b[,\s]*/gi, '').trim();
  if (t && /^[a-z]/.test(t)) t = t.charAt(0).toUpperCase() + t.slice(1);
  return t;
}

recBtn.addEventListener('click', () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    statusEl.textContent = 'Web Speech API unavailable in this browser.';
    return;
  }

  if (recording && recognition) {
    recognition.stop();
    recording = false;
    recBtn.textContent = 'Record';
    recBtn.classList.remove('btn-record');
    recBtn.classList.add('btn-primary');
    textEl.value = cleanText(textEl.value);
    statusEl.textContent = 'Stopped. Click Insert or Copy.';
    return;
  }

  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = langEl.value || 'en-IN';
  let finalText = textEl.value ? textEl.value + ' ' : '';

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const chunk = event.results[i][0].transcript;
      if (event.results[i].isFinal) finalText += chunk + ' ';
      else interim += chunk;
    }
    textEl.value = (finalText + interim).trim();
  };

  recognition.onerror = (event) => {
    statusEl.textContent = `Error: ${event.error}`;
  };

  recognition.start();
  recording = true;
  recBtn.textContent = 'Stop';
  recBtn.classList.remove('btn-primary');
  recBtn.classList.add('btn-record');
  statusEl.textContent = 'Listening…';
});

insertBtn.addEventListener('click', async () => {
  const text = cleanText(textEl.value);
  if (!text) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'BOLO_INSERT_TEXT', text }, (resp) => {
    if (chrome.runtime.lastError || !resp?.ok) {
      statusEl.textContent = 'Focus a text field first, or use Copy.';
    } else {
      statusEl.textContent = 'Inserted into page.';
    }
  });
});

copyBtn.addEventListener('click', async () => {
  const text = cleanText(textEl.value);
  if (!text) return;
  await navigator.clipboard.writeText(text);
  statusEl.textContent = 'Copied to clipboard.';
});
