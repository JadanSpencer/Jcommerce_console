// ─── DO NEXT: one ranked queue of everything competing for the day ───────────
// Pulls from the timetable, tasks, exams, sales, invoices and habits, and puts
// them in the order they should be done. The top item is "do this now".
//
// Order (highest first):
//   1. A scheduled block happening right now
//   2. Tasks and blocks for a course whose exam is within 7 days (sooner = higher)
//   3. A block starting within 90 minutes (get set up)
//   4. Starred and overdue tasks, then today's tasks
//   5. Overdue invoices, then sales follow-ups
//   6. Habits (higher in the evening)
// During exam week (an exam within 3 days) work that isn't study drops down.
// "Not now" sends an item to the back of the queue for the rest of the day.
import React, { useEffect, useState } from 'react';
import { callQueue, callsOn } from './CallDesk';

const DAY_MS = 864e5;
const at = d => new Date(`${d}T12:00:00`);
const daysBetween = (a, b) => Math.round((at(b) - at(a)) / DAY_MS);
const toMin = t => { if (!t) return 0; const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const clock = m => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const norm = s => String(s || '').replace(/\s+/g, '').toUpperCase();
const isDone = t => Object.values(t.doneOn || {}).some(Boolean);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const when = d => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`);

export function buildQueue({ todos = [], blocks = [], courses = [], leads = [], overdueInvoices = [], habitsLeft = [], todayStr, nowMin, hour, freshSince = '' }) {
  const items = [];
  const courseOf = x => courses.find(c => c.id === x.courseId)
    || courses.find(c => c.code && norm(x.title).startsWith(norm(c.code)));
  const examIn = c => (c?.examDate ? daysBetween(todayStr, c.examDate) : null);
  const soon = c => { const d = examIn(c); return d !== null && d >= 0 && d <= 7; };
  const examBoost = c => (soon(c) ? (8 - examIn(c)) * 40 : 0);
  const examWeek = courses.some(c => { const d = examIn(c); return d !== null && d >= 0 && d <= 3; });
  const examNote = c => (soon(c) ? `${c.code} exam ${when(examIn(c))}` : '');

  // 1 and 3: the timetable
  blocks.forEach(b => {
    if (b.doneOn?.[todayStr]) return;
    const s = toMin(b.start), e = toMin(b.end), c = courseOf(b);
    if (e <= nowMin) return;
    const base = { kind: 'block', key: `b:${b.id}`, b, title: b.title, tab: c ? 'studies' : 'schedule', canTick: !b.sprint };
    if (s <= nowMin) items.push({ ...base, score: 1000 + examBoost(c), why: [`Scheduled now, until ${clock(e)}`, examNote(c)].filter(Boolean).join(' · ') });
    else if (s - nowMin <= 90) items.push({ ...base, score: 560 + (90 - (s - nowMin)) + examBoost(c) / 2, why: [`Starts at ${clock(s)}, in ${s - nowMin} min. Get set up`, examNote(c)].filter(Boolean).join(' · ') });
  });

  // 2 and 4: tasks due today or overdue (only since the fresh start)
  todos.forEach((t, i) => {
    if (isDone(t) || !t.addedDate || t.addedDate > todayStr || (freshSince && t.addedDate < freshSince)) return;
    const late = daysBetween(t.addedDate, todayStr), c = courseOf(t);
    const study = !!c || t.kind === 'study';
    let score = 500 + Math.min(late, 5) * 30 + (t.starred ? 150 : 0) + examBoost(c);
    if (examWeek && !study) score -= 120;
    items.push({ kind: 'todo', key: `t:${t.id}`, t, order: i, score, title: t.title, tab: c ? 'studies' : 'todos',
      why: [late > 0 ? `${plural(late, 'day')} overdue` : 'Due today', t.starred ? 'starred' : '', examNote(c)].filter(Boolean).join(' · ') });
  });

  // 5: money and sales
  overdueInvoices.forEach(({ inv, st }) => items.push({ kind: 'invoice', key: `i:${inv.id}`, score: 430 - (examWeek ? 120 : 0), tab: 'finance',
    title: `Chase ${inv.client?.name || 'a client'} for ${inv.number}`, why: `${plural(st.late, 'day')} late` }));
  const followUps = leads.filter(l => !['Paid', 'Flaked', 'Lost'].includes(l.status) && l.nextActionDate && l.nextActionDate <= todayStr)
    .sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  if (followUps.length) {
    const l = followUps[0], late = daysBetween(l.nextActionDate, todayStr);
    items.push({ kind: 'sales', key: 'sales', score: 320 + Math.min(late, 10) * 5 - (examWeek ? 150 : 0), tab: 'pipeline',
      title: followUps.length === 1 ? `${l.businessName}: ${l.nextAction || 'follow up'}` : `Work through ${plural(followUps.length, 'follow-up')} in Sales`,
      why: followUps.length === 1 ? (late > 0 ? `${plural(late, 'day')} late` : 'Due today') : `Oldest is ${plural(late, 'day')} late (${l.businessName})` });
  }

  // 5b: face-to-face meetings today, then the call list (Sales → Calls)
  leads.filter(l => l.status === 'Meeting' && l.meetingDate === todayStr).forEach(l => {
    const s = toMin(l.meetingTime), left = s - nowMin;
    items.push({ kind: 'meeting', key: `m:${l.id}`, tab: 'pipeline', score: left <= 120 && left > -60 ? 1100 : 600,
      title: `Meeting: ${l.businessName} at ${clock(s)}`, why: [l.decisionMaker && `ask for ${l.decisionMaker}`, l.meetingPlace].filter(Boolean).join(' · ') || 'Booked from a call' });
  });
  const toCall = callQueue(leads, todayStr), dialled = callsOn(leads, todayStr);
  if (toCall.length) items.push({ kind: 'calls', key: 'calls', tab: 'pipeline', score: 360 + (hour >= 9 && hour < 17 ? 60 : -200) - (examWeek ? 150 : 0),
    title: `Make calls: ${toCall.length} ${toCall.length === 1 ? 'business' : 'businesses'} waiting`, why: `${dialled} dialled today · next up ${toCall[0].businessName}` });

  // 6: habits
  if (habitsLeft.length) items.push({ kind: 'habits', key: 'habits', score: 150 + (hour >= 20 ? 250 : hour >= 17 ? 100 : 0), tab: 'habits',
    title: `${plural(habitsLeft.length, 'habit')} left today`, why: habitsLeft.map(h => h.name).slice(0, 3).join(', ') });

  return items.sort((a, b) => b.score - a.score || (a.t?.addedDate || '').localeCompare(b.t?.addedDate || '') || (a.order ?? 0) - (b.order ?? 0));
}

export default function PriorityQueue({ items, todayStr, onDoneTodo, onTickBlock, onNav, className = '' }) {
  const storeKey = `pq-skip-${todayStr}`;
  const [skipped, setSkipped] = useState(() => { try { return JSON.parse(localStorage.getItem(storeKey) || '[]'); } catch { return []; } });
  const [showAll, setShowAll] = useState(false);
  // Skips last for the day only: clear older days
  useEffect(() => {
    try { Object.keys(localStorage).filter(k => k.startsWith('pq-skip-') && k !== storeKey).forEach(k => localStorage.removeItem(k)); } catch { /* storage unavailable */ }
    try { setSkipped(JSON.parse(localStorage.getItem(storeKey) || '[]')); } catch { setSkipped([]); }
  }, [storeKey]);
  const skip = key => {
    const next = [...skipped.filter(k => k !== key), key];
    setSkipped(next);
    try { localStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };

  const ordered = [...items.filter(i => !skipped.includes(i.key)), ...items.filter(i => skipped.includes(i.key))];
  const [top, ...rest] = ordered;
  const shown = showAll ? rest : rest.slice(0, 6);
  const done = i => (i.kind === 'todo' ? onDoneTodo(i.t) : i.kind === 'block' && i.canTick ? onTickBlock(i.b, todayStr) : null);
  const canDone = i => i.kind === 'todo' || (i.kind === 'block' && i.canTick);

  return (
    <div className={`card pq ${className}`}>
      <div className="row-between pq-head">
        <span className="card-label" style={{ margin: 0 }}>Do next</span>
        <span className="fin-delta">{items.length ? `${plural(items.length, 'item')} in the queue` : 'empty'}</span>
      </div>
      {!top ? <div className="agenda-empty small">Nothing in the queue. Plan tomorrow's tasks, or go find the next client.</div> : (<>
        <div className="pq-top">
          <span className="pq-now">Now</span>
          <div className="pq-title">{top.title}</div>
          <div className="pq-why">{top.why}</div>
          <div className="pq-actions">
            {canDone(top) && <button className="btn-primary" onClick={() => done(top)}>Done</button>}
            {top.tab && <button className="btn-ghost" onClick={() => onNav(top.tab)}>Open</button>}
            {rest.length > 0 && <button className="link-btn" onClick={() => skip(top.key)}>Not now</button>}
          </div>
        </div>
        {rest.length > 0 && <ol className="pq-list">
          {shown.map((i, n) => (
            <li key={i.key} className={skipped.includes(i.key) ? 'pq-later' : ''}>
              <span className="pq-n">{n + 2}</span>
              <div className="pq-main"><span className="pq-t">{i.title}</span><span className="pq-w">{skipped.includes(i.key) ? `Not now · ${i.why}` : i.why}</span></div>
              <div className="pq-b">
                {canDone(i) && <button className="link-btn" onClick={() => done(i)}>Done</button>}
                {i.tab && <button className="link-btn" onClick={() => onNav(i.tab)}>Open</button>}
              </div>
            </li>
          ))}
        </ol>}
        {rest.length > 6 && <button className="link-btn pq-more" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${rest.length + 1}`}</button>}
      </>)}
    </div>
  );
}
