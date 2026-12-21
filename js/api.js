// YouTube Data API v3 access, signed in with Google OAuth (browser redirect, no server).
import { parseDuration } from './data.js';
import { logCall, annotate } from './calllog.js';

const BASE = 'https://www.googleapis.com/youtube/v3/';
const SCOPE = 'https://www.googleapis.com/auth/youtube';
const TOKEN_KEY = 'subdeck:token';
const STATE_KEY = 'subdeck:oauth-state';

const RATE_LIMITS = ['rateLimitExceeded', 'userRateLimitExceeded'];

export class AuthError extends Error {
  constructor() { super('Your Google sign-in has ended. Sign in again to continue.'); this.name = 'AuthError'; }
}

// ---------- daily units ----------
// YouTube doesn't tell apps how many units are left, so this device keeps its own tally:
// 1 unit for each read, 50 for each change, starting afresh when YouTube's day starts (midnight Pacific Time).
export const DAILY_UNITS = 10000;
const UNITS_KEY = 'subdeck:units';
let unitsMem = null; // demo mode keeps its tally in memory only
const unitListeners = new Set();
const ytDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
function readUnits() {
  let u = unitsMem;
  if (!u) { try { u = JSON.parse(localStorage.getItem(UNITS_KEY) || 'null'); } catch { u = null; } }
  return u && u.day === ytDay() ? u : { day: ytDay(), used: 0 };
}
function writeUnits(u) {
  if (unitsMem) unitsMem = u;
  else try { localStorage.setItem(UNITS_KEY, JSON.stringify(u)); } catch { /* storage full: tally lasts this visit */ }
  unitListeners.forEach(fn => fn());
}
export const units = {
  used: () => readUnits().used,
  left: () => Math.max(0, DAILY_UNITS - readUnits().used),
  charge(n) { const u = readUnits(); u.used += n; writeUnits(u); },
  spentOut() { writeUnits({ day: ytDay(), used: DAILY_UNITS }); },
  onChange(fn) { unitListeners.add(fn); },
  memoryOnly() { unitsMem = { day: ytDay(), used: 0 }; },
  // When YouTube's day next starts, in this device's local time.
  resetsAt() {
    const now = Date.now();
    // Step forward an hour at a time until the Pacific date changes, then back to the exact minute.
    const day = ytDay();
    let t = Math.ceil(now / 3600000) * 3600000;
    while (new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' }) === day) t += 3600000;
    return new Date(t);
  },
};

let token = null;
let tokenExp = 0;

function redirectUri() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

// Call once on page load: picks up a token returned in the URL, or one saved for this browser session.
export function restoreSession() {
  if (location.hash.includes('access_token=')) {
    const p = new URLSearchParams(location.hash.slice(1));
    const expected = sessionStorage.getItem(STATE_KEY);
    sessionStorage.removeItem(STATE_KEY);
    history.replaceState(null, '', redirectUri() + location.search);
    if (!expected || p.get('state') !== expected) throw new Error('Sign-in could not be verified. Please try again.');
    token = p.get('access_token');
    tokenExp = Date.now() + (Number(p.get('expires_in') || 3600) - 60) * 1000;
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ t: token, exp: tokenExp }));
    return true;
  }
  if (location.hash.includes('error=')) {
    const p = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', redirectUri() + location.search);
    throw new Error(p.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : 'Sign-in failed: ' + p.get('error'));
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
    if (saved && saved.exp > Date.now()) { token = saved.t; tokenExp = saved.exp; return true; }
  } catch { /* ignore */ }
  return false;
}

export function signIn(clientId) {
  const state = crypto.getRandomValues(new Uint32Array(4)).join('-');
  sessionStorage.setItem(STATE_KEY, state);
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state,
    prompt: 'select_account',
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
}

export async function signOut() {
  const t = token;
  token = null; tokenExp = 0;
  sessionStorage.removeItem(TOKEN_KEY);
  if (t) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'token=' + encodeURIComponent(t),
      });
    } catch { /* already signed out locally */ }
  }
}

export function isSignedIn() { return !!token && Date.now() < tokenExp; }

async function call(method, path, params = {}, body, note) {
  if (!isSignedIn()) throw new AuthError();
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, v);
  // "Too many requests" and brief server hiccups: wait and try again, up to 4 times.
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method,
      headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    // Every request YouTube answers counts against the day's units, even ones that fail.
    units.charge(method === 'GET' ? 1 : 50);
    const entry = logCall(method, path, params, method === 'GET' ? 1 : 50, res.status);
    if (res.status === 401) { token = null; sessionStorage.removeItem(TOKEN_KEY); throw new AuthError(); }
    if (res.ok) { const data = res.status === 204 ? null : await res.json(); if (note) note(entry, data); return data; }
    let reason = '', message = '';
    try { const j = await res.json(); reason = j.error?.errors?.[0]?.reason || ''; message = j.error?.message || ''; } catch { /* no body */ }
    // Server errors are retried only for reads: a failed write may still have gone through.
    const retry = res.status === 429 || RATE_LIMITS.includes(reason) || (res.status >= 500 && method === 'GET');
    if (retry && attempt < 4) {
      await new Promise(r => setTimeout(r, 1000 * 2 ** attempt + Math.random() * 500));
      continue;
    }
    if (reason === 'quotaExceeded') units.spentOut();
    const err = new Error(reason === 'quotaExceeded'
      ? "Today's free YouTube allowance is used up. It resets at midnight Pacific Time."
      : message || `YouTube returned an error (${res.status}).`);
    err.status = res.status; err.reason = reason;
    throw err;
  }
}

async function allPages(fn) {
  const out = [];
  let pageToken;
  do {
    const r = await fn(pageToken);
    out.push(...(r.items || []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

const thumb = s => s?.thumbnails?.medium?.url || s?.thumbnails?.default?.url || '';

export const api = {
  async me() {
    const r = await call('GET', 'channels', { part: 'snippet', mine: 'true' });
    const c = r.items?.[0];
    return c ? { title: c.snippet.title, thumb: thumb(c.snippet) } : { title: 'Your account', thumb: '' };
  },

  async subscriptions() {
    const items = await allPages(pageToken => call('GET', 'subscriptions', { part: 'snippet', mine: 'true', maxResults: 50, pageToken, order: 'alphabetical' }));
    return items.map(i => ({ id: i.snippet.resourceId.channelId, title: i.snippet.title, thumb: thumb(i.snippet) }));
  },

  async channels(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
      const r = await call('GET', 'channels', { part: 'snippet,contentDetails,topicDetails', id: ids.slice(i, i + 50).join(','), maxResults: 50 });
      for (const c of r.items || []) {
        out.push({
          id: c.id,
          title: c.snippet.title,
          desc: (c.snippet.description || '').slice(0, 600),
          thumb: thumb(c.snippet),
          uploads: c.contentDetails?.relatedPlaylists?.uploads || 'UU' + c.id.slice(2),
          topics: (c.topicDetails?.topicCategories || []).map(u => decodeURIComponent(u.split('/').pop())),
        });
      }
    }
    return out;
  },

  // One page of a playlist, newest first. A playlist that does not exist (a channel with no Shorts) returns empty.
  async playlistPage(playlistId, pageToken) {
    try {
      let out;
      await call('GET', 'playlistItems', { part: 'contentDetails', playlistId, maxResults: 50, pageToken }, undefined, (entry, r) => {
        const items = (r.items || []).map(i => ({ id: i.contentDetails.videoId, pub: i.contentDetails.videoPublishedAt })).filter(i => i.pub);
        const oldest = items.reduce((m, i) => (!m || i.pub < m ? i.pub : m), '');
        annotate(entry, { n: items.length, o: oldest ? oldest.slice(0, 10) : '' });
        out = { items, next: r.nextPageToken || null };
      });
      return out;
    } catch (e) {
      if (e.status === 404) return { items: [], next: null };
      throw e;
    }
  },

  async videos(ids) {
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
      const r = await call('GET', 'videos', { part: 'snippet,contentDetails,liveStreamingDetails', id: ids.slice(i, i + 50).join(','), maxResults: 50 });
      for (const v of r.items || []) {
        out.push({
          id: v.id,
          ch: v.snippet.channelId,
          title: v.snippet.title,
          pub: v.snippet.publishedAt,
          thumb: thumb(v.snippet),
          dur: parseDuration(v.contentDetails?.duration),
          live: !!v.liveStreamingDetails,
        });
      }
    }
    return out;
  },

  async myPlaylists() {
    const items = await allPages(pageToken => call('GET', 'playlists', { part: 'snippet,contentDetails,status', mine: 'true', maxResults: 50, pageToken }));
    return items.map(p => ({
      id: p.id, title: p.snippet.title, desc: p.snippet.description || '',
      count: p.contentDetails?.itemCount ?? 0, privacy: p.status?.privacyStatus,
    }));
  },

  async createPlaylist(title, desc = '', privacy = 'private') {
    const p = await call('POST', 'playlists', { part: 'snippet,status' }, { snippet: { title, description: desc }, status: { privacyStatus: privacy } });
    return { id: p.id, title: p.snippet.title, desc: p.snippet.description || '', count: 0, privacy };
  },

  async updatePlaylist(id, title, desc) {
    await call('PUT', 'playlists', { part: 'snippet' }, { id, snippet: { title, description: desc } });
  },

  async playlistVideoIds(playlistId) {
    const items = await allPages(pageToken => call('GET', 'playlistItems', { part: 'contentDetails', playlistId, maxResults: 50, pageToken }));
    return new Set(items.map(i => i.contentDetails.videoId));
  },

  async addToPlaylist(playlistId, videoId) {
    await call('POST', 'playlistItems', { part: 'snippet' }, { snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } } });
  },
};
