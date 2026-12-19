// Sample data for trying the app without signing in (open the site with ?demo).
// Nothing here talks to Google; saves are kept in memory only.
import { units } from './api.js';

const CHANNELS = [
  ['UCdemo01', 'Circuit Lane', 'Laptop and phone reviews, gadgets and tech news.', ['Technology']],
  ['UCdemo02', 'Byte Sized', 'Quick tech tips and software tricks.', ['Technology']],
  ['UCdemo03', 'Plain Ledger', 'Personal finance, budgeting and money habits.', ['Business']],
  ['UCdemo04', 'Compound Club', 'Investing explained slowly.', ['Business']],
  ['UCdemo05', 'Deep Field', 'Space and physics explained.', ['Knowledge']],
  ['UCdemo06', 'Margins', 'Long history documentaries.', ['Knowledge', 'Society']],
  ['UCdemo07', 'Low Room', 'Live studio music sessions.', ['Music', 'Electronic_music']],
  ['UCdemo08', 'Pixel Harbour', 'Gaming, let\'s plays and speedruns.', ['Video_game_culture', 'Action_game']],
  ['UCdemo09', 'Slow Simmer', 'Home cooking and weekend recipes.', ['Food']],
  ['UCdemo10', 'Morning Brief', 'Daily news and commentary.', ['Politics', 'Society']],
  ['UCdemo11', 'Iron & Oats', 'Workouts, running and nutrition.', ['Physical_fitness', 'Health']],
  ['UCdemo12', 'Sketch Club', 'Comedy sketches every week.', ['Humour']],
  ['UCdemo13', 'Far Roads', 'Travel films from small towns.', ['Tourism']],
  ['UCdemo14', 'The Shed', 'Woodworking and repairs.', ['Hobby']],
  ['UCdemo15', 'Odd Hours', 'A bit of everything.', []],
];

const TITLES = [
  'I tested every budget option so you don\'t have to', 'The one trick nobody talks about', 'A full year later: was it worth it?',
  'Explained in under a minute', 'Live: ask me anything', 'The deep dive, part one', 'Ten mistakes beginners make',
  'Behind the scenes of the new project', 'What I would do differently', 'Quick tip', 'The long version, uncut',
  'Answering your questions', 'Starting from scratch', 'Small changes, big results', 'Why this matters more than you think',
];

function rng(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function build() {
  const r = rng(42);
  const now = Date.now();
  const videos = [];
  const shorts = new Set();
  CHANNELS.forEach(([id, title], ci) => {
    const n = 18 + Math.floor(r() * 10);
    for (let i = 0; i < n; i++) {
      const pub = new Date(now - (i * 9 + r() * 8) * 86400000 - r() * 86400000).toISOString();
      const kind = r();
      let dur, live = false;
      if (kind < 0.25) { dur = 15 + Math.floor(r() * 150); shorts.add(`v${ci}_${i}`); }
      else if (kind < 0.33) { dur = 3600 + Math.floor(r() * 5400); live = true; }
      else if (kind < 0.6) { dur = 2100 + Math.floor(r() * 4000); }
      else { dur = 240 + Math.floor(r() * 1800); }
      videos.push({ id: `v${ci}_${i}`, ch: id, chTitle: title, title: TITLES[Math.floor(r() * TITLES.length)], pub, dur, live, thumb: '' });
    }
  });
  return { videos, shorts };
}

const wait = (ms = 120) => new Promise(r => setTimeout(r, ms));

export function demoApi() {
  units.memoryOnly();
  const { videos, shorts } = build();
  const byId = new Map(videos.map(v => [v.id, v]));
  const playlists = [
    { id: 'PLdemo1', title: 'Weekend deep dives', desc: '', count: 0, privacy: 'private', items: new Set() },
    { id: 'PLdemo2', title: 'Learn this month', desc: '', count: 0, privacy: 'private', items: new Set() },
    { id: 'PLdemo3', title: 'Kitchen ideas', desc: '', count: 0, privacy: 'private', items: new Set() },
  ];
  // Mirrors YouTube's hidden per-channel lists: UULF videos, UULV live streams, UUSH Shorts, UU everything.
  const listOf = pid => {
    const kind = /^UU(LF|LV|SH)/.exec(pid)?.[1] || '';
    const ch = 'UC' + pid.slice(2 + kind.length);
    const keep = { LF: v => !shorts.has(v.id) && !v.live, LV: v => v.live, SH: v => shorts.has(v.id), '': () => true }[kind];
    return videos.filter(v => v.ch === ch && keep(v)).sort((a, b) => b.pub.localeCompare(a.pub));
  };
  // Charge the same units the real calls would, so the counter can be tried out.
  const cost = { createPlaylist: 50, updatePlaylist: 50, addToPlaylist: 50 };
  const charged = o => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, typeof f !== 'function' ? f
    : (...a) => { units.charge(cost[k] || (k === 'videos' || k === 'channels' ? Math.ceil(a[0].length / 50) : 1)); return f(...a); }]));
  return charged({
    demo: true,
    async me() { return { title: 'Demo account', thumb: '' }; },
    async subscriptions() { await wait(); return CHANNELS.map(([id, title]) => ({ id, title, thumb: '' })); },
    async channels(ids) {
      await wait();
      return CHANNELS.filter(c => ids.includes(c[0])).map(([id, title, desc, topics]) => ({ id, title, desc, topics, thumb: '', uploads: 'UU' + id.slice(2) }));
    },
    async playlistPage(pid, pageToken) {
      await wait(60);
      const all = listOf(pid);
      const start = Number(pageToken || 0);
      const page = all.slice(start, start + 8);
      return { items: page.map(v => ({ id: v.id, pub: v.pub })), next: start + 8 < all.length ? String(start + 8) : null };
    },
    async videos(ids) { await wait(60); return ids.map(id => byId.get(id)).filter(Boolean).map(({ chTitle, ...v }) => v); },
    async myPlaylists() { await wait(); return playlists.map(({ items, ...p }) => ({ ...p, count: items.size })); },
    async createPlaylist(title, desc = '', privacy = 'private') {
      await wait();
      const p = { id: 'PLdemo' + (playlists.length + 1), title, desc, count: 0, privacy, items: new Set() };
      playlists.push(p);
      return { id: p.id, title, desc, count: 0, privacy };
    },
    async updatePlaylist(id, title, desc) { await wait(); const p = playlists.find(x => x.id === id); if (p) p.desc = desc; },
    async playlistVideoIds(id) { await wait(); return new Set(playlists.find(x => x.id === id)?.items || []); },
    async addToPlaylist(id, videoId) { await wait(80); playlists.find(x => x.id === id)?.items.add(videoId); },
  });
}
