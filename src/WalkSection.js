// ─── WALK: time with God, and the tree ───────────────────────────────────────
// One document per day in `walk` (id walk-YYYY-MM-DD), and settings/walkSetup
// for the reading plan and the vices being fought. Rules live in walkRules.js.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import './Walk.css';
import { BookOpen, Flame, Cherry, Shield, Hammer, Droplets } from 'lucide-react';
import { BOOKS, FRUIT, PRAYER_PROMPTS, bookName, chapterUrl, nextChapter, verseOf, treeOf, workOf, cleanRun, isSunday } from './walkRules';
import { HERE } from './platformText';

// ── The tree ────────────────────────────────────────────────────────────────
// A cut-away garden: sky above, the tree, the ground line, and under it the
// soil with the roots and a stream ("planted by the rivers of water", Psalm 1:3).
// Left roots light up gold when the Word was read today, right roots light up
// when you prayed; the stream runs when the tree is watered.
function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb = a => `rgb(${a.map(v => Math.round(Math.min(255, Math.max(0, v)))).join(',')})`;
const mixA = (a, b, t) => { const k = Math.min(1, Math.max(0, t)); return a.map((v, i) => v + (b[i] - v) * k); };
const mix = (a, b, t) => rgb(mixA(hex(a), hex(b), t));
const leafA = h => (h >= 0.66 ? mixA(hex('#6aa84f'), hex('#3f8a4c'), (h - 0.66) / 0.34) : h >= 0.33 ? mixA(hex('#c9a227'), hex('#6aa84f'), (h - 0.33) / 0.33) : mixA(hex('#8a5a2b'), hex('#c9a227'), h / 0.33));
const leafColor = h => rgb(leafA(h));
const shade = (a, f) => rgb(a.map(v => v * f));

// A tapered, slightly curved limb (branch or root) as one filled path
function limb(x1, y1, x2, y2, w1, w2, bend) {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1;
  const cx = mx - dy / L * bend, cy = my + dx / L * bend, N = 8, a = [], b = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = 1 - t;
    const qx = u * u * x1 + 2 * u * t * cx + t * t * x2, qy = u * u * y1 + 2 * u * t * cy + t * t * y2;
    const tx = 2 * u * (cx - x1) + 2 * t * (x2 - cx), ty = 2 * u * (cy - y1) + 2 * t * (y2 - cy), tl = Math.hypot(tx, ty) || 1;
    const w = (w1 + (w2 - w1) * t) / 2, nx = -ty / tl * w, ny = tx / tl * w;
    a.push(`${(qx + nx).toFixed(1)} ${(qy + ny).toFixed(1)}`); b.unshift(`${(qx - nx).toFixed(1)} ${(qy - ny).toFixed(1)}`);
  }
  return `M${a.join(' L')} L${b.join(' L')} Z`;
}

const GROUND = 300;
// Branches keep their shape as the tree grows: each one's angles come from its own place in the tree
function branches(stage) {
  const depth = [0, 0, 2, 3, 4, 5, 6, 7][stage], size = [0, 0.3, 0.45, 0.6, 0.72, 0.8, 0.85, 0.88][stage];
  const segs = [], tips = [];
  const br = (x, y, ang, len, w, d, id) => {
    const x2 = x + Math.cos(ang) * len, y2 = y - Math.sin(ang) * len, w2 = d >= depth ? w * 0.45 : w * 0.66;
    segs.push({ x, y, x2, y2, w, w2, bend: (rng(id + 3)() - 0.5) * len * 0.18 });
    if (d >= depth) { tips.push({ x: x2, y: y2, id }); return; }
    const r = rng(id), n = d < 1 ? 2 : r() < 0.35 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const sp = 0.42 + r() * 0.25;
      const a = ang + (n === 2 ? (i ? -sp : sp) : (i - 1) * sp * 1.15) + (r() - 0.5) * 0.22;
      br(x2, y2, a, len * (0.7 + r() * 0.1), w2, d + 1, id * 3 + i + 1);
    }
  };
  if (stage >= 2) br(180, GROUND, Math.PI / 2 + 0.03, 92 * size, 24 * size, 0, 1);
  return { segs, tips };
}
// Roots spread under the ground; they deepen with the tree (and survive as a stump)
function rootsOf(stage) {
  const depth = [0, 1, 2, 2, 3, 3, 4, 4][stage], len = 20 + stage * 6.5, wid = 4 + stage * 1.5;
  const mains = stage <= 1 ? [0] : stage === 2 ? [-0.75, 0, 0.75] : [-1.15, -0.55, 0, 0.55, 1.15];
  const out = [];
  const rt = (x, y, ang, l, w, d, id, side) => {
    const x2 = x + Math.cos(ang) * l, y2 = y + Math.sin(ang) * l;
    out.push({ d: limb(x, y, x2, y2, w, w * 0.6, (rng(id)() - 0.5) * l * 0.3), side, w });
    if (d >= depth) return;
    const r = rng(id * 7 + 1);
    [-1, 1].forEach((s, i) => rt(x2, y2, ang + s * (0.35 + r() * 0.3), l * (0.62 + r() * 0.12), w * 0.6, d + 1, id * 3 + i + 1, side));
  };
  mains.forEach((m, i) => rt(180 + m * 8, GROUND + 2, Math.PI / 2 + m, len * (m === 0 ? 0.85 : 1), wid * (m === 0 ? 1.1 : 0.9), 0, 11 + i * 17, m < 0 ? -1 : m > 0 ? 1 : 0));
  return out;
}

export function FaithTree({ t, size = 360 }) {
  const { segs, tips } = useMemo(() => branches(t.stage), [t.stage]);
  const roots = useMemo(() => rootsOf(t.stump ? Math.max(3, t.stage) : t.stage), [t.stage, t.stump]);
  const h = t.health || 0, dead = t.dead, wet = t.wateredToday && !dead;
  const uid = useMemo(() => `ft${Math.round(Math.random() * 1e9)}`, []);
  const bark = dead ? '#7d7873' : '#5b3a22', barkHi = dead ? '#9a958f' : '#7a5232';
  const rootBase = dead ? '#5f5a55' : '#6b4423';
  const rootCol = side => {
    const lit = side < 0 ? (t.word ? '#e9c46a' : null) : side > 0 ? (t.prayed ? '#a9d6ff' : null) : (t.word && t.prayed ? '#f3dfa0' : t.word ? '#e9c46a' : t.prayed ? '#a9d6ff' : null);
    return lit && !dead ? mix(rootBase, lit, 0.7) : rootBase;
  };
  // Canopy: leafy clusters at the branch tips, fuller when healthy
  const clusters = [];
  if (!dead && !t.stump && t.stage >= 2) {
    const cover = Math.min(1, h * 1.35 + 0.05), R = 9 + t.stage * 1.7, base = leafA(Math.min(1, h + 0.05));
    tips.forEach(tp => { const r = rng(tp.id + 7); if (r() > cover) return;
      for (let k = 0; k < 3; k++) clusters.push({ x: tp.x + (r() - 0.5) * R * 1.3, y: tp.y + (r() - 0.65) * R, r: R * (0.65 + r() * 0.45), c: base, j: r() }); });
    // Fill the crown: leaves along the inner, thinner branches too
    const trunkW = segs[0]?.w || 1;
    segs.forEach((sg, i) => { if (i === 0 || sg.w > trunkW * 0.5) return; const r = rng(i + 50); if (r() > cover * 0.9) return;
      clusters.push({ x: sg.x2 + (r() - 0.5) * R, y: sg.y2 - r() * R * 0.5, r: R * (0.8 + r() * 0.5), c: base, j: r() }); });
    clusters.sort((a, b) => b.y - a.y);
  }
  // Keep a grown tree inside the frame
  let fit = 1;
  if (t.stage >= 2 && !t.stump) {
    const pad = 9 + t.stage * 1.7;
    const xs = tips.map(p => p.x), ys = tips.map(p => p.y);
    const spread = Math.max(180 - Math.min(...xs), Math.max(...xs) - 180) + pad, height = GROUND - Math.min(...ys) + pad;
    fit = Math.min(1, 165 / spread, (GROUND - 16) / height);
  }
  const fallen = [];
  if (t.stage >= 2 && h < 0.6 && !t.stump) { const r = rng(99); const n = Math.round((0.6 - h) * 36); for (let k = 0; k < n; k++) fallen.push({ x: 70 + r() * 230, y: GROUND - 1 + r() * 4, rot: r() * 180, c: leafColor(r() * 0.4) }); }
  const fruitAt = (t.fruit || []).map((f, i) => ({ f, tp: tips[(i * 7 + 3) % Math.max(1, tips.length)] })).filter(x => x.tp && !dead && !t.stump && t.stage >= 3);
  const grass = mix(dead ? '#6d6a5c' : '#3f7d3a', '#7cae4f', dead ? 0 : h);
  const skyTop = wet ? '#1b3550' : dead ? '#1c1f24' : '#141c27', skyLow = wet ? '#d9a865' : dead ? '#3a3a38' : '#33475a';
  return (
    <svg className={`ft ${dead ? 'ft-dead' : ''} ${wet ? 'ft-wet' : ''}`} viewBox="0 0 360 440" width={size} height={size * 440 / 360} role="img" aria-label={`Your tree: ${t.stageName || 'Seed'}${dead ? ', dead' : ''}`}>
      <defs>
        <clipPath id={`${uid}c`}><rect width="360" height="440" rx="22"/></clipPath>
        <linearGradient id={`${uid}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={skyTop}/><stop offset=".72" stopColor={mix(skyTop, skyLow, .55)}/><stop offset="1" stopColor={skyLow}/></linearGradient>
        <linearGradient id={`${uid}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b2818"/><stop offset="1" stopColor="#1c120a"/></linearGradient>
        <linearGradient id={`${uid}w`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={wet ? '#5fb3d9' : dead ? '#4a4038' : '#2f5f78'}/><stop offset="1" stopColor={wet ? '#1f5f86' : dead ? '#2f261e' : '#173446'}/></linearGradient>
        <radialGradient id={`${uid}l`}><stop offset="0" stopColor="#fff3c4" stopOpacity=".55"/><stop offset="1" stopColor="#fff3c4" stopOpacity="0"/></radialGradient>
        <linearGradient id={`${uid}b`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor={shade(hex(bark), .8)}/><stop offset=".45" stopColor={barkHi}/><stop offset="1" stopColor={shade(hex(bark), .7)}/></linearGradient>
      </defs>
      <g clipPath={`url(#${uid}c)`}>
        {/* Sky, light, ground */}
        <rect width="360" height={GROUND} fill={`url(#${uid}s)`}/>
        {wet && <><circle cx="292" cy="74" r="70" fill={`url(#${uid}l)`}/><circle cx="292" cy="74" r="20" fill="#f7dc94"/></>}
        {!wet && !dead && [[40, 40], [90, 80], [150, 30], [250, 60], [320, 110], [210, 120]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.3" fill="#e8eef5" opacity=".6"/>)}
        <rect y={GROUND} width="360" height={440 - GROUND} fill={`url(#${uid}g)`}/>
        <path d={`M0 ${GROUND + 46} Q 90 ${GROUND + 38} 180 ${GROUND + 50} T 360 ${GROUND + 44}`} stroke="rgba(0,0,0,.25)" strokeWidth="2" fill="none"/>
        <path d={`M0 ${GROUND + 96} Q 120 ${GROUND + 88} 220 ${GROUND + 100} T 360 ${GROUND + 92}`} stroke="rgba(0,0,0,.22)" strokeWidth="2" fill="none"/>
        {[[40, 338], [300, 360], [250, 410], [95, 400], [330, 318]].map(([x, y], i) => <ellipse key={i} cx={x} cy={y} rx="5" ry="3" fill="rgba(255,255,255,.07)"/>)}
        {/* The stream the roots reach for */}
        <path d={`M0 ${GROUND} L0 ${GROUND + 62} Q 36 ${GROUND + 72} 70 ${GROUND + 50} Q 86 ${GROUND + 30} 84 ${GROUND} Z`} fill={`url(#${uid}w)`}/>
        {!dead && <g className="ft-flow" stroke="rgba(220,240,255,.55)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeDasharray="6 9"><path d={`M6 ${GROUND + 14} Q 40 ${GROUND + 20} 76 ${GROUND + 12}`}/><path d={`M4 ${GROUND + 34} Q 36 ${GROUND + 44} 66 ${GROUND + 32}`}/></g>}
        {/* Roots */}
        <g>{roots.map((r, i) => <path key={i} d={r.d} fill={rootCol(r.side)}/>)}</g>
        {/* Ground line and grass */}
        <rect y={GROUND - 3} width="360" height="7" fill={grass}/>
        {Array.from({ length: 26 }, (_, i) => { const r = rng(i + 400); const x = i * 14 + r() * 8; return <path key={i} d={`M${x} ${GROUND - 1} q ${(r() - .5) * 4} -${5 + r() * 6} ${(r() - .5) * 6} -${7 + r() * 7}`} stroke={grass} strokeWidth="1.6" fill="none" strokeLinecap="round"/>; })}
        {dead && <path d={`M120 ${GROUND + 6} l8 10 -6 8 9 12 M230 ${GROUND + 4} l-7 9 8 9 -5 11`} stroke="#120c07" strokeWidth="2" fill="none"/>}
        {/* The tree */}
        {t.stump ? (
          <g>
            <path d={`M150 ${GROUND + 2} L156 ${GROUND - 40} Q180 ${GROUND - 50} 204 ${GROUND - 40} L210 ${GROUND + 2} Z`} fill={`url(#${uid}b)`}/>
            <ellipse cx="180" cy={GROUND - 40} rx="24" ry="7" fill="#c49a64"/>
            {[16, 10, 5].map(r => <ellipse key={r} cx="180" cy={GROUND - 40} rx={r} ry={r * 0.29} fill="none" stroke="#8a6a42" strokeWidth="1.2"/>)}
            {t.wateredToday && <g><path d={`M188 ${GROUND - 42} q3 -18 14 -24`} stroke="#5c9e5a" strokeWidth="3" fill="none" strokeLinecap="round"/><ellipse cx="204" cy={GROUND - 68} rx="9" ry="4.5" transform={`rotate(-30 204 ${GROUND - 68})`} fill="#6fb06a"/></g>}
          </g>
        ) : t.stage === 0 ? (
          <g><ellipse cx="180" cy={GROUND + 12} rx="9" ry="6" fill="#a06a35"/>{t.wateredToday && <path d={`M180 ${GROUND + 6} q1 -6 0 -12`} stroke="#6fb06a" strokeWidth="2.5" strokeLinecap="round"/>}</g>
        ) : t.stage === 1 ? (
          <g className="ft-sway"><path d={`M180 ${GROUND} q2 -18 0 -36`} stroke="#5c9e5a" strokeWidth="3.5" fill="none"/>
            <ellipse cx="168" cy={GROUND - 36} rx="13" ry="6" transform={`rotate(-25 168 ${GROUND - 36})`} fill={dead ? '#8a7a5a' : '#5c9e5a'}/>
            <ellipse cx="192" cy={GROUND - 39} rx="13" ry="6" transform={`rotate(25 192 ${GROUND - 39})`} fill={dead ? '#8a7a5a' : '#6fb06a'}/></g>
        ) : (
          <g className="ft-sway"><g transform={`translate(180 ${GROUND}) scale(${fit.toFixed(3)}) translate(-180 -${GROUND})`}>
            {segs.map((s, i) => <path key={i} d={limb(s.x, s.y, s.x2, s.y2, s.w, s.w2, s.bend)} fill={i === 0 ? `url(#${uid}b)` : bark}/>)}
            {segs.map((s, i) => <circle key={`j${i}`} cx={s.x2} cy={s.y2} r={s.w2 / 2} fill={bark}/>)}
            <path d={limb(166, GROUND + 3, 180, GROUND - 26, 10, 2, 0)} fill={bark} opacity=".9"/><path d={limb(194, GROUND + 3, 180, GROUND - 26, 10, 2, 0)} fill={bark} opacity=".9"/>
            {segs[0] && <path d={`M${180 - segs[0].w * 0.15} ${GROUND - 6} q -2 -${segs[0].y - segs[0].y2 > 30 ? 20 : 10} 1 -${segs[0].y - segs[0].y2 > 30 ? 40 : 18}`} stroke="rgba(0,0,0,.25)" strokeWidth="1.4" fill="none"/>}
            {clusters.map((c, i) => <circle key={`d${i}`} cx={c.x + 2} cy={c.y + 3} r={c.r} fill={shade(c.c, 0.68)}/>)}
            {clusters.map((c, i) => <circle key={`m${i}`} cx={c.x} cy={c.y} r={c.r * 0.92} fill={shade(c.c, 0.92 + c.j * 0.12)}/>)}
            {clusters.map((c, i) => <circle key={`h${i}`} cx={c.x - c.r * 0.28} cy={c.y - c.r * 0.32} r={c.r * 0.42} fill={shade(c.c, 1.22)} opacity=".75"/>)}
            {fruitAt.map(({ f, tp }) => <g key={f.id}><title>{f.label}</title>
              <path d={`M${tp.x} ${tp.y} v4`} stroke="#3a2a1a" strokeWidth="1.5"/><ellipse cx={tp.x + 4} cy={tp.y + 2} rx="4" ry="2" fill="#4f8f3f" transform={`rotate(-30 ${tp.x + 4} ${tp.y + 2})`}/>
              <circle cx={tp.x} cy={tp.y + 10} r="7" fill={f.color} stroke="rgba(0,0,0,.3)"/><circle cx={tp.x - 2.2} cy={tp.y + 7.6} r="2.1" fill="#fff" opacity=".55"/></g>)}
          </g></g>
        )}
        {fallen.map((l, i) => <ellipse key={`f${i}`} cx={l.x} cy={l.y} rx="5" ry="2.4" transform={`rotate(${l.rot} ${l.x} ${l.y})`} fill={l.c} opacity=".85"/>)}
      </g>
    </svg>
  );
}

export function treeLine(t) {
  if (t.stump) return t.wateredToday ? 'It sprouts again. "There is hope of a tree, if it be cut down, that it will sprout again" (Job 14:7).' : 'Cut down after 14 dry days. One day in the Word and in prayer and it sprouts again.';
  if (t.dead) return `Dead: ${t.dry} dry days. It is not too late. Water it today.`;
  if (t.dry >= 3) return `Withering: ${t.dry} dry days in a row.`;
  if (!t.wateredToday) return 'Not watered yet today. The Word and prayer together are enough to water it.';
  return t.next ? `Watered today. ${t.next.at - t.growth} more watered day${t.next.at - t.growth === 1 ? '' : 's'} to ${t.next.name.toLowerCase()}.` : 'Watered today. Planted by the rivers of water.';
}

// ── Saving
// Firestore writes to this Mac first (see firebase.js); a refused save is
// reported through the 'jc-save-failed' event, which App shows as a toast.
const failed = what => e => { window.dispatchEvent(new CustomEvent('jc-save-failed', { detail: what })); throw e; };
async function saveDay(walk, date, patch) {
  const existing = walk.find(w => w.date === date);
  await setDoc(doc(db, 'walk', `walk-${date}`), { date, ...patch, ...(existing ? {} : { createdAt: serverTimestamp() }) }, { merge: true })
    .catch(failed('Walk: today'));
}
async function saveSetup(setup, patch) {
  await setDoc(doc(db, 'settings', 'walkSetup'), { key: 'walkSetup', ...patch, ...(setup?.createdAt ? {} : { createdAt: serverTimestamp() }) }, { merge: true })
    .catch(failed('Walk: reading plan and battles'));
}
const quiet = p => { p.catch(() => {}); };

// The study notes: kept on this Mac on every key press (so a crash or quit
// can't lose them), saved to the day a moment after typing stops, on leaving
// the section, and when the day changes. The local copy goes once saved.
const draftKey = date => `jc_walk_word_${date}`;
const readDraft = date => { try { return localStorage.getItem(draftKey(date)); } catch { return null; } };
function useStudyNotes(walk, todayStr) {
  const walkRef = useRef(walk); walkRef.current = walk;
  const [text, setText] = useState(() => readDraft(todayStr));
  const [state, setState] = useState(() => (readDraft(todayStr) !== null ? 'saving' : ''));
  const pending = useRef(null); // { date, text, timer }
  const save = useRef(null);
  save.current = (date, value) => {
    setState('saving');
    const slow = setTimeout(() => setState(s => (s === 'saving' ? 'local' : s)), 4000);
    saveDay(walkRef.current, date, { word: value }).then(() => {
      clearTimeout(slow);
      try { if (localStorage.getItem(draftKey(date)) === value) localStorage.removeItem(draftKey(date)); } catch {}
      setState(s => (s === 'saving' || s === 'local' ? 'saved' : s));
    }, () => { clearTimeout(slow); setState('failed'); });
  };
  const flush = () => {
    const p = pending.current; if (!p) return;
    clearTimeout(p.timer); pending.current = null; save.current(p.date, p.text);
  };
  const change = value => {
    setText(value);
    try { localStorage.setItem(draftKey(todayStr), value); } catch {}
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { date: todayStr, text: value, timer: setTimeout(flush, 1200) };
  };
  // A note left from a crash or quit: send it now
  useEffect(() => { const d = readDraft(todayStr); if (d !== null) save.current(todayStr, d); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // New day: finish the old day's note, then show the new day's
  const day = useRef(todayStr);
  useEffect(() => {
    if (day.current === todayStr) return;
    flush(); day.current = todayStr; setText(readDraft(todayStr)); setState('');
  }, [todayStr]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { text, change, flush, state };
}

export function useTree({ walk, setup, leads, habits, outreachTarget, todayStr }) {
  return useMemo(() => treeOf({ walk, start: setup?.startedOn, todayStr, workFor: d => workOf(d, { leads, habits, target: outreachTarget }) }),
    [walk, setup?.startedOn, leads, habits, outreachTarget, todayStr]);
}

// ── Home card: the tree, the day's verse and today's four roots
export function WalkHome({ walk = [], setup, leads = [], habits = [], outreachTarget = 20, sentToday = 0, todayStr, onNav }) {
  const t = useTree({ walk, setup, leads, habits, outreachTarget, todayStr });
  const w = walk.find(x => x.date === todayStr) || {};
  const [jp, text, ref] = verseOf(todayStr);
  const checks = [
    ['The Word', (w.read || []).length > 0],
    ['Prayer', !!w.prayed],
    ['Fruit', Object.values(w.virtues || {}).some(Boolean)],
    [isSunday(todayStr) ? 'Sabbath rest' : `Outreach ${sentToday}/${outreachTarget}`, isSunday(todayStr) || sentToday >= outreachTarget],
  ];
  return (
    <div className="card walk-home span-12">
      <button className="wh-tree" onClick={() => onNav('walk')} title="Open Walk"><FaithTree t={setup ? t : { ...t, stage: 0, fruit: [] }} size={190}/></button>
      <div className="wh-body">
        <div className="wh-kicker"><span lang="ja">{jp}</span> Today's word</div>
        <blockquote className="wh-verse">{text}<cite>{ref}, KJV</cite></blockquote>
        <div className="wh-state"><b>{setup ? t.stageName : 'Not planted'}</b> · {setup ? treeLine(t) : 'Plant the seed to begin again.'}</div>
        <div className="wh-checks">{checks.map(([l, ok]) => <span key={l} className={ok ? 'on' : ''}>{ok ? '✓' : '○'} {l}</span>)}</div>
        <button className="btn-primary" onClick={() => onNav('walk')}>{setup ? 'Walk with God today' : 'Begin again'}</button>
      </div>
    </div>
  );
}

// ── Today's watering: what fills the day's score, and how far it is from watering the tree
function Watering({ t, w, work }) {
  const v = Object.values(w.vices || {}), fell = v.filter(x => x === 'fell').length, won = v.filter(x => x === 'resisted').length;
  const fruitN = Object.values(w.virtues || {}).filter(Boolean).length;
  const parts = [
    { k: 'The Word', wt: 0.30, got: (w.read || []).length ? 1 : 0, c: '#e9c46a', I: BookOpen },
    { k: 'Prayer', wt: 0.25, got: w.prayed ? 1 : 0, c: '#a9d6ff', I: Flame },
    { k: 'Fruit', wt: 0.10, got: Math.min(9, fruitN) / 9, c: '#e57fa4', I: Cherry },
    { k: 'Battles', wt: 0.10, got: won && !fell ? 1 : 0, c: '#9b6bc9', I: Shield },
    { k: 'Work', wt: 0.25, got: Math.min(1, work), c: '#6aa84f', I: Hammer },
  ];
  const pct = Math.round(t.todayScore * 100);
  return (
    <div className={`card wd-water ${t.wateredToday ? 'on' : ''}`}>
      <div className="ww-top">
        <div className="ww-drop"><Droplets size={22}/></div>
        <div className="ww-txt"><b>{pct}%</b><span>{t.wateredToday ? 'The tree is watered today.' : `${Math.max(1, 50 - pct)}% more waters the tree today.`}{fell ? ` A fall costs ${fell * 15}%.` : ''}</span></div>
      </div>
      <div className="ww-bar">
        {parts.map(p => <div key={p.k} style={{ flex: p.wt }} title={`${p.k}: ${Math.round(p.got * p.wt * 100)} of ${p.wt * 100}`}><i style={{ width: `${p.got * 100}%`, background: p.c }}/></div>)}
        <em style={{ left: '50%' }}/>
      </div>
      <div className="ww-keys">{parts.map(p => <span key={p.k} className={p.got >= 1 ? 'on' : p.got > 0 ? 'some' : ''} style={{ '--c': p.c }}><p.I size={14}/>{p.k}</span>)}</div>
    </div>
  );
}

// ── The Walk section
export function Walk({ walk = [], setup, leads = [], habits = [], outreachTarget = 20, sentToday = 0, todayStr, onFreshStart, onNav }) {
  const t = useTree({ walk, setup, leads, habits, outreachTarget, todayStr });
  const w = walk.find(x => x.date === todayStr) || {};
  const plan = setup?.plan || { book: 'JHN', chapter: 1 };
  const read = w.read || [];
  const vices = setup?.vices || [];
  const notes = useStudyNotes(walk, todayStr);
  const [newVice, setNewVice] = useState('');
  const [firstVices, setFirstVices] = useState('');
  const [firstBook, setFirstBook] = useState('JHN');
  const [busy, setBusy] = useState(false);
  const [editPlan, setEditPlan] = useState(false);
  const [pb, setPb] = useState(plan.book), [pc, setPc] = useState(plan.chapter);
  const [jp, vtext, vref] = verseOf(todayStr);
  const prompt = PRAYER_PROMPTS[Math.floor(new Date(todayStr + 'T12:00:00').getTime() / 864e5) % PRAYER_PROMPTS.length];

  // First time: name the battles, pick where to read, and start fresh (XP back to 0)
  if (!setup) {
    return (
      <div className="section walk">
        <div className="card walk-begin">
          <FaithTree t={{ ...t, stage: 0, health: 0, dead: false, stump: false, fruit: [], wateredToday: false }} size={220}/>
          <div>
            <h2>Begin again</h2>
            <p className="wb-verse">"Therefore if any man be in Christ, he is a new creature: old things are passed away; behold, all things are become new." <cite>2 Corinthians 5:17</cite></p>
            <p>This plants a seed and starts your XP again at 0, from today. Your history stays. The tree grows on the days you are in the Word and in prayer, bears the fruit of the Spirit you practise, and grows with your work. It withers on dry days, dies after seven in a row, and is cut down after fourteen. A stump can still sprout.</p>
            <label className="wb-l">The vices you are fighting, one per line. Only you see these.
              <textarea className="input" rows={4} value={firstVices} onChange={e => setFirstVices(e.target.value)} placeholder={'e.g.\nLaziness\nLust\nAnger'}/></label>
            <label className="wb-l">Start reading at
              <select className="input" value={firstBook} onChange={e => setFirstBook(e.target.value)}>
                {BOOKS.map(b => <option key={b[0]} value={b[0]}>{b[1]}</option>)}
              </select></label>
            <button className="btn-primary" disabled={busy} onClick={async () => {
              setBusy(true);
              const vs = firstVices.split('\n').map(s => s.trim()).filter(Boolean).map((name, i) => ({ id: `v${Date.now().toString(36)}${i}`, name }));
              try {
                if (onFreshStart) await onFreshStart();
                await saveSetup(null, { startedOn: todayStr, plan: { book: firstBook, chapter: 1 }, vices: vs });
              } finally { setBusy(false); }
            }}>Plant the seed and start fresh</button>
          </div>
        </div>
      </div>
    );
  }

  const readNext = () => {
    quiet(saveDay(walk, todayStr, { read: [...read, { book: plan.book, chapter: plan.chapter }] }));
    quiet(saveSetup(setup, { plan: nextChapter(plan) }));
  };
  const setVice = (id, v) => quiet(saveDay(walk, todayStr, { vices: { ...(w.vices || {}), [id]: w.vices?.[id] === v ? null : v } }));
  const lostToday = vices.filter(v => w.vices?.[v.id] === 'fell');

  return (
    <div className="section walk">
      <div className="walk-grid">
        <div className="card walk-tree">
          <FaithTree t={t} size={340}/>
          <div className="wt-name"><span lang="ja">{t.stageJp}</span> {t.stageName}</div>
          <p className="wt-line">{treeLine(t)}</p>
          <div className="wt-stats"><div><b>{t.streak}</b><span>watered in a row</span></div><div><b>{t.best}</b><span>best run</span></div><div><b>{Math.round(t.todayScore * 100)}%</b><span>today</span></div></div>
          <div className="wt-days" title="The last three weeks: a filled day was watered">{t.days.map(d => <i key={d.date} className={d.score >= 0.5 ? 'on' : d.score > 0 ? 'some' : ''} title={`${d.date}: ${Math.round(d.score * 100)}%`}/>)}</div>
          <p className="wt-key">Roots: the Word and prayer. Fruit: the fruit of the Spirit you practise today. Branches: your work, outreach and habits.</p>
        </div>

        <div className="walk-day">
          <Watering t={t} w={w} work={workOf(todayStr, { leads, habits, target: outreachTarget })}/>
          <div className="card wd-verse"><span className="wd-seal" lang="ja">{jp}</span><blockquote>{vtext}<cite>{vref}, KJV</cite></blockquote></div>

          <div className="card wd-block">
            <div className="wd-h"><h3><BookOpen size={18}/> The Word</h3>{read.length > 0 && <span className="wd-ok">✓ {read.map(r => `${bookName(r.book)} ${r.chapter}`).join(', ')}</span>}</div>
            <div className="wd-read">
              <a className="btn-ghost" href={chapterUrl(plan.book, plan.chapter)} target="_blank" rel="noopener noreferrer">Open {bookName(plan.book)} {plan.chapter}</a>
              <button className="btn-primary" onClick={readNext}>{read.length ? `I also read ${bookName(plan.book)} ${plan.chapter}` : `I read ${bookName(plan.book)} ${plan.chapter}`}</button>
              <button className="link-btn" onClick={() => { setPb(plan.book); setPc(plan.chapter); setEditPlan(!editPlan); }}>Change place</button>
            </div>
            {editPlan && <div className="wd-plan">
              <select className="input" value={pb} onChange={e => { setPb(e.target.value); setPc(1); }}>{BOOKS.map(b => <option key={b[0]} value={b[0]}>{b[1]}</option>)}</select>
              <input className="input" type="number" min="1" max={(BOOKS.find(b => b[0] === pb) || [0, 0, 150])[2]} value={pc} onChange={e => setPc(Math.max(1, Number(e.target.value) || 1))}/>
              <button className="btn-ghost" onClick={() => { quiet(saveSetup(setup, { plan: { book: pb, chapter: pc } })); setEditPlan(false); }}>Save</button>
            </div>}
            <textarea className="input wd-word" rows={5} placeholder="Study notes: what did God say to you in it? Verses that stood out, what to obey, what to pray about." value={notes.text ?? (w.word || '')} onChange={e => notes.change(e.target.value)} onBlur={notes.flush}/>
            <div className={`wd-saved ${notes.state}`}>{{ saving: 'Saving…', local: `Kept on ${HERE}. It sends when the connection is back.`, saved: 'Saved', failed: `Not saved to the cloud yet. It is kept on ${HERE} and tries again as you type.` }[notes.state] || (w.word ? 'Saved' : 'Saves as you type')}</div>
          </div>

          <div className="card wd-block">
            <div className="wd-h"><h3><Flame size={18}/> Prayer</h3>{w.prayed && <span className="wd-ok">✓ {w.prayMin ? `${w.prayMin} min` : 'prayed'}</span>}</div>
            <p className="wd-prompt">"{prompt[0]}" <cite>{prompt[1]}</cite></p>
            <div className="wd-chips">
              {[5, 10, 15, 30, 60].map(m => <button key={m} className={`btn-ghost ${w.prayed && w.prayMin === m ? 'on' : ''}`} onClick={() => quiet(saveDay(walk, todayStr, { prayed: !(w.prayed && w.prayMin === m), prayMin: m }))}>{m} min</button>)}
            </div>
            <p className="wd-small">Seek the Holy Spirit before the work: ask for wisdom for today, for the people you will message, and for strength where you are weak.</p>
          </div>

          <div className="card wd-block">
            <div className="wd-h"><h3><Cherry size={18}/> The fruit of the Spirit</h3><span className="wd-small">Galatians 5:22-23</span></div>
            <div className="wd-fruit">{FRUIT.map(f => (
              <button key={f.id} className={`fruit ${w.virtues?.[f.id] ? 'on' : ''}`} style={{ '--fc': f.color }} title={`KJV: ${f.kjv}`}
                onClick={() => quiet(saveDay(walk, todayStr, { virtues: { ...(w.virtues || {}), [f.id]: !w.virtues?.[f.id] } }))}><i/>{f.label}</button>
            ))}</div>
            <p className="wd-small">Tick each one you actually practised today. Each one hangs on the tree as fruit.</p>
          </div>

          <div className="card wd-block">
            <div className="wd-h"><h3><Shield size={18}/> Battles</h3><span className="wd-small">1 Corinthians 10:13</span></div>
            {vices.length === 0 && <p className="wd-small">Name what you are fighting below. Only you see it.</p>}
            {vices.map(v => {
              const st = w.vices?.[v.id], run = cleanRun(walk, v.id, todayStr, setup.startedOn);
              return (
                <div key={v.id} className="vice">
                  <span className="vice-n">{v.name}<small>{run} day{run === 1 ? '' : 's'} clean</small><i className="vice-run"><b style={{ width: `${Math.min(100, run / 30 * 100)}%` }}/></i></span>
                  <button className={`btn-ghost ${st === 'resisted' ? 'on won' : ''}`} onClick={() => setVice(v.id, 'resisted')}>Resisted</button>
                  <button className={`btn-ghost ${st === 'fell' ? 'on lost' : ''}`} onClick={() => setVice(v.id, 'fell')}>Fell</button>
                  <button className="link-btn" title="Remove this battle" onClick={() => window.confirm(`Remove the battle "${v.name}"? Its past days stay in your history.`) && quiet(saveSetup(setup, { vices: vices.filter(x => x.id !== v.id) }))}>×</button>
                </div>
              );
            })}
            {lostToday.length > 0 && <p className="wd-grace">"If we confess our sins, he is faithful and just to forgive us our sins, and to cleanse us from all unrighteousness." <cite>1 John 1:9</cite> Confess it, get up, and water the tree.</p>}
            <div className="vice-add"><input className="input" value={newVice} onChange={e => setNewVice(e.target.value)} placeholder="Add a battle and press Enter" onKeyDown={e => { if (e.key === 'Enter' && newVice.trim()) { quiet(saveSetup(setup, { vices: [...vices, { id: `v${Date.now().toString(36)}`, name: newVice.trim() }] })); setNewVice(''); } }}/></div>
          </div>

          <div className="card wd-block wd-work">
            <div className="wd-h"><h3><Hammer size={18}/> The work</h3><span className="wd-small">Colossians 3:23</span></div>
            <p>{isSunday(todayStr) ? 'Sunday: a day of rest from outreach.' : `${sentToday} of ${outreachTarget} businesses messaged today.`}</p>
            {!isSunday(todayStr) && <button className="btn-ghost" onClick={() => onNav('outreach')}>Go to outreach</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
