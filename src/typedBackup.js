// src/typedBackup.js
// A safety net under every form: what you type in any text box is copied to
// this Mac (localStorage) as you type, so a form closed without saving, a
// crash or a quit never loses it. Backups → "Recently typed" copies it back.
// Passwords and login fields are never kept.

const KEY = 'jc_typed';
const MAX = 80;           // entries kept
const SAME_MS = 15 * 60e3; // typing in the same box within 15 min updates one entry
const SKIP = /password|passcode|\bpin\b|secret|api key|token|login|card number|cvv/i;

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
let entries = load();
let timer = null;
const write = () => { clearTimeout(timer); timer = null; try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch { /* full: keep in memory */ } };

const text = el => (el?.innerText || el?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
function labelOf(el) {
  const wrap = el.closest('label');
  const wrapText = wrap ? Array.from(wrap.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').trim().replace(/\s+/g, ' ') : '';
  const own = el.getAttribute('aria-label') || wrapText ||
    (el.parentElement && text(el.parentElement.querySelector(':scope > label'))) || el.placeholder || el.name || 'Text';
  const where = text(el.closest('.modal, .inv-editor, .pl-panel')?.querySelector('.modal-head, .pl-panel-head, h2, h3')) ||
    text(document.querySelector('.section h1, .section h2, .page-title')) || '';
  return [where, own.slice(0, 60)].filter(Boolean).join(' · ');
}
const kept = el => {
  if (!el || el.closest('[data-no-keep]')) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el.type || 'text').toLowerCase();
  return ['text', 'email', 'url', 'tel'].includes(type);
};

function onInput(e) {
  const el = e.target;
  if (!kept(el)) return;
  const value = el.value || '';
  const label = labelOf(el);
  if (SKIP.test(label) || SKIP.test(el.placeholder || '') || SKIP.test(el.name || '') || el.autocomplete === 'current-password') return;
  if (value.trim().length < 3) return;
  const now = Date.now();
  if (!el.__keepId || now - (el.__keepAt || 0) > SAME_MS) el.__keepId = `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  el.__keepAt = now;
  const entry = { id: el.__keepId, label, text: value.slice(0, 20000), at: now };
  entries = [entry, ...entries.filter(x => x.id !== entry.id)].slice(0, MAX);
  if (!timer) timer = setTimeout(write, 400);
}

let started = false;
export function startTypedBackup() {
  if (started || typeof document === 'undefined') return;
  started = true;
  document.addEventListener('input', onInput, true);
  window.addEventListener('beforeunload', write);
  window.addEventListener('pagehide', write);
}
export const typedEntries = () => { if (timer) write(); return (entries = load()); };
export const clearTyped = id => { entries = id ? entries.filter(x => x.id !== id) : []; write(); };
