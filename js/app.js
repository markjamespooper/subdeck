import { ICONS, UI, DEFAULT_CATS, suggest, lengthBand, fmtDuration, fmtAge } from './data.js';
import { api as realApi, AuthError, restoreSession, signIn, signOut, isSignedIn, units, DAILY_UNITS } from './api.js';
import { demoApi } from './demo.js';
import * as sync from './sync.js';
import { callLogButton, nameList } from './calllog.js';

const CONFIG = window.SUBDECK_CONFIG || {};
const DEMO = new URLSearchParams(location.search).has('demo');
const api = DEMO ? demoApi() : realApi;
const KEY = DEMO ? 'subdeck:demo:' : 'subdeck:';
const DAY = 86400000;
const WINDOW_DAYS = 90; // "last 3 months": how far "Load previous" steps back
const DEFAULT_DAYS = 7; // what each view and channel shows unless a period is chosen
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
const prefs = load('prefs', { cats: DEFAULT_CATS.map(c => ({ ...c })), groups: [], assign: {}, updated: 0 });
// Group headings: each category may name one group; ungrouped categories come first in the sidebar.
function tidyGroups() {
  if (!Array.isArray(prefs.groups)) prefs.groups = [];
  const ids = new Set(prefs.groups.map(g => g.id));
  for (const c of prefs.cats) if (!ids.has(c.group)) c.group = null;
  prefs.cats = [...prefs.cats.filter(c => !c.group), ...prefs.groups.flatMap(g => prefs.cats.filter(c => c.group === g.id))];
}
tidyGroups();
// This device only: cached channels and videos, loading progress, settings.
const LOCAL_V = 2; // 2: Shorts left out; videos are read from each channel's video and live lists
const local = load('local', {});
if (local.v !== LOCAL_V) {
  // Earlier versions cached Shorts: start the video cache afresh, keep everything else.
  Object.assign(local, { v: LOCAL_V, videos: {}, progress: {}, win: {} });
  delete local.shorts; delete local.refreshedAt;
}
for (const [k, v] of Object.entries({ me: null, subs: [], channels: {}, subsAt: 0, sortShown: false, lastPlaylists: [], lastView: 'all', collapsed: {} })) {
  if (!(k in local)) local[k] = v;
}

let saveTimer = null;
function flushLocal() { clearTimeout(saveTimer); saveTimer = null; store('local', local); }
// Saves shortly after changes (never later than a second), and at once when the app is closed or hidden.
function saveLocal() { if (!saveTimer) saveTimer = setTimeout(flushLocal, 1000); }
addEventListener('pagehide', () => { if (saveTimer) flushLocal(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) flushLocal(); });
function savePrefs() { store('prefs', prefs); }

// ---------- in-memory UI state ----------
const ui = {
  view: 'all', ty: 'all', len: 'any', channel: '', limit: PAGE,
  selected: new Set(), playlists: [], dataPlaylists: [], plSel: new Set(local.lastPlaylists || []),
  plCache: new Map(), busy: null, saving: false, syncState: '', banner: null,
  navOpen: false, saveOpen: false, newPl: false, reorder: false,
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
function toast(msg, ms = 5200) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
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
  return local.win[view] || new Date(Date.now() - DEFAULT_DAYS * DAY).toISOString();
}
// Each channel can have its own period (1 week, 1 month). Without one, the view's start date applies (3 months by default).
local.period ||= {};
const PERIODS = [[DEFAULT_DAYS, '1 week'], [30, '1 month'], [90, '3 months']];
function chSince(ch, view) {
  const days = local.period[ch];
  return days ? new Date(Date.now() - days * DAY).toISOString() : sinceFor(view);
}
function typeOf(v) { return v.live ? 'live' : 'video'; }

// The channel picked in the Channel drop-down, if it is still in this view.
function pickedChannel() {
  return ui.channel && channelsIn(ui.view).includes(ui.channel) ? ui.channel : '';
}

function visibleVideos() {
  const one = pickedChannel();
  const chans = new Set(one ? [one] : channelsIn(ui.view));
  return Object.values(local.videos)
    .filter(v => chans.has(v.ch) && v.pub >= chSince(v.ch, ui.view))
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
// Each channel has hidden YouTube lists: UULF (videos, no Shorts or live) and UULV (live streams).
// Reading those two instead of all uploads leaves Shorts out entirely.
const CONCURRENCY = matchMedia('(max-width: 900px)').matches ? 12 : 20;
const RECHECK_MS = 15 * 60000;
const SHORTS_MAX = 180; // used only when a channel's hidden lists can't be read
const lists = id => ({ f: 'UULF' + id.slice(2), l: 'UULV' + id.slice(2), u: 'UU' + id.slice(2) });
const kindsOf = P => (P.fb ? ['u'] : ['f', 'l']);
// Temporary: names each channel's lists in the call log.
const tagChannel = id => { const L = lists(id), t = local.channels[id]?.title || id; for (const k of ['f', 'l', 'u']) nameList(L[k], t); };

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

const reached = (P, k, since) => P[k + 'Done'] || (P[k + 'Old'] && P[k + 'Old'] <= since);

// Pages back through one list (newest first) until it reaches `since`.
async function pageBack(pid, P, k, since, onItem) {
  if (reached(P, k, since)) return;
  for (;;) {
    const pg = await api.playlistPage(pid, P[k + 'Next'] || undefined);
    for (const it of pg.items) {
      onItem(it.id);
      if (!P[k + 'Old'] || it.pub < P[k + 'Old']) P[k + 'Old'] = it.pub;
      if (!P[k + 'New'] || it.pub > P[k + 'New']) P[k + 'New'] = it.pub;
    }
    P[k + 'Next'] = pg.next;
    if (!pg.next) { P[k + 'Done'] = true; break; }
    if (P[k + 'Old'] <= since) break;
  }
}

// Picks up items newer than the newest one already seen (or than the first load, for an empty list).
async function pageNew(pid, P, k, onItem) {
  const after = P[k + 'New'] || P.firstAt;
  if (!after) return;
  let token, newest = P[k + 'New'] || '';
  for (let n = 0; n < 4; n++) {
    const pg = await api.playlistPage(pid, token);
    const fresh = pg.items.filter(it => it.pub > after);
    for (const it of fresh) { onItem(it.id); if (it.pub > newest) newest = it.pub; }
    if (fresh.length < pg.items.length || !pg.next) break;
    token = pg.next;
  }
  if (newest) P[k + 'New'] = newest;
}

// Ids already checked: saved videos, plus Shorts that were left out (remembered so they aren't asked for again).
local.skipped ||= {};
const known = id => !!(local.videos[id] || local.skipped[id]);

async function fetchDetails(ids) {
  const list = [...ids].filter(id => !known(id));
  for (let i = 0; i < list.length; i += 50) {
    const vids = await api.videos(list.slice(i, i + 50));
    for (const v of vids) {
      if (local.progress[v.ch]?.fb && !v.live && v.dur <= SHORTS_MAX) { local.skipped[v.id] = 1; continue; } // probably a Short
      local.videos[v.id] = v;
    }
    renderMain();
  }
}

let loadChain = Promise.resolve();
function queue(fn) { loadChain = loadChain.then(fn, fn); return loadChain; }

// Loads videos back to `since` for channels that don't have them yet.
function ensureLoaded(chIds, sinceOf, label = 'Loading videos') {
  return queue(async () => {
    const todo = chIds.filter(id => { const P = local.progress[id]; return !P || !kindsOf(P).every(k => reached(P, k, sinceOf(id))); });
    if (!todo.length) return;
    const fresh = new Set();
    let done = 0;
    setBusy(label, 0, todo.length);
    await pool(todo, CONCURRENCY, async id => {
      tagChannel(id);
      const L = lists(id);
      const isNew = !local.progress[id];
      const P = local.progress[id] ||= { ch: id, firstAt: new Date().toISOString() };
      const add = vid => fresh.add(vid);
      const since = sinceOf(id);
      await Promise.all(kindsOf(P).map(k => pageBack(L[k], P, k, since, add)));
      // Neither hidden list returned anything: read all uploads instead and leave out the Shorts by length.
      if (isNew && !P.fb && P.fDone && P.lDone && !P.fOld && !P.lOld) {
        P.fb = true;
        await pageBack(L.u, P, 'u', since, add);
      }
      if (isNew) P.checkedAt = Date.now();
      setBusy(label, ++done, todo.length);
      if (fresh.size >= 50) { const batch = new Set(fresh); fresh.clear(); await fetchDetails(batch); }
    });
    await fetchDetails(fresh);
    saveLocal();
  }).catch(handleError).finally(() => setBusy(null));
}

// Checks channels for new uploads; `force` ignores the 15-minute pause.
function refreshNew(chIds, force = false) {
  return queue(async () => {
    const due = chIds.filter(id => { const P = local.progress[id]; return P && (force || Date.now() - (P.checkedAt || 0) > RECHECK_MS); });
    if (!due.length) return;
    const fresh = new Set();
    let done = 0;
    setBusy('Checking for new videos', 0, due.length);
    await pool(due, CONCURRENCY, async id => {
      tagChannel(id);
      const L = lists(id), P = local.progress[id];
      await Promise.all(kindsOf(P).map(k => pageNew(L[k], P, k, vid => { if (!known(vid)) fresh.add(vid); })));
      P.checkedAt = Date.now();
      setBusy('Checking for new videos', ++done, due.length);
    });
    await fetchDetails(fresh);
    saveLocal();
  }).catch(handleError).finally(() => setBusy(null));
}

// Everything a view needs: older videos it hasn't loaded, then anything new.
async function loadView(view, force = false) {
  const ids = channelsIn(view);
  await ensureLoaded(ids, id => chSince(id, view));
  await refreshNew(ids, force);
}

async function refreshSubscriptions() {
  const mine = !ui.busy;
  if (mine) setBusy('Reading your subscriptions');
  const list = await api.subscriptions();
  local.subs = list.map(s => s.id);
  const missing = local.subs.filter(id => !local.channels[id]);
  if (missing.length) for (const c of await api.channels(missing)) local.channels[c.id] = c;
  local.subsAt = Date.now();
  saveLocal();
  if (mine && ui.busy?.label === 'Reading your subscriptions') setBusy(null);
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
  tidyGroups();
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
  ui.view = view; ui.limit = PAGE; ui.navOpen = false; ui.channel = '';
  local.lastView = view; saveLocal();
  render();
  window.scrollTo(0, 0);
  loadView(view);
}

function loadOlder() {
  const since = new Date(new Date(sinceFor(ui.view)).getTime() - WINDOW_DAYS * DAY).toISOString();
  local.win[ui.view] = since;
  saveLocal();
  renderMain();
  ensureLoaded(channelsIn(ui.view), () => since, 'Loading the previous 3 months');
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
    await loadView(ui.view, true);
    const all = await api.myPlaylists();
    setPlaylists(all);
    ui.plCache.clear();
    render();
    toast(ui.view === 'all' ? 'Up to date' : `${viewInfo().name} is up to date`);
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
  const keepTop = $('#nav')?.scrollTop || 0; // redrawing the nav must not jump the list
  const counts = id => channelsIn(id).length;
  const navBtn = (view, name, ic, count, extra) => h('div', { class: 'nav-item' + (ui.view === view ? ' on' : '') },
    h('button', { class: 'nav-btn', 'aria-current': ui.view === view ? 'page' : null, onclick: () => setView(view) },
      icon(ic), h('span', { class: 'nav-name' }, name), h('span', { class: 'count' }, count)),
    extra);
  const un = unsorted().length;
  const catBtn = c => navBtn(c.id, c.name, c.icon, counts(c.id),
    h('button', { class: 'edit-btn', 'aria-label': `Edit ${c.name}`, onclick: () => openCatDialog(c) }, icon('edit', 15)));
  const groupBlock = g => {
    const cs = prefs.cats.filter(c => c.group === g.id);
    const closed = !!local.collapsed[g.id];
    const holdsView = cs.some(c => c.id === ui.view);
    return h('div', { class: 'group' + (closed ? ' closed' : ''), 'data-group': g.id },
      h('div', { class: 'group-head' + (closed && holdsView ? ' holds-on' : '') },
        h('button', {
          class: 'group-btn', 'aria-expanded': String(!closed),
          onclick: () => { if (closed) delete local.collapsed[g.id]; else local.collapsed[g.id] = true; saveLocal(); renderNav(); },
        }, icon('right', 14, 'chev'), h('span', { class: 'group-name' }, g.name), h('span', { class: 'count' }, cs.length)),
        h('button', { class: 'edit-btn', 'aria-label': `Edit group ${g.name}`, onclick: () => openGroupDialog(g) }, icon('edit', 15))),
      closed ? null : cs.length ? cs.map(catBtn)
        : h('p', { class: 'muted small group-empty' }, 'Empty. Edit this group to add categories.'));
  };
  swap('#nav', h('nav', { id: 'nav', class: 'nav', 'aria-label': 'Categories' },
    h('div', { class: 'brand' }, h('span', { class: 'logo' }, icon('logo', 18)), h('div', { class: 'brand-text' }, 'Düzenlendin', unitsPill()),
      h('button', { class: 'icon-btn only-mobile', 'aria-label': 'Close menu', onclick: () => { ui.navOpen = false; render(); } }, icon('close'))),
    navBtn('all', 'All videos', 'all', subs().length),
    un ? navBtn('unsorted', 'Unsorted', 'inbox', un) : null,
    h('div', { class: 'nav-label' }, h('span', null, 'Categories'),
      prefs.cats.length > 1 ? h('button', { class: 'label-btn' + (ui.reorder ? ' on' : ''), 'aria-pressed': String(!!ui.reorder), onclick: () => { ui.reorder = !ui.reorder; renderNav(); } }, ui.reorder ? 'Done' : 'Reorder') : null),
    ui.reorder ? reorderList() : [prefs.cats.filter(c => !c.group).map(catBtn), prefs.groups.map(groupBlock)],
    ui.reorder ? h('p', { class: 'muted small reorder-hint' }, prefs.groups.length
      ? 'Drag a category by its handle, or use the arrows. Moving a category past a group heading moves it into or out of that group. Group arrows move the whole group.'
      : 'Drag the handle, or use the arrows. The order is saved to all your devices.') : null,
    ui.reorder ? null : h('button', { class: 'add-btn', onclick: () => openCatDialog(null) }, icon('plus'), 'Add category'),
    ui.reorder ? null : h('button', { class: 'ghost-btn', onclick: () => openGroupDialog(null) }, icon('folder'), 'Add group'),
    !ui.reorder && !prefs.groups.length && suggestedGroups().length
      ? h('button', { class: 'link-btn suggest-groups', onclick: addSuggestedGroups }, 'Use suggested groups') : null,
    h('button', { class: 'ghost-btn', onclick: () => openChannels(un ? 'unsorted' : 'all') }, icon('users'), 'Sort channels'),
    h('div', { class: 'nav-foot' },
      h('div', { class: 'acct' },
        local.me?.thumb ? h('img', { src: local.me.thumb, alt: '', class: 'avatar' }) : h('span', { class: 'avatar' }, (local.me?.title || '?')[0]),
        h('div', null, h('div', { class: 'acct-name' }, local.me?.title || ''), h('div', { id: 'syncstate', class: 'muted small' }, ui.syncState || (DEMO ? 'Demo mode' : '')))),
      h('div', { class: 'foot-btns' },
        h('button', { class: 'ghost-btn', onclick: syncNow }, icon('sync'), 'Sync now'),
        h('button', { class: 'ghost-btn', onclick: doSignOut }, icon('logout'), DEMO ? 'Leave demo' : 'Sign out'))),
  ));
  const nav = $('#nav');
  if (nav) nav.scrollTop = keepTop;
}

// ---------- reordering categories and groups ----------
// The sidebar as one flat list: ungrouped categories, then each group heading followed by its categories.
function flatList() {
  return [...prefs.cats.filter(c => !c.group).map(c => ({ c })),
    ...prefs.groups.flatMap(g => [{ g }, ...prefs.cats.filter(c => c.group === g.id).map(c => ({ c }))])];
}

// Rebuild categories and groups from a flat list: a category belongs to the heading above it.
function applyFlat(flat) {
  let cur = null;
  const cats = [], groups = [];
  for (const it of flat) {
    if (it.g) { cur = it.g.id; groups.push(it.g); } else { it.c.group = cur; cats.push(it.c); }
  }
  const before = JSON.stringify([prefs.cats.map(c => [c.id, c.group]), prefs.groups.map(g => g.id)]);
  prefs.cats = cats; prefs.groups = groups;
  if (JSON.stringify([cats.map(c => [c.id, c.group]), groups.map(g => g.id)]) !== before) touchPrefs();
}

function afterMove(focusSel) {
  renderNav();
  if (!focusSel) return;
  const btn = document.querySelector(focusSel);
  // At the top or bottom that arrow is greyed out, so keep focus on the other one.
  (btn?.disabled ? [...btn.parentElement.querySelectorAll('.mv')].find(x => !x.disabled) : btn)?.focus();
}

// A category steps one place: past a neighbour, or into / out of the group whose heading it passes.
function stepCat(i, dir, focusSel) {
  const flat = flatList();
  const j = i + dir;
  if (j < 0 || j >= flat.length) return;
  [flat[i], flat[j]] = [flat[j], flat[i]];
  applyFlat(flat);
  afterMove(focusSel);
}

// A group moves as a whole, with its categories, past the group above or below.
function stepGroup(gi, dir, focusSel) {
  const gj = gi + dir;
  if (gj < 0 || gj >= prefs.groups.length) return;
  [prefs.groups[gi], prefs.groups[gj]] = [prefs.groups[gj], prefs.groups[gi]];
  touchPrefs();
  afterMove(focusSel);
}

function reorderList() {
  const list = h('ol', { class: 'reorder', 'aria-label': 'Category order' });
  const flat = flatList();
  // Moving a category down from the very end of the list has nowhere to go; ungrouped categories can't go above the top.
  flat.forEach((it, i) => {
    if (it.g) {
      const gi = prefs.groups.indexOf(it.g), g = it.g;
      list.append(h('li', { class: 'reorder-item reorder-group', 'data-group': g.id },
        icon('folder', 18), h('span', { class: 'nav-name' }, g.name),
        h('span', { class: 'count' }, prefs.cats.filter(x => x.group === g.id).length),
        h('button', { class: 'mv', 'data-mv': `gup-${g.id}`, 'aria-label': `Move group ${g.name} up`, disabled: gi === 0, onclick: () => stepGroup(gi, -1, `[data-mv="gup-${g.id}"]`) }, icon('up', 16)),
        h('button', { class: 'mv', 'data-mv': `gdown-${g.id}`, 'aria-label': `Move group ${g.name} down`, disabled: gi === prefs.groups.length - 1, onclick: () => stepGroup(gi, 1, `[data-mv="gdown-${g.id}"]`) }, icon('chevron', 16))));
      return;
    }
    const c = it.c;
    const handle = h('span', { class: 'grip', title: 'Drag to move', 'aria-hidden': 'true' }, icon('grip', 18));
    const item = h('li', { class: 'reorder-item' + (c.group ? ' in-group' : ''), 'data-cat': c.id },
      handle, icon(c.icon), h('span', { class: 'nav-name' }, c.name),
      h('span', { class: 'count' }, channelsIn(c.id).length),
      h('button', { class: 'mv', 'data-mv': `up-${c.id}`, 'aria-label': `Move ${c.name} up`, disabled: i === 0, onclick: () => stepCat(i, -1, `[data-mv="up-${c.id}"]`) }, icon('up', 16)),
      h('button', { class: 'mv', 'data-mv': `down-${c.id}`, 'aria-label': `Move ${c.name} down`, disabled: i === flat.length - 1, onclick: () => stepCat(i, 1, `[data-mv="down-${c.id}"]`) }, icon('chevron', 16)));
    // Drag with mouse, finger or pen: the item follows the pointer and the list reorders as it passes others.
    handle.addEventListener('pointerdown', e => {
      e.preventDefault();
      item.classList.add('dragging');
      const scroller = $('#nav');
      const mid = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
      let lastY = e.clientY, raf = 0;
      // Neighbours move around the dragged item, so the item itself never leaves the page mid-drag.
      const place = () => {
        let prev = item.previousElementSibling, next = item.nextElementSibling;
        while (prev && lastY < mid(prev)) { list.insertBefore(prev, item.nextSibling); prev = item.previousElementSibling; }
        while (next && lastY > mid(next)) { list.insertBefore(next, item); next = item.nextElementSibling; }
      };
      // Near the top or bottom of the sidebar, scroll it so long lists can be dragged across.
      const EDGE = 56;
      const autoScroll = () => {
        const r = scroller.getBoundingClientRect();
        let dy = 0;
        if (lastY < r.top + EDGE) dy = -Math.ceil((r.top + EDGE - lastY) / 6);
        else if (lastY > r.bottom - EDGE) dy = Math.ceil((lastY - (r.bottom - EDGE)) / 6);
        if (dy) { scroller.scrollTop += dy; place(); }
        raf = requestAnimationFrame(autoScroll);
      };
      const move = ev => { lastY = ev.clientY; place(); };
      const end = () => {
        cancelAnimationFrame(raf);
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', end);
        removeEventListener('pointercancel', end);
        item.classList.remove('dragging');
        // Let go in the top edge zone: the category goes to the top of the list. Elsewhere it stays where it was dropped.
        if (lastY < scroller.getBoundingClientRect().top + EDGE) list.prepend(item);
        const byCat = Object.fromEntries(prefs.cats.map(x => [x.id, x]));
        const byGroup = Object.fromEntries(prefs.groups.map(x => [x.id, x]));
        applyFlat([...list.children].map(el => (el.dataset.group ? { g: byGroup[el.dataset.group] } : { c: byCat[el.dataset.cat] })));
        renderNav();
      };
      raf = requestAnimationFrame(autoScroll);
      addEventListener('pointermove', move);
      addEventListener('pointerup', end);
      addEventListener('pointercancel', end);
    });
    list.append(item);
  });
  return list;
}

// ---------- groups ----------
const SUGGESTED_GROUPS = [
  ['Learning & Work', ['tech', 'fin', 'learn', 'news']],
  ['Entertainment', ['music', 'game', 'comedy']],
  ['Lifestyle', ['food', 'fit', 'travel', 'diy']],
];
function suggestedGroups() {
  const have = new Set(prefs.cats.filter(c => !c.group).map(c => c.id));
  return SUGGESTED_GROUPS.map(([name, ids]) => [name, ids.filter(id => have.has(id))]).filter(([, ids]) => ids.length);
}
function addSuggestedGroups() {
  for (const [name, ids] of suggestedGroups()) {
    const g = { id: 'g' + Date.now().toString(36) + prefs.groups.length, name };
    prefs.groups.push(g);
    for (const c of prefs.cats) if (ids.includes(c.id)) c.group = g.id;
  }
  touchPrefs();
  renderNav();
  toast('Groups added. Rename them, or move categories between them with Reorder.');
}

function openGroupDialog(group) {
  const picked = new Set(group ? prefs.cats.filter(c => c.group === group.id).map(c => c.id) : []);
  const chips = h('div', { class: 'chips' });
  const drawChips = () => chips.replaceChildren(...prefs.cats.map(c => {
    const on = picked.has(c.id);
    const other = !on && c.group && c.group !== group?.id ? prefs.groups.find(g => g.id === c.group)?.name : null;
    return h('button', {
      type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on),
      onclick: () => { on ? picked.delete(c.id) : picked.add(c.id); drawChips(); },
    }, icon(c.icon, 14), c.name, other ? h('small', null, `in ${other}`) : null);
  }));
  drawChips();
  const d = openDialog(h('form', { method: 'dialog', class: 'dlg-body', onsubmit: e => {
    e.preventDefault();
    const name = e.target.elements.name.value.trim();
    if (!name) return;
    let g = group;
    if (g) g.name = name;
    else { g = { id: 'g' + Date.now().toString(36), name }; prefs.groups.push(g); }
    for (const c of prefs.cats) {
      if (picked.has(c.id)) c.group = g.id;
      else if (c.group === g.id) c.group = null;
    }
    delete local.collapsed[g.id]; saveLocal();
    touchPrefs();
    d.close();
  } },
    h('h2', null, group ? 'Edit group' : 'Add group'),
    h('p', { class: 'muted small' }, 'A group is a heading in the sidebar that you can fold away. Each category can be in one group.'),
    h('label', { class: 'field' }, h('span', null, 'Name'), h('input', { name: 'name', value: group?.name || '', maxlength: '40', required: true, autocomplete: 'off', placeholder: 'e.g. Faith & Thinking' })),
    h('div', { class: 'field' }, h('span', null, 'Categories in this group'), chips),
    h('div', { class: 'row-btns' },
      group ? h('button', { type: 'button', class: 'btn danger', onclick: () => {
        if (!confirm(`Delete the group “${group.name}”? Its categories and channels are kept and move to the top of the list.`)) return;
        for (const c of prefs.cats) if (c.group === group.id) c.group = null;
        prefs.groups = prefs.groups.filter(g => g !== group);
        delete local.collapsed[group.id]; saveLocal();
        touchPrefs(); d.close();
      } }, 'Delete') : null,
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'btn primary' }, group ? 'Save' : 'Add'))));
}

// ---------- units left today ----------
function unitsText() {
  const left = units.left();
  return { left, label: `${left.toLocaleString('en-ZA')} units`, level: left < 500 ? 'low' : left < 2000 ? 'mid' : '' };
}
function unitsPill() {
  const t = unitsText();
  return h('button', {
    id: 'units', class: 'units ' + t.level, title: 'YouTube units left today (this device’s estimate)',
    'aria-label': `About ${t.left} of ${DAILY_UNITS} YouTube units left today. More information`,
    onclick: () => {
      const at = units.resetsAt().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      toast(`About ${t.left.toLocaleString('en-ZA')} of ${DAILY_UNITS.toLocaleString('en-ZA')} units left today. Resets at ${at}. This is counted on this device only; saves made on another device aren't included. Each video saved uses 50.`, 9000);
    },
  }, icon('gauge', 14), t.label);
}
function renderUnits() {
  const el = $('#units');
  if (!el) return;
  const t = unitsText();
  el.className = 'units ' + t.level;
  el.lastChild.textContent = t.label;
  el.setAttribute('aria-label', `About ${t.left} of ${DAILY_UNITS} YouTube units left today. More information`);
}
units.onChange(renderUnits);
// The tally starts afresh when YouTube's day does, even with the app left open.
setInterval(renderUnits, 60000);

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

// Drop-down of the channels in this view; the Type and Length filters still apply to the one picked.
function channelPicker(chans) {
  const counts = {};
  for (const v of Object.values(local.videos)) if (v.pub >= chSince(v.ch, ui.view)) counts[v.ch] = (counts[v.ch] || 0) + 1;
  const sorted = [...chans].sort((a, b) => local.channels[a].title.localeCompare(local.channels[b].title, undefined, { sensitivity: 'base' }));
  const picked = pickedChannel();
  return h('label', { class: 'seg-wrap ch-pick' + (picked ? ' on' : '') },
    h('span', { class: 'seg-label' }, 'Channel'),
    h('span', { class: 'select' },
      h('select', {
        'aria-label': 'Channel',
        onchange: e => { ui.channel = e.target.value; ui.limit = PAGE; renderMain(); window.scrollTo(0, 0); },
      },
        h('option', { value: '', selected: !picked }, `All channels (${chans.length})`),
        sorted.map(id => h('option', { value: id, selected: id === picked }, `${local.channels[id].title} (${counts[id] || 0})`))),
      icon('chevron', 16)));
}

// Period buttons for the one channel picked in the drop-down. Choosing one loads only what that period needs.
function periodControl(ch) {
  const cur = local.period[ch] || DEFAULT_DAYS;
  return h('div', { class: 'seg-wrap' }, h('span', { class: 'seg-label' }, 'Period'),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Period for this channel' },
      PERIODS.map(([days, text]) => h('button', {
        class: cur === days ? 'on' : '', 'aria-pressed': String(cur === days),
        onclick: () => setPeriod(ch, days),
      }, text))));
}
function setPeriod(ch, days) {
  if (days === DEFAULT_DAYS) delete local.period[ch]; else local.period[ch] = days;
  saveLocal();
  renderMain();
  loadView(ui.view);
}

function renderMain() {
  const info = viewInfo();
  const chans = channelsIn(ui.view);
  const vids = visibleVideos();
  const picked = pickedChannel();
  const since = new Date(picked ? chSince(picked, ui.view) : sinceFor(ui.view));
  const sinceText = since.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  let body;
  if (!subs().length && !ui.busy) {
    body = h('div', { class: 'empty' }, 'No subscriptions found yet. Press Sync now to read them from YouTube.');
  } else if (!chans.length && ui.view !== 'all') {
    body = h('div', { class: 'empty' },
      ui.view === 'unsorted' ? 'Every channel is in a category.' : 'No channels in this category yet.',
      ui.view !== 'unsorted' ? h('button', { class: 'link-btn', onclick: () => openChannels('all') }, 'Choose channels for it') : null);
  } else if (!vids.length) {
    body = h('div', { class: 'empty' }, ui.busy ? 'Loading videos…' : picked ? `No videos from ${local.channels[picked].title} match these filters.` : 'No videos match these filters.');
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
        h('button', { class: 'btn', onclick: () => openChannels(catById(ui.view) ? 'scope' : ui.view === 'unsorted' ? 'unsorted' : 'all', catById(ui.view) ? ui.view : null) }, icon('users'), 'Channels'),
        h('button', { class: 'btn', onclick: syncNow }, icon('sync'), 'Sync now'))),
    h('div', { id: 'status' }),
    h('div', { class: 'filters' },
      seg('Type', 'ty', [['all', 'All'], ['video', 'Videos'], ['live', 'Live']]),
      seg('Length', 'len', [['any', 'Any'], ['short', 'Short', '<4m'], ['medium', 'Medium', '4–35m'], ['long', 'Long', '35m+']]),
      channelPicker(chans),
      picked ? periodControl(picked) : null),
    body,
    chans.length ? h('div', { class: 'older' },
      h('span', { class: 'muted small' }, `Showing videos since ${sinceText}`),
      h('button', { class: 'btn', onclick: loadOlder }, 'Load previous 3 months')) : null,
  ));
  renderStatus();
}

function videoRow(v) {
  const ch = local.channels[v.ch];
  const type = typeOf(v);
  const band = lengthBand(v.dur);
  const sel = ui.selected.has(v.id);
  const url = `https://www.youtube.com/watch?v=${v.id}`;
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
      h('span', { class: 'tag t-' + type }, type === 'live' ? 'Live' : 'Video'),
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
    const group = e.target.elements.group?.value || null;
    if (cat) { cat.name = name; cat.icon = chosen; cat.group = group; }
    else { const c = { id: 'c' + Date.now().toString(36), name, icon: chosen, group }; prefs.cats.push(c); }
    if (group) { delete local.collapsed[group]; saveLocal(); }
    touchPrefs();
    d.close();
  } },
    h('h2', null, cat ? 'Edit category' : 'Add category'),
    h('label', { class: 'field' }, h('span', null, 'Name'), h('input', { name: 'name', value: cat?.name || '', maxlength: '40', required: true, autocomplete: 'off' })),
    prefs.groups.length ? h('label', { class: 'field' }, h('span', null, 'Group'),
      h('span', { class: 'select' }, h('select', { name: 'group' },
        h('option', { value: '', selected: !cat?.group }, 'No group'),
        prefs.groups.map(g => h('option', { value: g.id, selected: cat?.group === g.id }, g.name))), icon('chevron', 16))) : null,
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

function openChannels(tab, scope = null) {
  local.sortShown = true; saveLocal();
  let mode = scope ? 'scope' : tab, q = '';
  let snapshot = unsorted();
  const scoped = scope ? channelsIn(scope) : [];
  const listEl = h('div', { class: 'ch-list' });
  const head = h('div');
  const ids = () => (mode === 'unsorted' ? snapshot : mode === 'scope' ? scoped : subs())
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
  const drawList = () => { const list = ids(); listEl.replaceChildren(...(list.length ? list.map(row) : [h('p', { class: 'empty' }, mode === 'unsorted' ? 'Every channel is in a category.' : mode === 'scope' ? 'No channels in this category yet.' : 'No channels match.')])); };
  const drawHead = () => {
    const pending = snapshot.filter(id => !catsOf(id).length);
    const withSug = pending.filter(id => suggest(local.channels[id], allCatIds()).length);
    head.replaceChildren(
      h('div', { class: 'tabs', role: 'tablist' },
        scope ? h('button', { role: 'tab', 'aria-selected': String(mode === 'scope'), class: mode === 'scope' ? 'on' : '', onclick: () => { mode = 'scope'; drawHead(); drawList(); } }, `${catById(scope).name} (${scoped.length})`) : null,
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
    h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }),
    callLogButton());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (ui.navOpen || ui.saveOpen)) { ui.navOpen = false; ui.saveOpen = false; render(); }
  });
  render();
}

function welcome(error) {
  const ready = !!CONFIG.clientId;
  document.body.replaceChildren(h('div', { class: 'welcome' }, h('div', { class: 'card' },
    h('div', { class: 'brand big' }, h('span', { class: 'logo' }, icon('logo', 20)), 'Düzenlendin'),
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
  // Open on the view used last time, showing what is already saved on this device straight away.
  const last = local.lastView;
  if (last === 'all' || last === 'unsorted' || catById(last)) ui.view = last;
  shell();
  try {
    // With subscriptions already known, start loading this view while the account details load.
    const early = local.subs.length ? loadView(ui.view) : null;
    if (!early) setBusy('Connecting to YouTube');
    const [me, all] = await Promise.all([api.me(), api.myPlaylists()]);
    local.me = me;
    setPlaylists(all);
    const remote = sync.pull(all);
    if (remote && remote.updated >= (prefs.updated || 0)) {
      prefs.cats = remote.cats; prefs.groups = remote.groups || []; prefs.assign = remote.assign; prefs.updated = remote.updated; tidyGroups();
      savePrefs();
      ui.syncState = 'Categories synced';
      if (!catById(ui.view) && ui.view !== 'all' && ui.view !== 'unsorted') ui.view = 'all';
    } else if (prefs.updated) {
      touchPrefs(); // this device has newer changes
    }
    if (!early) setBusy(null);
    if (!local.subs.length || Date.now() - local.subsAt > 6 * 3600000) await refreshSubscriptions();
    render();
    if (unsorted().length && !local.sortShown) openChannels('unsorted');
    await early;
    await loadView(ui.view); // covers new subscriptions and category changes from another device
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
