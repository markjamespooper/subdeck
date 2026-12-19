// Icons, default categories, category suggestions and video classification.

export const ICONS = {
  tech: 'M4 5h16v11H4z M8 20h8 M12 16v4',
  fin: 'M12 2v20 M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  learn: 'M2 8l10-4 10 4-10 4z M6 10v5c0 2 3 3 6 3s6-1 6-3v-5',
  music: 'M9 18V5l12-2v13 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  game: 'M6 11h4 M8 9v4 M15 12h.01 M18 10h.01 M17.3 5H6.7a4 4 0 0 0-4 3.6L2 15a3 3 0 0 0 5.2 2l1.6-2h6.4l1.6 2A3 3 0 0 0 22 15l-.7-6.4A4 4 0 0 0 17.3 5z',
  food: 'M3 11h18 M5 11a7 7 0 0 0 14 0 M12 4v3 M8 5v2 M16 5v2',
  news: 'M4 4h13v16H6a2 2 0 0 1-2-2z M17 8h3v10a2 2 0 0 1-2 2 M8 8h5 M8 12h5 M8 16h3',
  fit: 'M6 7v10 M18 7v10 M3 10v4 M21 10v4 M6 12h12',
  comedy: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 14s1.5 2 4 2 4-2 4-2 M9 9h.01 M15 9h.01',
  travel: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M3 12h18 M12 3a14 14 0 0 1 0 18 M12 3a14 14 0 0 0 0 18',
  diy: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  film: 'M4 4h16v16H4z M8 4v16 M16 4v16 M4 9h4 M4 15h4 M16 9h4 M16 15h4',
  car: 'M5 17h14 M3 17v-4l2-5h14l2 5v4 M7 17v2 M17 17v2 M7 13h.01 M17 13h.01',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-6h4v6',
  ball: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7l4 3-1.5 5h-5L8 10z M12 3v4 M16 10l4.5-1.5 M14.5 15l2.5 4 M9.5 15L7 19 M8 10L3.5 8.5',
  art: 'M12 21a9 9 0 1 1 9-9c0 2.5-2 3-3.5 3H16a2 2 0 0 0-1.5 3.3A1.8 1.8 0 0 1 12 21z M7.5 11h.01 M10 7h.01 M15 7.5h.01',
  science: 'M9 3h6 M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3 M7 15h10',
  kids: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  heart: 'M12 20s-7-4.4-9-9a4.5 4.5 0 0 1 9-3 4.5 4.5 0 0 1 9 3c-2 4.6-9 9-9 9z',
  pets: 'M12 20c-3 0-6-1.5-6-4 0-2 2.5-5 6-5s6 3 6 5c0 2.5-3 4-6 4z M5 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M19 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M9 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M15 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  book: 'M4 5a2 2 0 0 1 2-2h14v15H6a2 2 0 0 0-2 2z M4 20a2 2 0 0 0 2 2h14v-4',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3',
  camera: 'M4 7h3l2-3h6l2 3h3v13H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  leaf: 'M5 21c0-9 5-15 15-16-1 10-7 15-15 16z M5 21l7-7',
  work: 'M3 7h18v13H3z M8 7V4h8v3 M3 12h18',
  code: 'M8 7l-5 5 5 5 M16 7l5 5-5 5 M14 4l-4 16',
  rocket: 'M12 2c3 2.5 5 6 5 10.5L15 17H9l-2-4.5C7 8 9 4.5 12 2z M12 10a1.5 1.5 0 1 0 0-.01 M9 15l-3 2 .5-4 M15 15l3 2-.5-4 M10.5 19.5L12 22l1.5-2.5',
  robot: 'M5 8h14v11H5z M12 8V4.5 M12 3.5h.01 M9.5 12.5h.01 M14.5 12.5h.01 M9 16h6 M3 12v3 M21 12v3',
  bible: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v18H6.5A1.5 1.5 0 0 1 5 19.5z M12 7v8 M9 10h6',
  brain: 'M12 5v14 M12 5a3 3 0 0 0-5.5 1.5A3 3 0 0 0 4 11a3 3 0 0 0 1.5 4A3 3 0 0 0 9 19.5a3 3 0 0 0 3-.5 M12 5a3 3 0 0 1 5.5 1.5A3 3 0 0 1 20 11a3 3 0 0 1-1.5 4 3 3 0 0 1-3.5 4.5 3 3 0 0 1-3-.5 M8 10a2 2 0 0 1 2 2 M16 10a2 2 0 0 0-2 2',
  circuit: 'M7 7h10v10H7z M10 10h4v4h-4z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4',
  computer: 'M5 5h14v10H5z M3 19h18l-2-4H5z M10 17h4',
};

// Interface-only icons (not offered in the category picker).
export const UI = {
  plus: 'M12 5v14 M5 12h14',
  all: 'M4 6h16 M4 12h16 M4 18h16',
  inbox: 'M3 13h5l2 3h4l2-3h5 M5 5h14l2 8v6H3v-6z',
  sync: 'M21 12a9 9 0 0 1-15.5 6.2L3 16 M3 12a9 9 0 0 1 15.5-6.2L21 8 M21 3v5h-5 M3 21v-5h5',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4',
  chevron: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12 M18 6L6 18',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M16 3.5a4 4 0 0 1 0 7.5 M22 21a7 7 0 0 0-4-6.3',
  logout: 'M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h10',
  playlist: 'M3 6h12 M3 12h12 M3 18h8 M18 14v6 M15 17h6',
  logo: 'M4 6h16 M4 12h10 M4 18h6 M17 15l3 3-3 3',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6',
  check: 'M5 12l5 5 9-10',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  right: 'M9 6l6 6-6 6',
  gauge: 'M4 16a8 8 0 1 1 16 0 M12 16l4-5 M4 16h2 M18 16h2',
  up: 'M6 15l6-6 6 6',
  grip: 'M9 6h.01 M9 12h.01 M9 18h.01 M15 6h.01 M15 12h.01 M15 18h.01',
};

export const DEFAULT_CATS = [
  { id: 'tech', name: 'Tech & Gadgets', icon: 'tech' },
  { id: 'fin', name: 'Money & Finance', icon: 'fin' },
  { id: 'learn', name: 'Learning & Science', icon: 'learn' },
  { id: 'music', name: 'Music', icon: 'music' },
  { id: 'game', name: 'Gaming', icon: 'game' },
  { id: 'food', name: 'Food & Cooking', icon: 'food' },
  { id: 'news', name: 'News & Commentary', icon: 'news' },
  { id: 'fit', name: 'Fitness & Health', icon: 'fit' },
  { id: 'comedy', name: 'Comedy', icon: 'comedy' },
  { id: 'travel', name: 'Travel & Places', icon: 'travel' },
  { id: 'diy', name: 'DIY & Making', icon: 'diy' },
];

// Suggestion rules: YouTube topic tags (Wikipedia page names) first, then words in the channel's name and description.
const RULES = [
  ['tech', /Technology|Computer|Electronics/i, /\b(tech|gadgets?|unbox\w*|laptops?|smartphones?|software|coding|programming|developer|pc build\w*|android|iphone)\b/i],
  ['fin', /Business|Finance/i, /\b(financ\w*|money|invest\w*|stocks?|crypto|budget\w*|wealth|economics?|trading|real estate|personal finance)\b/i],
  ['learn', /Knowledge|Science/i, /\b(learn\w*|science|educat\w*|history|explain\w*|physics|math\w*|tutorials?|lectures?|documentar\w*|university)\b/i],
  ['music', /music|Jazz|Reggae|Soul|Rhythm_and_blues|Country|Hip_hop/i, /\b(music|songs?|guitar|piano|band|records|beats|dj|singer|vevo|lyrics)\b/i],
  ['game', /game|Gaming/i, /\b(gaming|gamer|gameplay|let'?s play|esports|minecraft|fortnite|playstation|xbox|nintendo|speedrun\w*)\b/i],
  ['food', /Food/i, /\b(food|cook\w*|recipes?|kitchen|chef|baking|bbq|braai|grill\w*)\b/i],
  ['news', /Politics|Society|News/i, /\b(news|politic\w*|podcast|commentary|debate|daily show|journalis\w*|current affairs)\b/i],
  ['fit', /Health|Physical_fitness|Sport|football|Basketball|Boxing|Mixed_martial|Cricket|Rugby|Tennis|Golf|Motorsport/i, /\b(fitness|workouts?|gym|health|yoga|running|nutrition|sports?|training|athlete)\b/i],
  ['comedy', /Humour/i, /\b(comedy|funny|sketch\w*|pranks?|stand-?up|laugh\w*|comedian)\b/i],
  ['travel', /Tourism/i, /\b(travel\w*|tours?|trips?|explor\w*|adventures?|van ?life|backpack\w*)\b/i],
  ['diy', /Hobby/i, /\b(diy|woodwork\w*|maker|crafts?|repairs?|garden\w*|restor\w*|workshop|how to fix)\b/i],
];

export function suggest(channel, catIds) {
  const have = new Set(catIds);
  const topics = (channel.topics || []).join(' ');
  const text = `${channel.title || ''} ${channel.desc || ''}`;
  const byTopic = RULES.filter(([id, t]) => have.has(id) && t.test(topics)).map(r => r[0]);
  if (byTopic.length) return byTopic.slice(0, 2);
  return RULES.filter(([id, , k]) => have.has(id) && k.test(text)).map(r => r[0]).slice(0, 2);
}

// Length bands: Short under 4 min, Medium 4–35 min, Long over 35 min.
export const SHORT_MAX = 4 * 60;
export const LONG_MIN = 35 * 60;

export function lengthBand(sec) {
  if (!sec) return null; // upcoming or live right now: length unknown
  if (sec < SHORT_MAX) return 'short';
  if (sec <= LONG_MIN) return 'medium';
  return 'long';
}

export function parseDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

export function fmtDuration(sec) {
  if (!sec) return 'LIVE';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function fmtAge(iso) {
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))}m ago`;
  if (d < 86400) return `${Math.round(d / 3600)}h ago`;
  if (d < 86400 * 30) return `${Math.round(d / 86400)}d ago`;
  if (d < 86400 * 365) return `${Math.round(d / (86400 * 30))}mo ago`;
  return `${Math.round(d / (86400 * 365))}y ago`;
}
