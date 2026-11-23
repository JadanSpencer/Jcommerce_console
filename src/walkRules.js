// ─── THE WALK: data and rules ────────────────────────────────────────────────
// Time with God first: the Word read, prayer (seeking the Holy Spirit), the
// fruit of the Spirit practised (Galatians 5:22-23) and the day's battles with
// vices. The tree on Home and in Walk grows from this and from the work
// (outreach, habits), and withers when they stop. Scripture is the King James
// Version (public domain). Nothing here reads or writes Firestore.

export const BOOKS = [
  ['GEN', 'Genesis', 50], ['EXO', 'Exodus', 40], ['LEV', 'Leviticus', 27], ['NUM', 'Numbers', 36], ['DEU', 'Deuteronomy', 34],
  ['JOS', 'Joshua', 24], ['JDG', 'Judges', 21], ['RUT', 'Ruth', 4], ['1SA', '1 Samuel', 31], ['2SA', '2 Samuel', 24],
  ['1KI', '1 Kings', 22], ['2KI', '2 Kings', 25], ['1CH', '1 Chronicles', 29], ['2CH', '2 Chronicles', 36], ['EZR', 'Ezra', 10],
  ['NEH', 'Nehemiah', 13], ['EST', 'Esther', 10], ['JOB', 'Job', 42], ['PSA', 'Psalms', 150], ['PRO', 'Proverbs', 31],
  ['ECC', 'Ecclesiastes', 12], ['SNG', 'Song of Solomon', 8], ['ISA', 'Isaiah', 66], ['JER', 'Jeremiah', 52], ['LAM', 'Lamentations', 5],
  ['EZK', 'Ezekiel', 48], ['DAN', 'Daniel', 12], ['HOS', 'Hosea', 14], ['JOL', 'Joel', 3], ['AMO', 'Amos', 9],
  ['OBA', 'Obadiah', 1], ['JON', 'Jonah', 4], ['MIC', 'Micah', 7], ['NAM', 'Nahum', 3], ['HAB', 'Habakkuk', 3],
  ['ZEP', 'Zephaniah', 3], ['HAG', 'Haggai', 2], ['ZEC', 'Zechariah', 14], ['MAL', 'Malachi', 4],
  ['MAT', 'Matthew', 28], ['MRK', 'Mark', 16], ['LUK', 'Luke', 24], ['JHN', 'John', 21], ['ACT', 'Acts', 28],
  ['ROM', 'Romans', 16], ['1CO', '1 Corinthians', 16], ['2CO', '2 Corinthians', 13], ['GAL', 'Galatians', 6], ['EPH', 'Ephesians', 6],
  ['PHP', 'Philippians', 4], ['COL', 'Colossians', 4], ['1TH', '1 Thessalonians', 5], ['2TH', '2 Thessalonians', 3], ['1TI', '1 Timothy', 6],
  ['2TI', '2 Timothy', 4], ['TIT', 'Titus', 3], ['PHM', 'Philemon', 1], ['HEB', 'Hebrews', 13], ['JAS', 'James', 5],
  ['1PE', '1 Peter', 5], ['2PE', '2 Peter', 3], ['1JN', '1 John', 5], ['2JN', '2 John', 1], ['3JN', '3 John', 1],
  ['JUD', 'Jude', 1], ['REV', 'Revelation', 22],
];
export const bookName = code => (BOOKS.find(b => b[0] === code) || [code, code])[1];
export const chapterUrl = (code, ch) => `https://www.bible.com/bible/1/${code}.${ch}.KJV`;
// The chapter after this one, running on into the next book and back to Genesis after Revelation
export function nextChapter({ book, chapter }) {
  const i = Math.max(0, BOOKS.findIndex(b => b[0] === book));
  if (chapter < BOOKS[i][2]) return { book: BOOKS[i][0], chapter: chapter + 1 };
  const n = BOOKS[(i + 1) % BOOKS.length];
  return { book: n[0], chapter: 1 };
}

// The fruit of the Spirit, Galatians 5:22-23 (the KJV word in brackets)
export const FRUIT = [
  { id: 'love', label: 'Love', kjv: 'love', color: '#d64553' },
  { id: 'joy', label: 'Joy', kjv: 'joy', color: '#f2b134' },
  { id: 'peace', label: 'Peace', kjv: 'peace', color: '#6fa8dc' },
  { id: 'patience', label: 'Patience', kjv: 'longsuffering', color: '#9b6bc9' },
  { id: 'kindness', label: 'Kindness', kjv: 'gentleness', color: '#e57fa4' },
  { id: 'goodness', label: 'Goodness', kjv: 'goodness', color: '#f08a3e' },
  { id: 'faithfulness', label: 'Faithfulness', kjv: 'faith', color: '#3f8f6b' },
  { id: 'gentleness', label: 'Gentleness', kjv: 'meekness', color: '#a8c66c' },
  { id: 'selfControl', label: 'Self-control', kjv: 'temperance', color: '#c9a55c' },
];

// [kanji for the scroll, verse, reference]. KJV.
export const VERSES = [
  ['木', 'And he shall be like a tree planted by the rivers of water, that bringeth forth his fruit in his season; his leaf also shall not wither; and whatsoever he doeth shall prosper.', 'Psalm 1:3'],
  ['求', 'But seek ye first the kingdom of God, and his righteousness; and all these things shall be added unto you.', 'Matthew 6:33'],
  ['霊', 'This I say then, Walk in the Spirit, and ye shall not fulfil the lust of the flesh.', 'Galatians 5:16'],
  ['道', 'There hath no temptation taken you but such as is common to man: but God is faithful, who will not suffer you to be tempted above that ye are able; but will with the temptation also make a way to escape, that ye may be able to bear it.', '1 Corinthians 10:13'],
  ['抗', 'Submit yourselves therefore to God. Resist the devil, and he will flee from you.', 'James 4:7'],
  ['朝', "It is of the LORD's mercies that we are not consumed, because his compassions fail not. They are new every morning: great is thy faithfulness.", 'Lamentations 3:22-23'],
  ['光', 'Thy word is a lamp unto my feet, and a light unto my path.', 'Psalm 119:105'],
  ['心', 'Thy word have I hid in mine heart, that I might not sin against thee.', 'Psalm 119:11'],
  ['信', 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.', 'Proverbs 3:5-6'],
  ['祈', 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.', 'Philippians 4:6'],
  ['恵', 'But my God shall supply all your need according to his riches in glory by Christ Jesus.', 'Philippians 4:19'],
  ['翼', 'But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint.', 'Isaiah 40:31'],
  ['力', 'For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind.', '2 Timothy 1:7'],
  ['新', 'And be not conformed to this world: but be ye transformed by the renewing of your mind, that ye may prove what is that good, and acceptable, and perfect, will of God.', 'Romans 12:2'],
  ['枝', 'I am the vine, ye are the branches: He that abideth in me, and I in him, the same bringeth forth much fruit: for without me ye can do nothing.', 'John 15:5'],
  ['慰', 'But the Comforter, which is the Holy Ghost, whom the Father will send in my name, he shall teach you all things, and bring all things to your remembrance, whatsoever I have said unto you.', 'John 14:26'],
  ['助', 'Likewise the Spirit also helpeth our infirmities: for we know not what we should pray for as we ought: but the Spirit itself maketh intercession for us with groanings which cannot be uttered.', 'Romans 8:26'],
  ['守', 'Watch and pray, that ye enter not into temptation: the spirit indeed is willing, but the flesh is weak.', 'Matthew 26:41'],
  ['業', 'Commit thy works unto the LORD, and thy thoughts shall be established.', 'Proverbs 16:3'],
  ['富', 'But thou shalt remember the LORD thy God: for it is he that giveth thee power to get wealth.', 'Deuteronomy 8:18'],
  ['勤', 'The soul of the sluggard desireth, and hath nothing: but the soul of the diligent shall be made fat.', 'Proverbs 13:4'],
  ['励', 'And whatsoever ye do, do it heartily, as to the Lord, and not unto men.', 'Colossians 3:23'],
  ['委', 'Commit thy way unto the LORD; trust also in him; and he shall bring it to pass.', 'Psalm 37:5'],
  ['叩', 'Ask, and it shall be given you; seek, and ye shall find; knock, and it shall be opened unto you.', 'Matthew 7:7'],
  ['恐', 'Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness.', 'Isaiah 41:10'],
  ['望', 'For there is hope of a tree, if it be cut down, that it will sprout again, and that the tender branch thereof will not cease.', 'Job 14:7'],
  ['清', 'Create in me a clean heart, O God; and renew a right spirit within me.', 'Psalm 51:10'],
  ['創', 'Therefore if any man be in Christ, he is a new creature: old things are passed away; behold, all things are become new.', '2 Corinthians 5:17'],
  ['強', 'Finally, my brethren, be strong in the Lord, and in the power of his might.', 'Ephesians 6:10'],
  ['糧', 'Man shall not live by bread alone, but by every word that proceedeth out of the mouth of God.', 'Matthew 4:4'],
  ['牧', 'The LORD is my shepherd; I shall not want.', 'Psalm 23:1'],
  ['善', 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.', 'Romans 8:28'],
  ['福', 'Blessed is the man that trusteth in the LORD, and whose hope the LORD is.', 'Jeremiah 17:7'],
  ['言', 'This book of the law shall not depart out of thy mouth; but thou shalt meditate therein day and night, that thou mayest observe to do according to all that is written therein: for then thou shalt make thy way prosperous, and then thou shalt have good success.', 'Joshua 1:8'],
];
export const verseOf = dateStr => VERSES[Math.floor(new Date(dateStr + 'T12:00:00').getTime() / 864e5) % VERSES.length];

export const PRAYER_PROMPTS = [
  ['Search me, O God, and know my heart: try me, and know my thoughts: and see if there be any wicked way in me, and lead me in the way everlasting.', 'Psalm 139:23-24'],
  ['If ye then, being evil, know how to give good gifts unto your children: how much more shall your heavenly Father give the Holy Spirit to them that ask him?', 'Luke 11:13'],
  ['Create in me a clean heart, O God; and renew a right spirit within me.', 'Psalm 51:10'],
  ['Commit thy works unto the LORD, and thy thoughts shall be established.', 'Proverbs 16:3'],
  ['Watch and pray, that ye enter not into temptation.', 'Matthew 26:41'],
];

// ── Dates (local, as the rest of the console)
const pad = n => String(n).padStart(2, '0');
export const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const plus = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return dstr(d); };
export const isSunday = s => new Date(s + 'T12:00:00').getDay() === 0;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// ── One day's score, 0 to 1. Roots (the Word, prayer) carry most of it.
//   Word read .30 · prayer .25 · fruit up to .10 · battles won .10 (each one lost −.15) · work up to .25
// A day is "watered" at .5 or more: the Word and prayer together are enough on their own.
export function dayScore(w = {}, work = 0) {
  let s = 0;
  if ((w.read || []).length) s += 0.30;
  if (w.prayed) s += 0.25;
  s += Math.min(9, Object.values(w.virtues || {}).filter(Boolean).length) / 9 * 0.10;
  const v = Object.values(w.vices || {});
  const fell = v.filter(x => x === 'fell').length, won = v.filter(x => x === 'resisted').length;
  if (won && !fell) s += 0.10;
  s -= fell * 0.15;
  s += clamp(work) * 0.25;
  return clamp(s);
}

// Work for a day, 0 to 1: outreach against the target (Sunday is a rest from it) and habits kept
export function workOf(date, { leads = [], habits = [], target = 20 }) {
  const sent = leads.filter(l => l.firstContactedOn === date).length;
  const out = isSunday(date) ? 1 : clamp(sent / Math.max(1, target));
  const live = habits.filter(h => {
    const c = h.createdAt?.toDate ? dstr(h.createdAt.toDate()) : '';
    return (!c || c <= date) && !(h.archivedAt && date >= h.archivedAt);
  });
  const hab = live.length ? live.filter(h => h.completions?.[date]).length / live.length : out;
  return 0.6 * out + 0.4 * hab;
}

export const STAGES = [
  { at: 0, name: 'Seed', jp: '種' }, { at: 1, name: 'Sprout', jp: '芽' }, { at: 3, name: 'Seedling', jp: '苗' },
  { at: 7, name: 'Sapling', jp: '若木' }, { at: 14, name: 'Young tree', jp: '木' }, { at: 30, name: 'Tree', jp: '樹' },
  { at: 60, name: 'Fruitful tree', jp: '実' }, { at: 100, name: 'Cedar', jp: '杉' },
];

// The tree's life from the start day to today.
//   Each watered day adds a ring of growth; each dry day takes one away.
//   Seven dry days in a row and it stands dead; fourteen and it is cut down to a stump.
//   One watered day on a stump and it sprouts again (Job 14:7).
export function treeOf({ walk = [], start, todayStr, workFor }) {
  const byDate = Object.fromEntries(walk.map(w => [w.date, w]));
  const begin = start || todayStr;
  let growth = 0, dry = 0, stump = false, streak = 0, best = 0, felled = 0;
  const days = [];
  for (let d = begin; d < todayStr && days.length < 800; d = plus(d, 1)) {
    const s = dayScore(byDate[d], workFor(d));
    days.push({ date: d, score: s });
    if (s >= 0.5) { growth += 1; dry = 0; stump = false; streak += 1; best = Math.max(best, streak); }
    else { growth = Math.max(0, growth - 1); dry += 1; streak = 0; if (dry >= 14 && !stump && growth >= 0) { stump = true; growth = 0; felled += 1; } }
  }
  const todayScore = dayScore(byDate[todayStr], workFor(todayStr));
  const wateredToday = todayScore >= 0.5;
  const eff = growth + (wateredToday ? 1 : 0);
  if (wateredToday) { streak += 1; if (stump) stump = false; }
  const last = [...days.slice(-6).map(x => x.score), todayScore];
  const health = last.length ? last.reduce((a, b) => a + b, 0) / last.length : 0;
  const dead = !stump && !wateredToday && dry >= 7;
  let stage = 0;
  STAGES.forEach((st, i) => { if (eff >= st.at) stage = i; });
  if (stump) stage = 0;
  const w = byDate[todayStr] || {};
  return {
    growth: eff, stage, stageName: stump ? 'Stump' : STAGES[stage].name, stageJp: stump ? '株' : STAGES[stage].jp,
    health: dead ? 0 : health, dead, stump, dry: wateredToday ? 0 : dry, streak, best: Math.max(best, streak), felled,
    todayScore, wateredToday, fruit: FRUIT.filter(f => w.virtues?.[f.id]), fellToday: Object.values(w.vices || {}).filter(x => x === 'fell').length,
    word: (w.read || []).length > 0, prayed: !!w.prayed,
    days: [...days, { date: todayStr, score: todayScore }].slice(-21), next: STAGES[stage + 1] || null,
  };
}

// XP for the walk, from the start day.
//   +15 the Word read (+5 each extra chapter, up to 3) · +10 prayed · +3 each fruit · +5 each battle won · −20 each battle lost
//   A past day with no Word costs 15 and with no prayer 10.
export function walkXP({ walk = [], since, todayStr }) {
  if (!since) return { plus: 0, minus: 0 };
  let p = 0, m = 0;
  const byDate = Object.fromEntries(walk.map(w => [w.date, w]));
  walk.filter(w => (w.date || '') >= since && w.date <= todayStr).forEach(w => {
    const n = (w.read || []).length;
    if (n) p += 15 + Math.min(3, n - 1) * 5;
    if (w.prayed) p += 10;
    p += Object.values(w.virtues || {}).filter(Boolean).length * 3;
    Object.values(w.vices || {}).forEach(v => { if (v === 'resisted') p += 5; if (v === 'fell') m += 20; });
  });
  for (let d = since; d < todayStr; d = plus(d, 1)) {
    const w = byDate[d] || {};
    if (!(w.read || []).length) m += 15;
    if (!w.prayed) m += 10;
  }
  return { plus: p, minus: m };
}

// Clean days in a row for one vice (up to yesterday, plus today if already won)
export function cleanRun(walk, viceId, todayStr, since) {
  const byDate = Object.fromEntries(walk.map(w => [w.date, w]));
  let n = 0;
  if (byDate[todayStr]?.vices?.[viceId] === 'resisted') n++;
  if (byDate[todayStr]?.vices?.[viceId] === 'fell') return 0;
  for (let d = plus(todayStr, -1); d >= (since || todayStr); d = plus(d, -1)) {
    const v = byDate[d]?.vices?.[viceId];
    if (v === 'fell') break;
    n++;
  }
  return n;
}
