import { ICONS, UI, DEFAULT_CATS, suggest, lengthBand, fmtDuration, fmtAge } from './data.js';
import { api as realApi, AuthError, restoreSession, signIn, signOut, isSignedIn } from './api.js';
import { demoApi } from './demo.js';
import * as sync from './sync.js';

const CONFIG = window.SUBDECK_CONFIG || {};
const DEMO = new URLSearchParams(location.search).has('demo');
const api = DEMO ? demoApi() : realApi;
const KEY = DEMO ? 'subdeck:demo:' : 'subdeck:';
const DAY = 86400000;
const WINDOW_DAYS = 90; // "last 3 months"
const PAGE = 60;

// ---------- stored state ----------
function load(k, fallback) {
  if (DEMO) return fallback; // the demo always starts fresh
  try { return JSON.parse(localStorage.getItem(KEY + k)) || fallback; } catch { return fallback; }
}
function store(k, v) {
  if (DEMO) return;
  try { localStorage.setItem(KEY + k, JSON.stringify(v)); }
  catch { toast('This browser is out of storage space. Older videos will be reloaded next time.'); }
}

// Synced to YouTube: categories and which channels are in them.
const prefs = load('prefs', { cats: DEFAULT_CATS.map(c => ({ ...c })), assign: {}, updated: 0 });
// This device only: cached channels and videos, loading progress, settings.
const local = load('local', {
  me: null, subs: [], channels: {}, videos: {}, shorts: {}, progress: {}, win: {},
  subsAt: 0, refreshedAt: 0, sortShown: false, lastPlaylists: [],
});

let saveTimer;
function saveLocal() { clearTimeout(saveTimer); saveTimer = setTimeout(() => store('local', local), 400); }
function savePrefs() { store('prefs', prefs); }

// ---------- in-memory UI state ----------
const ui = {
  view: 'all', ty: 'all', len: 'any', limit: PAGE,
  selected: new Set(), playlists: [], dataPlaylists: [], plSel: new Set(local.lastPlaylists || []),
  plCache: new Map(), busy: null, saving: false, syncState: '', banner: null,
  navOpen: false, saveOpen: false, newPl: false,
};

// ---------- tiny DOM helpers ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (['checked', 'value', 'disabled', 'selected', 'open'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const SVG = 'http://www.w3.org/2000/svg';
function icon(name, size = 18, cls = '') {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'ic ' + cls);
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', ICONS[name] || UI[name] || UI.all);
  s.append(p);
  return s;
}
const $ = sel => document.querySelector(sel);
function swap(sel, node) { const old = $(sel); if (old) old.replaceWith(node); }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 5200);
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- derived data ----------
const catById = id => prefs.cats.find(c => c.id === id);
const subs = () => local.subs.filter(id => local.channels[id]);
const catsOf = ch => (prefs.assign[ch] || []).filter(catById);
const unsorted = () => subs().filter(id => !catsOf(id).length);

function channelsIn(view) {
  if (view === 'all') return subs();
  if (view === 'unsorted') return unsorted();
  return subs().filter(id => catsOf(id).includes(view));
}
function sinceFor(view) {
  return local.win[view] || new Date(Date.now() - WINDOW_DAYS * DAY).toISOString();
}
function typeOf(v) { return local.shorts[v.id] ? 'short' : v.live ? 'live' : 'video'; }

function visibleVideos() {
  const chans = new Set(channelsIn(ui.view));
  const since = sinceFor(ui.view);
  return Object.values(local.videos)
    .filter(v => chans.has(v.ch) && v.pub >= since)
    .filter(v => ui.ty === 'all' || typeOf(v) === ui.ty)
    .filter(v => ui.len === 'any' || lengthBand(v.dur) === ui.len)
    .sort((a, b) => b.pub.localeCompare(a.pub));
}

function viewInfo(view = ui.view) {
  if (view === 'all') return { name: 'All videos', icon: 'all' };
  if (view === 'unsorted') return { name: 'Unsorted channels', icon: 'inbox' };
  const c = catById(view);
  return c ? { name: c.name, icon: c.icon } : { name: 'All videos', icon: 'all' };
}

// ---------- loading from YouTube ----------
function isFatal(e) { return e instanceof AuthError || e.reason === 'quotaExceeded' || e.reason === 'dailyLimitExceeded'; }

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const it = items[i++];
      try { await fn(it); } catch (e) { if (isFatal(e)) throw e; console.warn(e); }
    }
  }));
}

// Pages back through one playlist (newest first) until it reaches `since`.
async function pageBack(pid, P, k, since, onItem) {
  if (P[k + 'Done'] || (P[k + 'Old'] && P[k + 'Old'] <= since)) return;
  for (;;) {
    const pg = await api.playlistPage(pid, P[k + 'Next'] || undefined);
    for (const it of pg.items) {
      onItem(it.id);
      if (!P[k + 'Old'] || it.pub < P[k + 'Old']) P[k + 'Old'] = it.pub;
      if (!P[k + 'New'] || it.pub > P[k + 'New']) P[k + 'New'] = it.pub;
    }
    P[k + 'Next'] = pg.next;
    if (!pg.next) { P[k + 'Done'] = true; break; }
    if (P[k + 'Old'] && P[k + 'Old'] <= since) break;
  }
}

// Picks up uploads newer than the newest one already seen.
async function pageNew(pid, P, k, onItem) {
  if (!P[k + 'New']) return;
  let token, newest = P[k + 'New'];
  for (let n = 0; n < 4; n++) {
    const pg = await api.playlistPage(pid, token);
    const fresh = pg.items.filter(it => it.pub > P[k + 'New']);
    for (const it of fresh) { onItem(it.id); if (it.pub > newest) newest = it.pub; }
    if (fresh.length < pg.items.length || !pg.next) break;
    token = pg.next;
  }
  P[k + 'New'] = newest;
}

async function fetchDetails(ids) {
  const list = [...ids].filter(id => !local.videos[id]);
  for (let i = 0; i < list.length; i += 50) {
    const vids = await api.videos(list.slice(i, i + 50));
    for (const v of vids) local.videos[v.id] = v;
    renderMain();
  }
}

let loadChain = Promise.resolve();
function queue(fn) { loadChain = loadChain.then(fn, fn); return loadChain; }

function ensureLoaded(chIds, since, label = 'Loading videos') {
  return queue(async () => {
    const todo = chIds.filter(id => {
      const P = local.progress[id];
      return !P || !((P.uDone || (P.uOld && P.uOld <= since)) && (P.sDone || (P.sOld && P.sOld <= since)));
    });
    if (!todo.length) return;
    const fresh = new Set();
    let done = 0;
    setBusy(label, 0, todo.length);
    await pool(todo, 6, async id => {
      const ch = local.channels[id];
      const P = local.progress[id] ||= { ch: id };
      await pageBack(ch.uploads, P, 'u', since, vid => fresh.add(vid));
      await pageBack('UUSH' + id.slice(2), P, 's', since, vid => { local.shorts[vid] = 1; });
      setBusy(label, ++done, todo.length);
      if (fresh.size >= 50) { const batch = new Set(fresh); fresh.clear(); await fetchDetails(batch); }
    });
    await fetchDetails(fresh);
    saveLocal();
  }).catch(handleError).finally(() => setBusy(null));
}

function refreshNew(chIds) {
  return queue(async () => {
    const fresh = new Set();
    let done = 0;
    setBusy('Checking for new videos', 0, chIds.length);
    await pool(chIds, 6, async id => {
      const ch = local.channels[id];
      const P = local.progress[id];
      if (!P) return;
      await pageNew(ch.uploads, P, 'u', vid => { if (!local.videos[vid]) fresh.add(vid); });
      await pageNew('UUSH' + id.slice(2), P, 's', vid => { local.shorts[vid] = 1; });
      setBusy('Checking for new videos', ++done, chIds.length);
    });
    await fetchDetails(fresh);
    local.refreshedAt = Date.now();
    saveLocal();
  }).catch(handleError).finally(() => setBusy(null));
}

async function refreshSubscriptions() {
  setBusy('Reading your subscriptions');
  const list = await api.subscriptions();
  local.subs = list.map(s => s.id);
  const missing = local.subs.filter(id => !local.channels[id]);
  if (missing.length) {
    setBusy('Reading channel details');
    for (const c of await api.channels(missing)) local.channels[c.id] = c;
  }
  local.subsAt = Date.now();
  saveLocal();
  setBusy(null);
}

function setBusy(label, done, total) {
  ui.busy = label ? { label, done, total } : null;
  renderStatus();
}

function handleError(e) {
  console.error(e);
  if (e instanceof AuthError) {
    ui.banner = { text: e.message, action: 'Sign in again', fn: () => signIn(CONFIG.clientId) };
  } else {
    ui.banner = { text: e.message || 'Something went wrong talking to YouTube.' };
  }
  renderBanner();
}

// ---------- category sync ----------
let pushTimer;
function touchPrefs() {
  prefs.updated = Date.now();
  savePrefs();
  clearTimeout(pushTimer);
  ui.syncState = 'Saving categories…';
  renderSyncState();
  pushTimer = setTimeout(async () => {
    try {
      ui.dataPlaylists = await sync.push(api, ui.dataPlaylists, prefs);
      ui.syncState = 'Categories synced';
    } catch (e) {
      ui.syncState = 'Categories not synced yet';
      if (isFatal(e)) handleError(e); else toast('Could not sync categories: ' + e.message);
    }
    renderSyncState();
  }, 3000);
}

function setPlaylists(all) {
  ui.dataPlaylists = all.filter(sync.isDataPlaylist);
  ui.playlists = all.filter(p => !sync.isDataPlaylist(p)).sort((a, b) => a.title.localeCompare(b.title));
  const ids = new Set(ui.playlists.map(p => p.id));
  ui.plSel = new Set([...ui.plSel].filter(id => ids.has(id)));
}

// ---------- actions ----------
function setView(view) {
  ui.view = view; ui.limit = PAGE; ui.navOpen = false;
  render();
  window.scrollTo(0, 0);
  ensureLoaded(channelsIn(view), sinceFor(view));
}

function loadOlder() {
  const since = new Date(new Date(sinceFor(ui.view)).getTime() - WINDOW_DAYS * DAY).toISOString();
  local.win[ui.view] = since;
  saveLocal();
  renderMain();
  ensureLoaded(channelsIn(ui.view), since, 'Loading the previous 3 months');
}

function toggleSelect(id, on) {
  if (on) ui.selected.add(id); else ui.selected.delete(id);
  document.querySelector(`[data-vid="${id}"]`)?.classList.toggle('sel', on);
  renderAside(); renderMbar();
}

function setAssign(ch, cats) {
  prefs.assign[ch] = cats;
  touchPrefs();
}

async function syncNow() {
  try {
    await refreshSubscriptions();
    render();
    await refreshNew(subs().filter(id => local.progress[id]));
    await ensureLoaded(channelsIn(ui.view), sinceFor(ui.view));
    const all = await api.myPlaylists();
    setPlaylists(all);
    ui.plCache.clear();
    render();
    toast('Up to date');
  } catch (e) { handleError(e); }
}

async function saveSelected() {
  const vids = [...ui.selected];
  const targets = ui.playlists.filter(p => ui.plSel.has(p.id));
  if (!vids.length || !targets.length || ui.saving) return;
  ui.saving = true; renderAside(); renderMbar();
  let added = 0, skipped = 0, failed = 0;
  try {
    for (const pl of targets) {
      let have = ui.plCache.get(pl.id);
      if (!have) { have = await api.playlistVideoIds(pl.id); ui.plCache.set(pl.id, have); }
      for (const vid of vids) {
        if (have.has(vid)) { skipped++; continue; }
        try { await api.addToPlaylist(pl.id, vid); have.add(vid); added++; pl.count++; }
        catch (e) { if (isFatal(e)) throw e; failed++; }
      }
    }
    ui.selected.clear();
    ui.saveOpen = false;
    const where = targets.length === 1 ? `“${targets[0].title}”` : `${targets.length} playlists`;
    const parts = [`Saved ${added} to ${where}.`];
    if (skipped) parts.push(`${skipped} already there, skipped.`);
    if (failed) parts.push(`${failed} could not be added.`);
    toast(parts.join(' '));
  } catch (e) { handleError(e); }
  ui.saving = false;
  local.lastPlaylists = [...ui.plSel]; saveLocal();
  render();
}

async function createPlaylist(name) {
  name = name.trim();
  if (!name) return;
  try {
    const p = await api.createPlaylist(name, '', 'private');
    ui.playlists.push(p);
    ui.playlists.sort((a, b) => a.title.localeCompare(b.title));
    ui.plSel.add(p.id);
    ui.plCache.set(p.id, new Set());
    ui.newPl = false;
    renderAside();
    toast(`Created private playlist “${p.title}”`);
  } catch (e) { handleError(e); }
}

// ---------- rendering ----------
function render() {
  renderNav(); renderMain(); renderAside(); renderMbar(); renderBanner();
  document.body.classList.toggle('nav-open', ui.navOpen);
  document.body.classList.toggle('save-open', ui.saveOpen);
}

function renderNav() {
  const counts = id => channelsIn(id).length;
  const navBtn = (view, name, ic, count, extra) => h('div', { class: 'nav-item' + (ui.view === view ? ' on' : '') },
    h('button', { class: 'nav-btn', 'aria-current': ui.view === view ? 'page' : null, onclick: () => setView(view) },
      icon(ic), h('span', { class: 'nav-name' }, name), h('span', { class: 'count' }, count)),
    extra);
  const un = unsorted().length;
  swap('#nav', h('nav', { id: 'nav', class: 'nav', 'aria-label': 'Categories' },
    h('div', { class: 'brand' }, h('span', { class: 'logo' }, icon('logo', 18)), 'Subdeck',
      h('button', { class: 'icon-btn only-mobile', 'aria-label': 'Close menu', onclick: () => { ui.navOpen = false; render(); } }, icon('close'))),
    navBtn('all', 'All videos', 'all', subs().length),
    un ? navBtn('unsorted', 'Unsorted', 'inbox', un) : null,
    h('div', { class: 'nav-label' }, 'Categories'),
    prefs.cats.map(c => navBtn(c.id, c.name, c.icon, counts(c.id),
      h('button', { class: 'edit-btn', 'aria-label': `Edit ${c.name}`, onclick: () => openCatDialog(c) }, icon('edit', 15)))),
    h('button', { class: 'add-btn', onclick: () => openCatDialog(null) }, icon('plus'), 'Add category'),
    h('button', { class: 'ghost-btn', onclick: () => openChannels(un ? 'unsorted' : 'all') }, icon('users'), 'Sort channels'),
    h('div', { class: 'nav-foot' },
      h('div', { class: 'acct' },
        local.me?.thumb ? h('img', { src: local.me.thumb, alt: '', class: 'avatar' }) : h('span', { class: 'avatar' }, (local.me?.title || '?')[0]),
        h('div', null, h('div', { class: 'acct-name' }, local.me?.title || ''), h('div', { id: 'syncstate', class: 'muted small' }, ui.syncState || (DEMO ? 'Demo mode' : '')))),
      h('div', { class: 'foot-btns' },
        h('button', { class: 'ghost-btn', onclick: syncNow }, icon('sync'), 'Sync now'),
        h('button', { class: 'ghost-btn', onclick: doSignOut }, icon('logout'), DEMO ? 'Leave demo' : 'Sign out'))),
  ));
}

function renderSyncState() {
  const el = $('#syncstate');
  if (el) el.textContent = ui.syncState;
}

function seg(label, key, opts) {
  return h('div', { class: 'seg-wrap' }, h('span', { class: 'seg-label' }, label),
    h('div', { class: 'seg', role: 'group', 'aria-label': label },
      opts.map(([val, text, sub]) => h('button', {
        class: ui[key] === val ? 'on' : '', 'aria-pressed': String(ui[key] === val),
        onclick: () => { ui[key] = val; ui.limit = PAGE; renderMain(); },
      }, text, sub ? h('small', null, sub) : null))));
}

function renderMain() {
  const info = viewInfo();
  const chans = channelsIn(ui.view);
  const vids = visibleVideos();
  const since = new Date(sinceFor(ui.view));
  const sinceText = since.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  let body;
  if (!subs().length && !ui.busy) {
    body = h('div', { class: 'empty' }, 'No subscriptions found yet. Press Sync now to read them from YouTube.');
  } else if (!chans.length && ui.view !== 'all') {
    body = h('div', { class: 'empty' },
      ui.view === 'unsorted' ? 'Every channel is in a category.' : 'No channels in this category yet.',
      ui.view !== 'unsorted' ? h('button', { class: 'link-btn', onclick: () => openChannels('all') }, 'Choose channels for it') : null);
  } else if (!vids.length) {
    body = h('div', { class: 'empty' }, ui.busy ? 'Loading videos…' : 'No videos match these filters.');
  } else {
    body = h('div', { class: 'list' }, vids.slice(0, ui.limit).map(videoRow),
      vids.length > ui.limit ? h('button', { class: 'more-btn', onclick: () => { ui.limit += PAGE; renderMain(); } }, `Show more (${vids.length - ui.limit} left)`) : null);
  }

  swap('#main', h('main', { id: 'main', class: 'main' },
    h('div', { class: 'main-head' },
      h('button', { class: 'cat-picker only-mobile', onclick: () => { ui.navOpen = true; render(); } },
        icon(info.icon, 22, 'accent'),
        h('span', null, h('strong', null, info.name), h('small', null, `${plural(chans.length, 'channel')} · ${plural(vids.length, 'video')}`)),
        icon('chevron')),
      h('div', { class: 'title-block only-desktop' },
        h('div', { class: 'title-row' }, icon(info.icon, 28, 'accent'), h('h1', null, info.name)),
        h('p', { class: 'muted' }, `${plural(chans.length, 'channel')} · ${plural(vids.length, 'video')} since ${sinceText}`)),
      h('div', { class: 'head-actions only-desktop' },
        h('button', { class: 'btn', onclick: () => openChannels(ui.view === 'unsorted' ? 'unsorted' : 'all') }, icon('users'), 'Channels'),
        h('button', { class: 'btn', onclick: syncNow }, icon('sync'), 'Sync now'))),
    h('div', { id: 'status' }),
    h('div', { class: 'filters' },
      seg('Type', 'ty', [['all', 'All'], ['video', 'Videos'], ['short', 'Shorts'], ['live', 'Live']]),
      seg('Length', 'len', [['any', 'Any'], ['short', 'Short', '<4m'], ['medium', 'Medium', '4–35m'], ['long', 'Long', '35m+']])),
    body,
    chans.length ? h('div', { class: 'older' },
      h('span', { class: 'muted small' }, `Showing videos since ${sinceText}`),
      h('button', { class: 'btn', onclick: loadOlder, disabled: !!ui.busy }, 'Load previous 3 months')) : null,
  ));
  renderStatus();
}

function videoRow(v) {
  const ch = local.channels[v.ch];
  const type = typeOf(v);
  const band = lengthBand(v.dur);
  const sel = ui.selected.has(v.id);
  const url = type === 'short' ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`;
  const hue = [...v.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  return h('label', { class: 'row' + (sel ? ' sel' : ''), 'data-vid': v.id },
    h('input', { type: 'checkbox', checked: sel, onchange: e => toggleSelect(v.id, e.target.checked) }),
    h('span', { class: 'thumb', style: `--hue:${hue}` },
      v.thumb ? h('img', { src: v.thumb, alt: '', loading: 'lazy' }) : null,
      h('span', { class: 'dur' }, fmtDuration(v.dur))),
    h('span', { class: 'meta' },
      h('a', { class: 'vtitle', href: url, target: '_blank', rel: 'noopener noreferrer', onclick: e => e.stopPropagation() }, v.title),
      h('span', { class: 'sub' }, `${ch?.title || ''} · ${fmtAge(v.pub)}`)),
    h('span', { class: 'tags' },
      h('span', { class: 'tag t-' + type }, type === 'short' ? 'Short' : type === 'live' ? 'Live' : 'Video'),
      h('span', { class: 'len' }, band ? band[0].toUpperCase() + band.slice(1) : 'Live now')));
}

function renderStatus() {
  const el = $('#status');
  if (!el) return;
  el.replaceChildren();
  if (!ui.busy) return;
  const { label, done, total } = ui.busy;
  el.append(h('div', { class: 'status', role: 'status' },
    h('span', { class: 'spinner', 'aria-hidden': 'true' }),
    total ? `${label}… ${done} of ${total} channels` : `${label}…`,
    total ? h('span', { class: 'bar' }, h('span', { style: `width:${Math.round((done / total) * 100)}%` })) : null));
}

function renderAside() {
  const n = ui.selected.size;
  const canSave = n && ui.plSel.size && !ui.saving;
  swap('#aside', h('aside', { id: 'aside', class: 'aside', 'aria-label': 'Save to playlist' },
    h('div', { class: 'aside-head' }, h('h2', null, 'Save to playlist'),
      h('button', { class: 'icon-btn only-mobile', 'aria-label': 'Close', onclick: () => { ui.saveOpen = false; render(); } }, icon('close'))),
    h('p', { class: 'muted small' }, n ? `${n} video${n === 1 ? '' : 's'} selected · ` : 'Tick videos in the list, then choose playlists. ',
      n ? h('button', { class: 'link-btn', onclick: () => { ui.selected.clear(); render(); } }, 'Clear') : null),
    h('div', { class: 'pl-list' },
      ui.playlists.length ? ui.playlists.map(p => h('label', { class: 'pl' },
        h('input', { type: 'checkbox', checked: ui.plSel.has(p.id), onchange: e => { e.target.checked ? ui.plSel.add(p.id) : ui.plSel.delete(p.id); renderAside(); renderMbar(); } }),
        h('span', { class: 'pl-name' }, p.title),
        h('span', { class: 'muted small' }, p.count))) : h('p', { class: 'muted small' }, 'You have no playlists yet.')),
    ui.newPl
      ? h('form', { class: 'new-pl', onsubmit: e => { e.preventDefault(); createPlaylist(e.target.elements.name.value); } },
          h('label', { class: 'sr', for: 'plname' }, 'New playlist name'),
          h('input', { id: 'plname', name: 'name', placeholder: 'Playlist name', maxlength: '150', autocomplete: 'off' }),
          h('div', { class: 'row-btns' },
            h('button', { class: 'btn', type: 'button', onclick: () => { ui.newPl = false; renderAside(); } }, 'Cancel'),
            h('button', { class: 'btn primary', type: 'submit' }, 'Create')))
      : h('button', { class: 'dashed-btn', onclick: () => { ui.newPl = true; renderAside(); $('#plname')?.focus(); } }, icon('plus'), 'New playlist'),
    h('button', { class: 'btn primary big', disabled: !canSave, onclick: saveSelected },
      ui.saving ? 'Saving…' : n ? `Save ${n} to YouTube` : 'Save to YouTube'),
    h('p', { class: 'muted small note' }, 'Videos go into your real YouTube playlists; ones already there are skipped. Nothing plays here. Each save uses 50 of your 10,000 free daily API units (about 190 videos a day).'),
  ));
}

function renderMbar() {
  const n = ui.selected.size;
  swap('#mbar', h('div', { id: 'mbar', class: 'mbar only-mobile' + (n ? ' has' : '') },
    h('span', null, h('strong', null, n ? `${n} selected` : 'Nothing selected'),
      h('small', null, ui.plSel.size ? ui.playlists.filter(p => ui.plSel.has(p.id)).map(p => p.title).join(', ') : n ? 'Choose a playlist next' : 'Tick videos to save them')),
    h('button', { class: 'btn primary', disabled: !n, onclick: () => { ui.saveOpen = true; render(); } }, 'Save to playlist')));
}

function renderBanner() {
  const el = $('#banner');
  if (!el) return;
  el.replaceChildren();
  if (!ui.banner) return;
  el.append(h('div', { class: 'banner', role: 'alert' }, h('span', null, ui.banner.text),
    ui.banner.action ? h('button', { class: 'btn primary', onclick: ui.banner.fn }, ui.banner.action) : null,
    h('button', { class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => { ui.banner = null; renderBanner(); } }, icon('close'))));
}

// ---------- dialogs ----------
function openDialog(content) {
  const d = h('dialog', { class: 'dialog' }, content);
  d.addEventListener('close', () => { d.remove(); render(); });
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}

function openCatDialog(cat) {
  let chosen = cat?.icon || 'kids';
  const grid = h('div', { class: 'icon-grid', role: 'radiogroup', 'aria-label': 'Symbol' });
  const drawGrid = () => grid.replaceChildren(...Object.keys(ICONS).map(k => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(k === chosen), 'aria-label': k, class: k === chosen ? 'on' : '',
    onclick: () => { chosen = k; drawGrid(); },
  }, icon(k, 22))));
  drawGrid();
  const d = openDialog(h('form', { method: 'dialog', class: 'dlg-body', onsubmit: e => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (!name) return;
    if (cat) { cat.name = name; cat.icon = chosen; }
    else { const c = { id: 'c' + Date.now().toString(36), name, icon: chosen }; prefs.cats.push(c); }
    touchPrefs();
    d.close();
  } },
    h('h2', null, cat ? 'Edit category' : 'Add category'),
    h('label', { class: 'field' }, h('span', null, 'Name'), h('input', { name: 'name', value: cat?.name || '', maxlength: '40', required: true, autocomplete: 'off' })),
    h('div', { class: 'field' }, h('span', null, 'Symbol'), grid),
    h('div', { class: 'row-btns' },
      cat ? h('button', { type: 'button', class: 'btn danger', onclick: () => {
        if (!confirm(`Delete “${cat.name}”? Its channels stay subscribed and move to Unsorted if they have no other category.`)) return;
        prefs.cats = prefs.cats.filter(c => c !== cat);
        for (const k of Object.keys(prefs.assign)) prefs.assign[k] = prefs.assign[k].filter(id => id !== cat.id);
        if (ui.view === cat.id) ui.view = 'all';
        touchPrefs(); d.close();
      } }, 'Delete') : null,
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary' }, cat ? 'Save' : 'Add'))));
}

function openChannels(tab) {
  local.sortShown = true; saveLocal();
  let mode = tab, q = '';
  let snapshot = unsorted();
  const listEl = h('div', { class: 'ch-list' });
  const head = h('div');
  const ids = () => (mode === 'unsorted' ? snapshot : subs())
    .filter(id => !q || local.channels[id].title.toLowerCase().includes(q))
    .sort((a, b) => local.channels[a].title.localeCompare(local.channels[b].title));
  const allCatIds = () => prefs.cats.map(c => c.id);

  const row = id => {
    const ch = local.channels[id];
    const mine = catsOf(id);
    const sug = mine.length ? [] : suggest(ch, allCatIds());
    const el = h('div', { class: 'ch-row' },
      h('div', { class: 'ch-top' },
        ch.thumb ? h('img', { src: ch.thumb, alt: '', class: 'avatar' }) : h('span', { class: 'avatar' }, ch.title[0]),
        h('span', { class: 'ch-name' }, ch.title),
        sug.length ? h('button', { class: 'btn small primary', onclick: () => { setAssign(id, sug); el.replaceWith(row(id)); drawHead(); } }, 'Accept') : null),
      h('div', { class: 'chips' }, prefs.cats.map(c => {
        const on = mine.includes(c.id), s = sug.includes(c.id);
        return h('button', {
          class: 'chip' + (on ? ' on' : '') + (s ? ' sug' : ''), 'aria-pressed': String(on),
          title: s ? 'Suggested' : null,
          onclick: () => { setAssign(id, on ? mine.filter(x => x !== c.id) : [...mine, c.id]); el.replaceWith(row(id)); drawHead(); },
        }, icon(c.icon, 14), c.name, s ? h('small', null, 'suggested') : null);
      })));
    return el;
  };
  const drawList = () => { const list = ids(); listEl.replaceChildren(...(list.length ? list.map(row) : [h('p', { class: 'empty' }, mode === 'unsorted' ? 'Every channel is in a category.' : 'No channels match.')])); };
  const drawHead = () => {
    const pending = snapshot.filter(id => !catsOf(id).length);
    const withSug = pending.filter(id => suggest(local.channels[id], allCatIds()).length);
    head.replaceChildren(
      h('div', { class: 'tabs', role: 'tablist' },
        h('button', { role: 'tab', 'aria-selected': String(mode === 'unsorted'), class: mode === 'unsorted' ? 'on' : '', onclick: () => { mode = 'unsorted'; snapshot = unsorted(); drawHead(); drawList(); } }, `Unsorted (${unsorted().length})`),
        h('button', { role: 'tab', 'aria-selected': String(mode === 'all'), class: mode === 'all' ? 'on' : '', onclick: () => { mode = 'all'; drawHead(); drawList(); } }, `All channels (${subs().length})`)),
      mode === 'unsorted' && withSug.length ? h('div', { class: 'accept-all' },
        h('span', { class: 'muted small' }, `Suggestions come from YouTube's topic tags and the channel's description.`),
        h('button', { class: 'btn primary', onclick: () => { withSug.forEach(id => { prefs.assign[id] = suggest(local.channels[id], allCatIds()); }); touchPrefs(); drawHead(); drawList(); } }, `Accept all ${withSug.length} suggestions`)) : null);
  };
  drawHead(); drawList();
  const d = openDialog(h('div', { class: 'dlg-body wide' },
    h('div', { class: 'dlg-title' }, h('h2', null, 'Sort channels into categories'),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => d.close() }, icon('close'))),
    h('p', { class: 'muted small' }, 'Tap a category to add or remove a channel. A channel can be in several categories.'),
    head,
    h('label', { class: 'search' }, h('span', { class: 'sr' }, 'Search channels'),
      h('input', { type: 'search', placeholder: 'Search channels', oninput: e => { q = e.target.value.toLowerCase(); drawList(); } })),
    listEl,
    h('div', { class: 'row-btns' }, h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => d.close() }, 'Done'))));
}

// ---------- screens ----------
function shell() {
  document.body.replaceChildren(
    h('div', { id: 'banner' }),
    h('div', { class: 'app' }, h('nav', { id: 'nav' }), h('main', { id: 'main' }), h('aside', { id: 'aside' })),
    h('div', { id: 'scrim', class: 'scrim', onclick: () => { ui.navOpen = false; ui.saveOpen = false; render(); } }),
    h('div', { id: 'mbar' }),
    h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (ui.navOpen || ui.saveOpen)) { ui.navOpen = false; ui.saveOpen = false; render(); }
  });
  render();
}

function welcome(error) {
  const ready = !!CONFIG.clientId;
  document.body.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'card' },
    h('div', { class: 'brand big' }, h('span', { class: 'logo' }, icon('logo', 20)), 'Subdeck'),
    h('h1', null, 'Your subscriptions, sorted.'),
    h('p', { class: 'muted' }, 'Group the channels you follow into categories, filter what they publish by type and length, and save the good ones to your YouTube playlists.'),
    error ? h('p', { class: 'error', role: 'alert' }, error) : null,
    ready
      ? h('button', { class: 'btn primary big', onclick: () => signIn(CONFIG.clientId) }, 'Sign in with Google')
      : h('div', { class: 'setup' }, h('strong', null, 'One setup step left'),
          h('p', { class: 'small' }, 'Add your Google OAuth Client ID to config.js. The README has the step-by-step guide.')),
    h('a', { class: 'link-btn', href: '?demo' }, 'Try the demo with sample channels'),
    h('p', { class: 'muted small' }, 'Only accounts you add as test users in Google Cloud can sign in. Your categories are kept in a private playlist on your own YouTube account.'))));
}

async function doSignOut() {
  if (DEMO) { location.href = location.pathname; return; }
  await signOut();
  welcome();
}

async function start() {
  shell();
  try {
    setBusy('Connecting to YouTube');
    const [me, all] = await Promise.all([api.me(), api.myPlaylists()]);
    local.me = me;
    setPlaylists(all);
    const remote = sync.pull(all);
    if (remote && remote.updated >= (prefs.updated || 0)) {
      prefs.cats = remote.cats; prefs.assign = remote.assign; prefs.updated = remote.updated;
      savePrefs();
      ui.syncState = 'Categories synced';
    } else if (prefs.updated) {
      touchPrefs(); // this device has newer changes
    }
    if (!local.subs.length || Date.now() - local.subsAt > 6 * 3600000) await refreshSubscriptions();
    setBusy(null);
    render();
    if (unsorted().length && !local.sortShown) openChannels('unsorted');
    await ensureLoaded(subs(), sinceFor('all'));
    if (Date.now() - local.refreshedAt > 15 * 60000) await refreshNew(subs().filter(id => local.progress[id]));
    else if (!local.refreshedAt) local.refreshedAt = Date.now();
  } catch (e) { setBusy(null); handleError(e); }
}

// ---------- boot ----------
if ('serviceWorker' in navigator && !DEMO && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (DEMO) {
  start();
} else {
  let err = null, ok = false;
  try { ok = restoreSession(); } catch (e) { err = e.message; }
  if (ok && isSignedIn()) start(); else welcome(err);
}
