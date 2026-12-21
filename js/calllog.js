// Temporary diagnostic: a record of every YouTube request this device makes, with its unit cost.
// Stored only in this browser's localStorage. Nothing is sent anywhere. Remove once the cause is found.
const KEY = 'subdeck:calllog';
const MAX = 500;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
let entries = load();

export function logCall(method, path, params, units, status) {
  const k = params.playlistId ? 'pl:' + params.playlistId.slice(-6)
    : params.id ? 'ids:' + params.id.split(',').length
    : '';
  entries.push({ t: new Date().toISOString().slice(0, 19).replace('T', ' '), m: method, p: path, k, u: units, s: status, page: !!params.pageToken });
  if (entries.length > MAX) entries = entries.slice(-MAX);
  try { localStorage.setItem(KEY, JSON.stringify(entries)); } catch { /* storage full: log lasts this visit */ }
}

export function callLogText() {
  const total = entries.reduce((n, e) => n + e.u, 0);
  const byPath = {};
  for (const e of entries) byPath[e.m + ' ' + e.p] = (byPath[e.m + ' ' + e.p] || 0) + e.u;
  const lines = [
    `Calls logged: ${entries.length}. Units: ${total}.`,
    '',
    'Units by call type:',
    ...Object.entries(byPath).sort((a, b) => b[1] - a[1]).map(([k, u]) => `  ${u}  ${k}`),
    '',
    'Each call (time, method, path, target, units, HTTP status, is a page 2+ request):',
    ...entries.map(e => `${e.t}  ${e.m}  ${e.p}  ${e.k}  ${e.u}  ${e.s}${e.page ? '  page' : ''}`),
  ];
  return lines.join('\n');
}

export function showCallLog() {
  const old = document.getElementById('calllog-panel');
  if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'calllog-panel';
  box.style.cssText = 'position:fixed;inset:0;z-index:10000;background:#fff;color:#000;overflow:auto;padding:12px;font:12px monospace;white-space:pre-wrap';
  const close = document.createElement('button');
  close.textContent = 'Close';
  close.style.cssText = 'font:14px sans-serif;padding:8px;margin-right:8px';
  close.onclick = () => box.remove();
  const copy = document.createElement('button');
  copy.textContent = 'Copy';
  copy.style.cssText = 'font:14px sans-serif;padding:8px';
  const text = callLogText();
  copy.onclick = () => { navigator.clipboard?.writeText(text).then(() => copy.textContent = 'Copied', () => copy.textContent = 'Copy failed'); };
  const pre = document.createElement('div');
  pre.textContent = text;
  box.append(close, copy, pre);
  document.body.append(box);
}

// Temporary: a button that opens the log. Rebuilt whenever the app redraws the whole page.
export function callLogButton() {
  const b = document.createElement('button');
  b.textContent = 'Call log';
  b.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:9999;font:12px sans-serif;padding:6px 8px;opacity:.85';
  b.onclick = showCallLog;
  return b;
}
