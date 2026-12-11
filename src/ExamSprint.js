// src/ExamSprint.js
// Exam sprint: the run-up to a final, enforced. A course with a study pack
// (studyPacks.js) gets mandated 2-hour study blocks on the timetable, one topic at
// a time, until the day before the exam. A block counts only if this course's focus
// timer ran for at least 75% of it, during it: the timer is the witness.
// Each topic ends with one very hard question, marked here; a topic is mastered
// only when every part is right.
//
// XP (row "Exam sprint" in the ledger, App.js xpLedger):
//   +15 a mandated block attended, −20 a block missed (landing the day after, like other penalties)
//   +30 a topic mastered, +10 if mastered after giving up and reading the solution
//   −5 each wrong attempt at a topic question
import React, { useMemo, useState } from 'react';
import { packFor, markPart } from './studyPacks';

export const SPRINT_XP = { attended: 15, missed: 20, mastered: 30, masteredAfterReveal: 10, wrong: 5 };
const ATTEND_SHARE = .75;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const plusDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const dayName = s => DAYS[(parse(s).getDay() + 6) % 7];
const mins = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const at = (date, hm) => { const d = parse(date); d.setMinutes(mins(hm)); return d.getTime(); };
const nice = (date, o = { weekday: 'short', day: 'numeric', month: 'short' }) => parse(date).toLocaleDateString('en-JM', o);
const t12 = hm => { const m = mins(hm), h = Math.floor(m / 60); return `${h % 12 || 12}:${pad(m % 60)}${h < 12 ? 'am' : 'pm'}`; };
const hm = sec => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim() : `${m}m`; };

// The day's study slots by hours a day (2-hour blocks with breaks between)
export const SLOT_SETS = {
  6: [['08:00', '10:00'], ['10:30', '12:30'], ['14:00', '16:00']],
  8: [['08:00', '10:00'], ['10:30', '12:30'], ['14:00', '16:00'], ['19:00', '21:00']],
  10: [['07:30', '09:30'], ['10:00', '12:00'], ['13:30', '15:30'], ['16:00', '18:00'], ['19:30', '21:30']],
};

// Does a timetable block happen on this date (one-off, weekly, fortnightly)? Same rule as App.js.
const mondayOf = s => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
function occursOn(b, date) {
  if (b.day !== dayName(date)) return false;
  if (b.recurrence === 'once') return !b.startDate || mondayOf(date) === mondayOf(b.startDate);
  if (date < (b.startDate || '2000-01-01') || date > (b.endDate || '2099-12-31')) return false;
  if (b.recurrence === 'biweekly') return Math.round((parse(mondayOf(date)) - parse(mondayOf(b.startDate || '2000-01-01'))) / 6048e5) % 2 === 0;
  return true;
}

export const sprintBlocksOf = (schedule, courseId) => schedule.filter(b => b.sprint && b.courseId === courseId).sort((a, b) => (a.startDate + a.start).localeCompare(b.startDate + b.start));

// Seconds this course's timers ran inside a block's window
function studiedIn(block, timers, nowMs) {
  const a = at(block.startDate, block.start), z = at(block.startDate, block.end);
  let s = 0;
  timers.filter(t => t.courseId === block.courseId).forEach(t => {
    (t.sessions || []).forEach(ss => { const s0 = Date.parse(ss.start || '') || (Date.parse(ss.end) - (Number(ss.sec) || 0) * 1000), s1 = Date.parse(ss.end); s += Math.max(0, Math.min(z, s1) - Math.max(a, s0)) / 1000; });
    if (t.runningSince) { const s0 = Date.parse(t.runningSince); s += Math.max(0, Math.min(z, nowMs) - Math.max(a, s0)) / 1000; }
  });
  return s;
}
/** upcoming | now | attended | missed (and how much was studied) */
export function blockState(block, timers, nowMs = Date.now()) {
  const a = at(block.startDate, block.start), z = at(block.startDate, block.end), need = (z - a) / 1000 * ATTEND_SHARE;
  const got = studiedIn(block, timers, nowMs);
  if (nowMs < a) return { state: 'upcoming', got, need };
  if (got >= need) return { state: 'attended', got, need };
  if (nowMs < z) return { state: 'now', got, need };
  return { state: 'missed', got, need };
}

/** XP from every course's sprint: blocks and topic questions. */
export function sprintXP({ courses = [], schedule = [], timers = [], todayStr, since = '' }) {
  let plus = 0, minus = 0; const now = Date.now();
  courses.forEach(c => {
    sprintBlocksOf(schedule, c.id).forEach(b => {
      if (b.startDate < since) return;
      const s = blockState(b, timers, now).state;
      if (s === 'attended') plus += SPRINT_XP.attended;
      else if (s === 'missed' && b.startDate < todayStr) minus += SPRINT_XP.missed;
    });
    Object.values(c.sprint?.modules || {}).forEach(m => {
      if ((m.passedAt || '').slice(0, 10) >= since && m.passedAt) plus += m.revealed ? SPRINT_XP.masteredAfterReveal : SPRINT_XP.mastered;
      minus += (Number(m.wrong) || 0) * SPRINT_XP.wrong;
    });
  });
  return { plus, minus };
}

/** Blocks happening right now across all courses (for the status bar and alerts). */
export function liveSprintBlocks(courses, schedule, timers, nowMs = Date.now()) {
  const out = [];
  courses.forEach(c => sprintBlocksOf(schedule, c.id).forEach(b => { const s = blockState(b, timers, nowMs); if (s.state === 'now') out.push({ b, c, ...s }); }));
  return out;
}

// Lay the topics still to master onto free slots from `from` to the day before the exam
function plan({ course, pack, schedule, timers, from, examDate, slots, nowMs }) {
  const progress = course.sprint?.modules || {};
  const kept = sprintBlocksOf(schedule, course.id).filter(b => at(b.startDate, b.start) <= nowMs); // started or past: history stays
  const doneBlocks = id => kept.filter(b => b.moduleId === id && blockState(b, timers, nowMs).state === 'attended').length;
  const queue = [];
  pack.modules.forEach(m => { if (progress[m.id]?.passedAt) return; for (let i = doneBlocks(m.id); i < m.blocks; i++) queue.push(m); });
  const others = schedule.filter(b => !(b.sprint && b.courseId === course.id));
  const out = [];
  for (let d = from; d < examDate && queue.length; d = plusDays(d, 1)) {
    for (const [s, e] of slots) {
      if (!queue.length) break;
      if (at(d, s) <= nowMs) continue;
      const clash = others.some(b => occursOn(b, d) && mins(b.start) < mins(e) && mins(b.end) > mins(s));
      if (clash) continue;
      const m = queue.shift();
      out.push({ title: `${course.code} · ${m.title}`, day: dayName(d), start: s, end: e, startDate: d, endDate: d, recurrence: 'once', scheduleType: 'School', type: 'Study', sprint: true, courseId: course.id, moduleId: m.id, acknowledged: true });
    }
  }
  return { blocks: out, short: queue.length };
}

export default function ExamSprint({ freshSince = '', course, schedule, timers, todayStr, onUpdateCourse, onAddBlock, onDeleteBlock, onAddTimer, onStartTimer, onPauseTimer }) {
  const pack = packFor(course);
  const [setup, setSetup] = useState(null);
  const [open, setOpen] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState({});
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  // A fresh start clears blocks missed before it from the count
  const blocks = useMemo(() => sprintBlocksOf(schedule, course.id).filter(b => !freshSince || b.startDate >= freshSince), [schedule, course.id, freshSince]);
  if (!pack) return null;

  const progress = course.sprint?.modules || {};
  const mastered = pack.modules.filter(m => progress[m.id]?.passedAt).length;
  const states = blocks.map(b => ({ b, ...blockState(b, timers, now) }));
  const attended = states.filter(s => s.state === 'attended').length, missed = states.filter(s => s.state === 'missed').length;
  const live = states.find(s => s.state === 'now');
  const next = states.find(s => s.state === 'upcoming');
  const examDate = course.examDate || '';
  const daysLeft = examDate ? Math.round((parse(examDate) - parse(todayStr)) / 864e5) : null;
  const sprintTimer = timers.find(t => t.courseId === course.id && t.sprintTimer && t.status !== 'done' && t.status !== 'failed');

  const saveModule = (id, change) => onUpdateCourse({ sprint: { ...(course.sprint || {}), modules: { ...progress, [id]: { ...(progress[id] || {}), ...change } } } });

  const runPlan = async () => {
    if (!setup.examDate) return;
    setBusy(true);
    try {
      if (setup.examDate !== course.examDate) await onUpdateCourse({ examDate: setup.examDate, examTime: setup.examTime });
      const c2 = { ...course, examDate: setup.examDate };
      // Clear future blocks, then lay out fresh ones
      for (const b of blocks) if (at(b.startDate, b.start) > Date.now()) await onDeleteBlock(b.id);
      const { blocks: fresh, short } = plan({ course: c2, pack, schedule: schedule.filter(b => !(b.sprint && b.courseId === course.id && at(b.startDate, b.start) > Date.now())), timers, from: setup.from, examDate: setup.examDate, slots: SLOT_SETS[setup.hours], nowMs: Date.now() });
      for (const b of fresh) await onAddBlock(b);
      // One study timer for the sprint, due on exam day, sized to 75% of the planned time
      const minutes = Math.round(fresh.length * 120 * ATTEND_SHARE);
      if (!sprintTimer && minutes >= 10) await onAddTimer({ title: `${course.code} exam sprint`, category: 'Study', targetMinutes: minutes, deadline: setup.examDate, liquid: '', ventureId: '', courseId: course.id, sprintTimer: true, elapsedSec: 0, runningSince: null, status: 'active', sessions: [] });
      setSetup({ ...setup, done: `${fresh.length} block${fresh.length === 1 ? '' : 's'} added to your timetable${short ? `. ${short} more needed than there are free slots before the exam: add hours or start earlier.` : '.'}` });
    } finally { setBusy(false); }
  };

  const check = m => {
    const a = answers[m.id] || {}, marks = m.question.parts.map((p, i) => markPart(p, a[i]));
    const ok = marks.every(Boolean), prev = progress[m.id] || {};
    setResult(r => ({ ...r, [m.id]: marks }));
    if (ok) saveModule(m.id, { passedAt: new Date().toISOString(), attempts: (prev.attempts || 0) + 1 });
    else saveModule(m.id, { attempts: (prev.attempts || 0) + 1, wrong: (prev.wrong || 0) + 1 });
  };
  const startBlock = async () => {
    let t = sprintTimer;
    if (!t) { const ref = await onAddTimer({ title: `${course.code} exam sprint`, category: 'Study', targetMinutes: 120, deadline: examDate || todayStr, liquid: '', ventureId: '', courseId: course.id, sprintTimer: true, elapsedSec: 0, runningSince: null, status: 'active', sessions: [] }); t = ref ? { id: ref.id } : null; }
    if (t) onStartTimer(t);
  };
  const running = sprintTimer?.runningSince || timers.some(t => t.courseId === course.id && t.runningSince);
  const modOf = id => pack.modules.find(m => m.id === id);

  return (
    <div className="card sprint">
      <div className="row-between" style={{ marginBottom: '.6rem' }}>
        <span className="card-label" style={{ margin: 0 }}>Exam sprint · {pack.title}</span>
        <button className="btn-primary tk-carry" onClick={() => setSetup({ examDate: examDate || '2026-11-30', examTime: course.examTime || '09:00', hours: 8, from: todayStr })}>{blocks.length ? 'Re-plan' : 'Plan the sprint'}</button>
      </div>

      <div className="grid-2">
        <div className="fin-tile"><span>Exam</span><b className={daysLeft !== null && daysLeft <= 3 ? 'bad' : ''}>{examDate ? (daysLeft > 0 ? `${daysLeft}d` : daysLeft === 0 ? 'Today' : 'Done') : '—'}</b><span className="fin-delta">{examDate ? `${nice(examDate)}${course.examTime ? ` · ${t12(course.examTime)}` : ''} · ${pack.examMinutes / 60}h paper` : 'set the date: Plan the sprint'}</span></div>
        <div className="fin-tile"><span>Topics mastered</span><b className={mastered === pack.modules.length ? 'good' : 'warn'}>{mastered}/{pack.modules.length}</b><span className="fin-delta">only a right answer to the topic question counts</span></div>
        <div className="fin-tile"><span>Mandated blocks</span><b className={missed ? 'bad' : 'good'}>{attended}/{blocks.length}</b><span className="fin-delta">{missed ? `${missed} missed · −${SPRINT_XP.missed} XP each` : `+${SPRINT_XP.attended} XP each, 75% of it on the timer`}</span></div>
        <div className="fin-tile"><span>{live ? 'Now' : 'Next block'}</span><b className={live ? 'warn' : ''}>{live ? `${hm(live.got)} / ${hm(live.need)}` : next ? t12(next.b.start) : '—'}</b><span className="fin-delta">{live ? modOf(live.b.moduleId)?.title : next ? `${nice(next.b.startDate)} · ${modOf(next.b.moduleId)?.title}` : 'plan the sprint'}</span></div>
      </div>

      {live && (
        <div className="sprint-now">
          <b>Mandated block now: {modOf(live.b.moduleId)?.title}</b>
          <span>{t12(live.b.start)}–{t12(live.b.end)} · studied {hm(live.got)} of the {hm(live.need)} needed to count</span>
          {running ? <button className="btn-ghost tk-carry" onClick={() => onPauseTimer(sprintTimer || timers.find(t => t.courseId === course.id && t.runningSince))}>❚❚ Pause</button>
            : <button className="btn-primary tk-carry" onClick={startBlock}>▶ Start studying</button>}
        </div>
      )}

      <div className="sprint-blueprint">
        {pack.blueprint.map(([q, m, what]) => <div key={q}><b>{q} · {m}</b><span>{what}</span></div>)}
      </div>
      <ul className="sprint-rules">{pack.rules.map((r, i) => <li key={i}>{r}</li>)}</ul>

      <div className="sprint-mods">
        {pack.modules.map((m, mi) => {
          const p = progress[m.id] || {}, isOpen = open === m.id, mine = states.filter(s => s.b.moduleId === m.id);
          const res = result[m.id], a = answers[m.id] || {}, reveal = p.revealed || p.passedAt;
          return (
            <div key={m.id} className={`sprint-mod ${p.passedAt ? 'done' : ''}`}>
              <button className="sprint-mod-head" onClick={() => setOpen(isOpen ? null : m.id)}>
                <span className="sprint-no">{p.passedAt ? '✓' : mi + 1}</span>
                <span className="sprint-mod-title">{m.title}<em>{m.marks} · {m.blocks} block{m.blocks === 1 ? '' : 's'}{mine.length ? ` · ${mine.filter(s => s.state === 'attended').length}/${mine.length} done` : ''}{p.wrong ? ` · ${p.wrong} wrong` : ''}</em></span>
              </button>
              {isOpen && (
                <div className="sprint-mod-body">
                  <div className="card-label">How to get it, in order</div>
                  <ol className="sprint-steps">
                    {m.steps.map((s, i) => (
                      <li key={i} className={p.steps?.[i] ? 'on' : ''}>
                        <label><input type="checkbox" checked={!!p.steps?.[i]} onChange={e => saveModule(m.id, { steps: { ...(p.steps || {}), [i]: e.target.checked } })}/> <span>{s}</span></label>
                      </li>
                    ))}
                  </ol>
                  {mine.length > 0 && <div className="sprint-when">{mine.map(s => <span key={s.b.id} className={`sp-${s.state}`}>{nice(s.b.startDate)} {t12(s.b.start)} · {s.state === 'attended' ? 'done' : s.state === 'missed' ? 'missed' : s.state === 'now' ? 'now' : 'to come'}</span>)}</div>}
                  <div className="card-label" style={{ marginTop: '.9rem' }}>The question: answer it only once you have the topic</div>
                  <p className="sprint-q">{m.question.prompt}</p>
                  {m.question.parts.map((part, i) => (
                    <div key={i} className={`sprint-part ${res ? (res[i] ? 'right' : 'wrong') : ''}`}>
                      <div className="sprint-part-label">{part.label}</div>
                      {part.type === 'choice'
                        ? <div className="sprint-choices">{part.options.map(o => <label key={o}><input type="radio" name={`${m.id}-${i}`} disabled={!!p.passedAt} checked={a[i] === o.charAt(0)} onChange={() => setAnswers(x => ({ ...x, [m.id]: { ...(x[m.id] || {}), [i]: o.charAt(0) } }))}/> {o}</label>)}</div>
                        : <input className="input" disabled={!!p.passedAt} value={a[i] || ''} placeholder={part.unit ? `answer in ${part.unit}` : part.type === 'atLeast' ? 'score out of 50' : 'answer'} onChange={e => setAnswers(x => ({ ...x, [m.id]: { ...(x[m.id] || {}), [i]: e.target.value } }))}/>}
                      {reveal && part.type !== 'atLeast' && <div className="sprint-ans">Answer: {part.type === 'choice' ? part.answer : part.type === 'num' ? `${part.answer}${part.unit ? ` ${part.unit}` : ''}` : part.accept[0]}</div>}
                    </div>
                  ))}
                  {p.passedAt ? <div className="sprint-pass">Mastered {nice(p.passedAt.slice(0, 10))}. +{p.revealed ? SPRINT_XP.masteredAfterReveal : SPRINT_XP.mastered} XP</div> : (
                    <div className="row-gap" style={{ marginTop: '.6rem' }}>
                      <button className="btn-primary tk-carry" onClick={() => check(m)}>Check my answers</button>
                      {(p.attempts || 0) >= 3 && !p.revealed && <button className="btn-ghost tk-carry" onClick={() => saveModule(m.id, { revealed: true })}>Show the worked solution (mastery then earns +{SPRINT_XP.masteredAfterReveal}, not +{SPRINT_XP.mastered})</button>}
                      {res && !res.every(Boolean) && <span className="fin-delta">{res.filter(Boolean).length}/{res.length} right · −{SPRINT_XP.wrong} XP. Go back to the steps, then try again.</span>}
                    </div>
                  )}
                  {reveal && <div className="sprint-sol"><b>Worked solution</b><p>{m.question.solution}</p></div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {setup && (
        <div className="sprint-setup">
          <div className="card-label">Plan the {course.code} sprint</div>
          <div className="grid-2">
            <label className="field"><span>Exam date</span><input className="input" type="date" value={setup.examDate} onChange={e => setSetup(s => ({ ...s, examDate: e.target.value }))}/></label>
            <label className="field"><span>Exam time</span><input className="input" type="time" value={setup.examTime} onChange={e => setSetup(s => ({ ...s, examTime: e.target.value }))}/></label>
            <label className="field"><span>Start from</span><input className="input" type="date" value={setup.from} min={todayStr} onChange={e => setSetup(s => ({ ...s, from: e.target.value }))}/></label>
            <label className="field"><span>Study hours a day</span><select className="input" value={setup.hours} onChange={e => setSetup(s => ({ ...s, hours: Number(e.target.value) }))}><option value={6}>6 (3 blocks)</option><option value={8}>8 (4 blocks)</option><option value={10}>10 (5 blocks)</option></select></label>
          </div>
          <p className="fin-delta">Blocks: {SLOT_SETS[setup.hours].map(([s, e]) => `${t12(s)}–${t12(e)}`).join(', ')}. Slots that clash with something already on your timetable are skipped. Topics you've mastered aren't planned again; blocks you already attended count.</p>
          {setup.done && <div className="sprint-pass">{setup.done}</div>}
          <div className="row-gap" style={{ marginTop: '.6rem' }}>
            <button className="btn-primary tk-carry" disabled={busy} onClick={runPlan}>{busy ? 'Planning…' : 'Put the blocks on my timetable'}</button>
            <button className="btn-ghost tk-carry" onClick={() => setSetup(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Mounted once by the app: Mac alerts 10 minutes before a block, when it starts, and halfway if the timer isn't running. */
export function SprintAlarm({ courses, schedule, timers, notify }) {
  const said = React.useRef(new Set());
  const data = React.useRef({ courses, schedule, timers });
  data.current = { courses, schedule, timers };
  React.useEffect(() => {
    if (!notify) return undefined;
    const tick = () => {
      const { courses: cs, schedule: sc, timers: ts } = data.current, now = Date.now();
      cs.forEach(c => sprintBlocksOf(sc, c.id).forEach(b => {
        const a = at(b.startDate, b.start), z = at(b.startDate, b.end), key = k => `${b.id}:${k}`;
        const say = (k, title, body) => { if (said.current.has(key(k))) return; said.current.add(key(k)); notify(title, body); };
        if (now >= a - 10 * 60000 && now < a) say('soon', `Study block in ${Math.ceil((a - now) / 60000)} min`, `${b.title}, ${t12(b.start)}–${t12(b.end)}. +${SPRINT_XP.attended} XP if you do it, −${SPRINT_XP.missed} if you don't.`);
        if (now >= a && now < a + 5 * 60000) say('start', 'Mandated study block: now', `${b.title}. Open Studies and press Start studying.`);
        const s = blockState(b, ts, now);
        if (now >= (a + z) / 2 && now < z && s.state === 'now' && !ts.some(t => t.courseId === c.id && t.runningSince)) say('half', 'Half the block is gone', `${b.title}: only ${hm(s.got)} on the timer. You need ${hm(s.need)} by ${t12(b.end)} or it costs ${SPRINT_XP.missed} XP.`);
      }));
    };
    tick(); const iv = setInterval(tick, 30000);
    return () => clearInterval(iv);
  }, [notify]);
  return null;
}
