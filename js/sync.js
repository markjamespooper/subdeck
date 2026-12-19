// Keeps categories in step across devices by storing them in private playlists on the user's own YouTube account.
// A playlist description holds up to 5,000 characters, so larger data is split over "Subdeck data 1", "Subdeck data 2", ...

const TITLE = n => `Subdeck data ${n} (do not delete)`;
const TITLE_RE = /^Subdeck data (\d+)\b/;
const CHUNK = 4500;

export function isDataPlaylist(p) {
  return TITLE_RE.test(p.title);
}

// Plain ASCII JSON with no < or > (YouTube refuses those in descriptions).
export function encode(prefs) {
  const a = {};
  for (const [ch, cats] of Object.entries(prefs.assign)) {
    if (cats.length) a[ch.replace(/^UC/, '')] = cats.join(',');
  }
  const o = {
    v: 1, u: prefs.updated || 0,
    c: prefs.cats.map(c => (c.group ? [c.id, c.name, c.icon, c.group] : [c.id, c.name, c.icon])),
    g: (prefs.groups || []).map(g => [g.id, g.name]),
    a,
  };
  return JSON.stringify(o).replace(/[<>\u007f-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

export function decode(str) {
  const o = JSON.parse(str);
  if (o.v !== 1 || !Array.isArray(o.c)) throw new Error('Unknown data format');
  const assign = {};
  for (const [k, v] of Object.entries(o.a || {})) assign['UC' + k] = String(v).split(',').filter(Boolean);
  return {
    updated: o.u || 0,
    cats: o.c.map(([id, name, icon, group]) => ({ id, name, icon, group: group || null })),
    groups: (o.g || []).map(([id, name]) => ({ id, name })),
    assign,
  };
}

function chunks(str) {
  const out = [];
  for (let i = 0; i < str.length; i += CHUNK) out.push(str.slice(i, i + CHUNK));
  return out.length ? out : [''];
}

export function dataPlaylists(all) {
  return all.filter(isDataPlaylist)
    .map(p => ({ ...p, n: Number(TITLE_RE.exec(p.title)[1]) }))
    .sort((x, y) => x.n - y.n);
}

export function pull(all) {
  const parts = dataPlaylists(all);
  const str = parts.map(p => p.desc).join('');
  if (!str.trim()) return null;
  try { return decode(str); } catch { return null; }
}

// Writes only the pieces that changed. Returns the updated list of data playlists.
export async function push(api, all, prefs) {
  const parts = dataPlaylists(all);
  const want = chunks(encode(prefs));
  const result = [];
  for (let i = 0; i < Math.max(want.length, parts.length); i++) {
    const text = want[i] || '';
    const have = parts[i];
    if (have) {
      if (have.desc !== text) await api.updatePlaylist(have.id, have.title, text);
      result.push({ ...have, desc: text });
    } else if (text) {
      result.push(await api.createPlaylist(TITLE(i + 1), text, 'private'));
    }
  }
  return result;
}
