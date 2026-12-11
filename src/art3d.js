// 3D art (Microsoft Fluent Emoji 3D, MIT licence: src/assets/3d/LICENSE-fluentui-emoji.txt).
// Midnight Studio theme (10 Dec 2026): every section has one object that lives
// in it, shown in the sidebar, the page heading, card labels and KPI tiles.
const req = require.context('./assets/3d', false, /\.png$/);
export const ART = Object.fromEntries(req.keys().map(k => [k.replace(/^\.\/|\.png$/g, ''), req(k)]));

// One object per section (sidebar and page heading)
export const SECTION_ART = {
  dashboard: 'house', orders: 'package', walk: 'dove', pipeline: 'chart_increasing', clients: 'briefcase',
  finance: 'money_bag', ventures: 'rocket', todos: 'memo', habits: 'seedling', focus: 'hourglass_not_done',
  studies: 'books', schedule: 'spiral_calendar', goals: 'bullseye', jaxon: 'robot',
};
export const artOf = id => ART[SECTION_ART[id]] || null;

// Card labels and KPI tiles: the first rule whose words appear in the label wins
const RULES = [
  [/xp ledger|level|xp from|xp\b/, 'glowing_star'],
  [/done today|finish at least|minimum|completed/, 'check_mark_button'],
  [/expense|spent|kept per/, 'coin'],
  [/transaction/, 'card_index_dividers'],
  [/next move|next step/, 'compass'],
  [/schedule|coming up|today ·|timetable/, 'spiral_calendar'],
  [/money|cash|spend|income|revenue|profit|cut today/, 'money_bag'],
  [/habit/, 'seedling'],
  [/focus|studied|time studied/, 'hourglass_not_done'],
  [/tide/, 'water_wave'],
  [/word|scripture|bible/, 'open_book'],
  [/daily check|checked/, 'check_mark_button'],
  [/\blog\b|journal|notes/, 'notebook'],
  [/balance/, 'balance_scale'],
  [/coursework|exam|course/, 'graduation_cap'],
  [/sprint|deadline|due/, 'alarm_clock'],
  [/topic|syllab|studies|study/, 'books'],
  [/goal|target/, 'bullseye'],
  [/order|deliver/, 'package'],
  [/client|retainer|people/, 'briefcase'],
  [/pipeline|lead|sales|outreach/, 'chart_increasing'],
  [/venture|launch|open moves/, 'rocket'],
  [/service|running cost|bill/, 'gear'],
  [/link/, 'pushpin'],
  [/debt|owe/, 'key'],
  [/budget|coin|transaction/, 'coin'],
  [/task|todo/, 'memo'],
  [/streak/, 'fire'],
  [/attention|alert|urgent/, 'bell'],
  [/backup|security|key/, 'shield'],
  [/week|month|yesterday|today/, 'calendar'],
  [/reached|done|completed|won/, 'trophy'],
  [/idea|tip/, 'light_bulb'],
];
export const artForLabel = text => {
  const t = String(text || '').toLowerCase();
  const hit = RULES.find(([re]) => re.test(t));
  return hit ? ART[hit[1]] : null;
};

// Card labels and tiles are written in hundreds of places; rather than touch each one,
// this dresses them as they appear. It only adds a decorative <img aria-hidden>.
const TARGETS = [
  ['.card-label', 'art3d-label'],
  ['.vx-sec-head > span:first-child', 'art3d-label'],
  ['.fin-tile > span:first-child', 'art3d-tile'],
];
function dress(root) {
  TARGETS.forEach(([sel, cls]) => root.querySelectorAll(sel).forEach(el => {
    const text = el.textContent;
    if (el.dataset.art3d === text) return;
    const host = cls === 'art3d-tile' ? el.parentElement : el;
    host.querySelector(':scope > img.' + cls)?.remove();
    el.dataset.art3d = text;
    const src = artForLabel(text);
    if (!src) return;
    const img = document.createElement('img');
    img.src = src; img.alt = ''; img.className = cls; img.setAttribute('aria-hidden', 'true'); img.draggable = false;
    host.prepend(img);
  }));
  // Home stats: habits, tasks, focused, urgent
  root.querySelectorAll('.home-stats > div').forEach(el => {
    if (el.querySelector(':scope > img.art3d-stat')) return;
    const word = el.lastElementChild?.textContent || '';
    const src = ART[{ habits: 'seedling', tasks: 'memo', focused: 'hourglass_not_done', urgent: 'fire' }[word.trim().toLowerCase()]];
    if (!src) return;
    const img = document.createElement('img');
    img.src = src; img.alt = ''; img.className = 'art3d-stat'; img.setAttribute('aria-hidden', 'true'); img.draggable = false;
    el.prepend(img);
  });
}
export function startArt3d() {
  let queued = false;
  const run = () => { queued = false; const app = document.querySelector('.app'); if (app) dress(app); };
  const obs = new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  run();
  return () => obs.disconnect();
}
