/* Content script: inserts dictated text cleanly at the active cursor position. */

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== 'BOLO_INSERT_TEXT') return;
  const text = (msg.text || '').trim();
  if (!text) {
    sendResponse({ ok: false, reason: 'empty' });
    return;
  }

  const el = document.activeElement;
  if (!el) {
    sendResponse({ ok: false, reason: 'no_focus' });
    return;
  }

  // Standard input / textarea
  if (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /text|search|email|url|tel/i.test(el.type || 'text'))) {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const before = el.value.slice(0, start);
    const after = el.value.slice(end);
    const spacer = before && !/\s$/.test(before) ? ' ' : '';
    el.value = before + spacer + text + after;
    const pos = start + spacer.length + text.length;
    el.selectionStart = el.selectionEnd = pos;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    sendResponse({ ok: true });
    return;
  }

  // ContentEditable (Gmail, Notion, Slack, WhatsApp Web, etc.)
  if (el.isContentEditable) {
    const inserted = document.execCommand('insertText', false, text);
    if (!inserted) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        range.collapse(false);
      }
    }
    sendResponse({ ok: true });
    return;
  }

  sendResponse({ ok: false, reason: 'unsupported_target' });
});
