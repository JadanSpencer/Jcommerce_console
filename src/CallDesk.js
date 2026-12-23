// ─── CALL DESK: cold calls that end in a face-to-face meeting ────────────────
// One business on screen at a time: the number, what we know about them, and
// a script whose only goal is a 15-minute visit. Every call ends with one tap
// that says how it went, and the desk plans what happens next:
//   No answer / voicemail   try again next weekday (after 4 tries, in two weeks)
//   Call back / gatekeeper  back in the list on the day and time they gave
//   Meeting booked          a Meeting lead, and a block on the Schedule
//   Not interested          Lost, with the reason, so the script can improve
//   Wrong number            set aside until a better number is found
// Settings: settings/calls { target, startedOn }. Each lead keeps its own call log.
import React, { useMemo, useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import { isSunday, plus } from './walkRules';
import { showPhone, jmPhone, KINDS, flagsOf } from './Finder';
import './CallDesk.css';

export const CALL_DEFAULT_TARGET = 30;
const DIAL_XP = 1, TALK_XP = 3, MEETING_XP = 30, HELD_XP = 20, SHORT_XP = 10;
export const callCfg = settings => ({ target: CALL_DEFAULT_TARGET, ...(settings.find(x => x.key === 'calls') || {}) });
// createdAt matters: settings load ordered by it, and a doc without it never reaches the app
const saveCfg = (settings, patch) => setDoc(doc(db, 'settings', 'calls'), { key: 'calls', ...patch, updatedAt: serverTimestamp(),
  ...(settings.find(x => x.key === 'calls')?.createdAt ? {} : { createdAt: serverTimestamp() }) }, { merge: true });

const TALKED = ['callback', 'gatekeeper', 'meeting', 'not_interested', 'info_sent'];
const OUTCOME_LABEL = { no_answer: 'No answer', voicemail: 'Voicemail', callback: 'Call back', gatekeeper: 'Spoke to staff', meeting: 'Meeting booked', not_interested: 'Not interested', wrong_number: 'Wrong number', info_sent: 'Sent info' };
export const callsOn = (leads, date) => leads.reduce((t, l) => t + (l.calls || []).filter(c => c.date === date).length, 0);

// XP for calls: +1 a dial, +3 a real conversation, +30 a meeting booked, +20 a meeting
// held; −10 for each weekday under the dial target, counted from the first day of calls
export function callsXP({ leads = [], settings = [], since = '', todayStr }) {
  const cfg = callCfg(settings);
  const from = [since, cfg.startedOn].filter(Boolean).sort().pop();
  if (!cfg.startedOn) return { plus: 0, minus: 0 };
  let p = 0, m = 0;
  leads.forEach(l => {
    (l.calls || []).filter(c => c.date >= from).forEach(c => { p += DIAL_XP + (TALKED.includes(c.outcome) ? TALK_XP : 0); });
    if ((l.meetingBookedOn || '') >= from) p += MEETING_XP;
    if ((l.meetingHeldOn || '') >= from) p += HELD_XP;
  });
  for (let d = from; d < todayStr; d = plus(d, 1)) if (!isSunday(d) && callsOn(leads, d) < cfg.target) m += SHORT_XP;
  return { plus: p, minus: m };
}
export const CALLS_XP_HOW = `+${DIAL_XP} a dial, +${TALK_XP} a conversation, +${MEETING_XP} a meeting booked, +${HELD_XP} a meeting held; −${SHORT_XP} a weekday under the dial target (Sunday is rest)`;

const nextWeekday = (d, n = 1) => { let x = plus(d, n); while (isSunday(x)) x = plus(x, 1); return x; };
const firstName = n => { const s = String(n || '').trim(); return s && !/to be found|unknown/i.test(s) ? s.split(/\s+/)[0] : ''; };
const nicheLabel = id => (KINDS.find(k => k.id === id) || {}).plural || 'businesses';
const dayName = d => new Date(d + 'T12:00:00').toLocaleDateString('en-JM', { weekday: 'long' });
const niceDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-JM', { weekday: 'short', day: 'numeric', month: 'short' });
const niceTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}${m ? ':' + String(m).padStart(2, '0') : ''}${h >= 12 ? 'pm' : 'am'}`; };

// What we noticed, said the way you'd say it on the phone
function hookLine(l) {
  const site = String(l.websiteUrl || ''), r = l.research || {};
  if (!site) return `I looked for ${l.businessName} online and couldn't find a website, so customers can only reach you by calling or walking in`;
  if (/facebook|instagram|tiktok|linktr/i.test(site) || r.only === 'social') return `the only page I found for ${l.businessName} is on social media, so there's nowhere for customers to order or book directly`;
  if (r.ok && !r.ordering && !r.booking) return `I had a look at your website and customers can't order or book from it yet`;
  if (r.ok && !r.viewport) return `I had a look at your website and it's hard to use on a phone, which is where most customers are`;
  if (r && r.ok === false) return `I tried your website and it didn't load for me`;
  return `I've been looking at how ${nicheLabel(l.niche)} in ${l.location || 'your area'} take orders and bookings`;
}

function script(l, slots) {
  const who = firstName(l.contactName) || l.decisionMaker || '';
  const town = l.location || 'your area';
  const [d1, d2] = slots;
  return [
    { k: 'Open', t: `Good ${new Date().getHours() < 12 ? 'morning' : 'afternoon'}, is this ${l.businessName}? ${who ? `Could I speak with ${who}?` : 'Could I speak with the owner or the manager?'}` },
    { k: 'Who you are', t: `Hi${who ? ` ${who}` : ''}, my name is Jadan Spencer. I run J-Commerce & Tech, a software studio here in Jamaica. I'll be quick: did I catch you at a bad time?` },
    { k: 'Why you called', t: `I'm calling a few ${nicheLabel(l.niche)} in ${town} because ${hookLine(l)}. We build simple systems that bring the orders and bookings in for you, so nothing slips through on WhatsApp or the phone.` },
    { k: 'Ask for the meeting', t: `I'll be in ${town} this week. Could I come by for 15 minutes on ${dayName(d1)} or ${dayName(d2)} and show you what it would look like for ${l.businessName}? No charge, and no pressure to buy anything.` },
    { k: 'Lock it in', t: `Great. ${dayName(d1)} at what time suits you, morning or after lunch? Who should I ask for when I get there? I'll send you a WhatsApp to confirm.` },
  ];
}
const OBJECTIONS = [
  ['"Just send me some information"', 'Sure, I\'ll WhatsApp you our site right now. It honestly makes more sense in person, though: it takes 15 minutes and I\'ll show it working on your own menu or stock. Would morning or afternoon be easier?'],
  ['"We\'re not interested"', 'That\'s fair. Can I ask one thing before I go: how do most of your orders or bookings come in right now? (Listen.) If that ever turns into a headache, could I check back with you in the new year?'],
  ['"How much does it cost?"', 'It depends on what fits. Our founding-client prices start at J$8,000 to set WhatsApp Business up properly, and J$25,000 for an order page that\'s live in three days. In 15 minutes I can tell you which one makes sense, if any.'],
  ['"We\'re too busy"', 'That\'s exactly why I\'d come to you, at your quietest time. Is early morning or mid-afternoon better? Fifteen minutes, then I\'m gone.'],
  ['"We already have a website / someone"', 'Good, then you\'re ahead of most. I\'d only look at how orders reach you and point out two or three things that could save time. If you\'re already covered, I\'ll tell you straight.'],
  ['"Call me back later"', 'No problem at all. When is best: later this afternoon, or tomorrow morning? (Tap Call back and set it.)'],
  ['"Who gave you my number?"', 'It\'s listed on your public business listing. I only call businesses I think we can genuinely help, and I won\'t keep calling if you\'d rather I didn\'t.'],
];
const TIPS = [
  'Stand up and smile when you dial. It comes through in your voice.',
  'Best hours: 9:30–11:30am and 2:00–4:30pm. Restaurants: avoid 11:30am–2pm.',
  'The goal is the meeting, not the sale. Don\'t pitch prices unless asked.',
  'Offer two times, never "whenever". It makes yes easy.',
  'Write the gatekeeper\'s name down and use it next call.',
];

// Who to call now: callbacks that are due, fresh leads best-fit first, then retries
export function callQueue(leads, todayStr, { niche = 'all', town = 'all' } = {}) {
  const now = new Date(), hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return leads.filter(l => jmPhone(l.phone) && ['New', 'Contacted', 'Replied'].includes(l.status || 'New')
      && !['Bad number', 'Done'].includes(l.callStatus)
      && (!l.nextCallDate || l.nextCallDate <= todayStr)
      && !(l.lastCalledOn === todayStr && !(l.callbackAt && l.nextCallDate === todayStr && l.callbackAt <= hhmm && l.lastCalledAt < l.callbackAt))
      && (niche === 'all' || l.niche === niche) && (town === 'all' || l.location === town))
    .map(l => ({ l, rank: l.callStatus === 'Call back' ? 0 : !(l.callCount > 0) ? 1 : 2 }))
    .sort((a, b) => a.rank - b.rank || (a.rank === 0 ? String(a.l.callbackAt || '').localeCompare(String(b.l.callbackAt || '')) : 0)
      || (Number(b.l.weaknessScore) || 0) - (Number(a.l.weaknessScore) || 0) || (a.l.callCount || 0) - (b.l.callCount || 0))
    .map(x => x.l);
}

export default function CallDesk({ leads = [], settings = [], todayStr, onUpdateLead, onAddBlock, onOpenFinder, onOpenDeal }) {
  const cfg = callCfg(settings);
  const [niche, setNiche] = useState('all');
  const [town, setTown] = useState('all');
  const [skip, setSkip] = useState([]);
  const [form, setForm] = useState(null); // { kind, ... }
  const [note, setNote] = useState('');
  const [openObj, setOpenObj] = useState(null);
  const [editTarget, setEditTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState(String(cfg.target));
  const [flash, setFlash] = useState('');

  const queue = useMemo(() => callQueue(leads, todayStr, { niche, town }).filter(l => !skip.includes(l.id)), [leads, todayStr, niche, town, skip]);
  const cur = queue[0];
  const slots = [nextWeekday(todayStr, 1), nextWeekday(todayStr, 2)];
  const dials = callsOn(leads, todayStr);
  const talks = leads.reduce((t, l) => t + (l.calls || []).filter(c => c.date === todayStr && TALKED.includes(c.outcome)).length, 0);
  const meetingsToday = leads.filter(l => l.meetingBookedOn === todayStr).length;
  const week = Array.from({ length: 7 }, (_, i) => plus(todayStr, i - 6)).map(d => ({ d, n: callsOn(leads, d), sun: isSunday(d) }));
  const towns = useMemo(() => [...new Set(leads.filter(l => jmPhone(l.phone)).map(l => l.location).filter(Boolean))].sort(), [leads]);
  const niches = useMemo(() => [...new Set(leads.filter(l => jmPhone(l.phone)).map(l => l.niche).filter(Boolean))], [leads]);
  const needNumber = leads.filter(l => l.status === 'New' && !jmPhone(l.phone)).length;

  const meetings = leads.filter(l => l.meetingDate && l.status === 'Meeting').sort((a, b) => (a.meetingDate + (a.meetingTime || '')).localeCompare(b.meetingDate + (b.meetingTime || '')));
  const upcoming = meetings.filter(l => l.meetingDate >= todayStr), past = meetings.filter(l => l.meetingDate < todayStr);
  const callbacks = leads.filter(l => l.callStatus === 'Call back' && l.nextCallDate > todayStr).sort((a, b) => (a.nextCallDate + (a.callbackAt || '')).localeCompare(b.nextCallDate + (b.callbackAt || '')));

  const log = async (l, outcome, patch = {}, text) => {
    const now = new Date();
    const at = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const entry = { date: todayStr, at, outcome, ...(note.trim() ? { note: note.trim() } : {}) };
    if (!cfg.startedOn) await saveCfg(settings, { startedOn: todayStr, target: cfg.target });
    await onUpdateLead(l.id, {
      calls: [...(l.calls || []), entry], callCount: (l.callCount || 0) + 1, lastCalledOn: todayStr, lastCalledAt: at,
      lastContacted: todayStr, firstCalledOn: l.firstCalledOn || todayStr, channel: l.channel || 'Call',
      status: l.status === 'New' ? 'Contacted' : l.status,
      ...patch,
      activity: [...(l.activity || []), { date: todayStr, text: `Call: ${text || OUTCOME_LABEL[outcome]}${note.trim() ? ` (${note.trim()})` : ''}` }],
    });
    setNote(''); setForm(null); setOpenObj(null);
    setFlash(`${l.businessName}: ${text || OUTCOME_LABEL[outcome]}`); setTimeout(() => setFlash(''), 3500);
  };
  const tries = l => (l.calls || []).filter(c => ['no_answer', 'voicemail'].includes(c.outcome)).length + 1;
  const noAnswer = (l, kind) => { const n = tries(l); return log(l, kind, { callStatus: 'Retry', nextCallDate: n >= 4 ? plus(todayStr, 14) : nextWeekday(todayStr), callbackAt: '' }, n >= 4 ? `${OUTCOME_LABEL[kind]} (try ${n}, resting two weeks)` : `${OUTCOME_LABEL[kind]} (try ${n})`); };
  const submit = async () => {
    const l = cur; if (!l || !form) return;
    if (form.kind === 'callback' || form.kind === 'gatekeeper') {
      if (!form.date) return;
      await log(l, form.kind, { callStatus: 'Call back', nextCallDate: form.date, callbackAt: form.time || '', ...(form.who ? { decisionMaker: form.who } : {}),
        nextAction: `Call back${form.who ? ` ${form.who}` : ''}`, nextActionDate: form.date },
        `${form.kind === 'gatekeeper' ? 'Spoke to staff' : 'Call back'} ${niceDate(form.date)}${form.time ? ` at ${niceTime(form.time)}` : ''}${form.who ? `, ask for ${form.who}` : ''}`);
    }
    if (form.kind === 'meeting') {
      if (!form.date || !form.time) return;
      const place = form.place || l.address || l.location || '';
      await log(l, 'meeting', { status: 'Meeting', callStatus: 'Done', meetingBookedOn: todayStr, meetingDate: form.date, meetingTime: form.time, meetingPlace: place,
        ...(form.who ? { decisionMaker: form.who, contactName: l.contactName || form.who } : {}), nextAction: 'Go to the meeting', nextActionDate: form.date },
        `Meeting booked ${niceDate(form.date)} at ${niceTime(form.time)}${form.who ? ` with ${form.who}` : ''}`);
      const [h, m] = form.time.split(':').map(Number), endMin = h * 60 + m + 45;
      await onAddBlock?.({ title: `Meeting: ${l.businessName}`, day: new Date(form.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' }), start: form.time,
        end: `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`, recurrence: 'once', startDate: form.date, scheduleType: 'Work', type: 'meeting', leadId: l.id, place });
    }
    if (form.kind === 'not_interested') await log(l, 'not_interested', { status: 'Lost', callStatus: 'Done', lostReason: form.reason || 'Not interested', nextAction: '', nextActionDate: '' }, `Not interested${form.reason ? `: ${form.reason}` : ''}`);
    if (form.kind === 'wrong_number') await log(l, 'wrong_number', { callStatus: 'Bad number', phoneBad: l.phone, phone: form.phone ? jmPhone(form.phone) || form.phone : l.phone, ...(form.phone ? { callStatus: 'To call' } : {}) }, form.phone ? 'Wrong number, new one saved' : 'Wrong number');
  };
  const sendInfo = l => {
    const msg = `Hi${firstName(l.decisionMaker || l.contactName) ? ' ' + firstName(l.decisionMaker || l.contactName) : ''}, Jadan from J-Commerce & Tech here, we just spoke on the phone. Here's our work: j-commerce.online. This month our first three businesses get 40% off (j-commerce.online/#founding). I'd still love to stop by for 15 minutes to show you in person.`;
    const d = jmPhone(l.phone);
    if (window.desktop?.outreach?.send) window.desktop.outreach.send(d, msg); else window.open(`https://wa.me/${d}?text=${encodeURIComponent(msg)}`, '_blank');
    return log(l, 'info_sent', { nextCallDate: nextWeekday(todayStr, 2), callStatus: 'Call back', nextAction: 'Call to book the meeting', nextActionDate: nextWeekday(todayStr, 2) }, 'Sent our info on WhatsApp');
  };
  const meetingDone = (l, how) => {
    const base = { activity: [...(l.activity || []), { date: todayStr, text: how === 'held' ? 'Meeting held' : how === 'won' ? 'Meeting held, won the client' : 'No-show at the meeting' }] };
    if (how === 'held') return onUpdateLead(l.id, { ...base, meetingHeldOn: todayStr, status: 'Demo Sent', nextAction: 'Send the proposal', nextActionDate: plus(todayStr, 1) });
    if (how === 'won') return onUpdateLead(l.id, { ...base, meetingHeldOn: todayStr, status: 'Paid', clientSince: todayStr, nextAction: 'Start the project', nextActionDate: todayStr });
    return onUpdateLead(l.id, { ...base, status: 'Contacted', callStatus: 'Call back', nextCallDate: todayStr, callbackAt: '', nextAction: 'Call to rebook the meeting', nextActionDate: todayStr });
  };
  const saveTarget = async () => { const n = Math.max(1, Math.min(200, Number(targetDraft) || CALL_DEFAULT_TARGET)); await saveCfg(settings, { target: n }); setEditTarget(false); };

  const lines = cur ? script(cur, slots) : [];
  const flags = cur ? flagsOf(cur) : [];
  const history = cur ? [...(cur.calls || [])].reverse().slice(0, 4) : [];
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="section calldesk">
      <div className="card cd-head">
        <div className="cd-count">
          <b>{dials}</b><span>/ {isSunday(todayStr) ? 0 : cfg.target} dials today</span>
          {editTarget ? <span className="cd-target"><input className="input" type="number" min="1" value={targetDraft} onChange={e => setTargetDraft(e.target.value)}/><button className="btn" onClick={saveTarget}>Save</button></span>
            : <button className="link-btn" onClick={() => { setTargetDraft(String(cfg.target)); setEditTarget(true); }}>Change target</button>}
        </div>
        <div className="cd-bar"><i style={{ width: `${Math.min(100, dials / Math.max(1, cfg.target) * 100)}%` }}/></div>
        <div className="cd-stats">
          <div><b>{talks}</b><span>Conversations</span></div>
          <div><b>{meetingsToday}</b><span>Meetings booked today</span></div>
          <div><b>{upcoming.length}</b><span>Meetings coming up</span></div>
          <div><b>{queue.length}</b><span>Left to call now</span></div>
        </div>
        <div className="cd-week">{week.map(x => <div key={x.d} className={x.sun ? 'sun' : x.n >= cfg.target ? 'hit' : x.n ? 'some' : ''} title={`${x.d}: ${x.n} dials`}><b>{x.sun ? '·' : x.n}</b><span>{'SMTWTFS'[new Date(x.d + 'T12:00:00').getDay()]}</span></div>)}</div>
      </div>

      {flash && <div className="cd-flash" role="status">{flash}</div>}

      <div className="cd-grid">
        <div className="cd-main">
          <div className="cd-filters">
            <select className="input" value={niche} onChange={e => setNiche(e.target.value)} aria-label="Kind of business"><option value="all">Every kind</option>{niches.map(n => <option key={n} value={n}>{(KINDS.find(k => k.id === n) || { label: n }).label}</option>)}</select>
            <select className="input" value={town} onChange={e => setTown(e.target.value)} aria-label="Town"><option value="all">Every town</option>{towns.map(t => <option key={t}>{t}</option>)}</select>
            {skip.length > 0 && <button className="link-btn" onClick={() => setSkip([])}>Bring back {skip.length} skipped</button>}
          </div>

          {!cur ? (
            <div className="card cd-empty">
              <h3>{leads.some(l => jmPhone(l.phone)) ? 'No one left to call right now.' : 'No businesses to call yet.'}</h3>
              <p>{leads.some(l => jmPhone(l.phone)) ? 'Callbacks come back on the day they asked for. Find more businesses to keep the list full.' : 'Use the Finder to pull businesses with phone numbers for a town, then come back here to dial.'}
                {needNumber ? ` ${needNumber} found businesses still need a phone number.` : ''}</p>
              <button className="btn btn-primary" onClick={onOpenFinder}>Find businesses</button>
            </div>
          ) : (
            <div className="card cd-card">
              <div className="cd-who">
                <div>
                  <span className="cd-kicker">{cur.callStatus === 'Call back' ? `Call back${cur.callbackAt ? ` at ${niceTime(cur.callbackAt)}` : ''}${cur.decisionMaker ? `, ask for ${cur.decisionMaker}` : ''}` : cur.callCount ? `Try ${tries(cur)}` : 'First call'} · fit {cur.weaknessScore || '–'}</span>
                  <h2>{cur.businessName}</h2>
                  <p>{cur.businessType || nicheLabel(cur.niche)} · {cur.address || cur.location}{cur.hours ? ` · open ${cur.hours}` : ''}</p>
                </div>
                <div className="cd-dial">
                  <a className="cd-phone mono" href={`tel:+${jmPhone(cur.phone)}`}>{showPhone(cur.phone)}</a>
                  <div className="cd-dial-row">
                    <button className="btn" onClick={() => navigator.clipboard?.writeText(showPhone(cur.phone))}>Copy number</button>
                    {cur.websiteUrl && <a className="btn" href={/^https?:/.test(cur.websiteUrl) ? cur.websiteUrl : `https://${cur.websiteUrl}`} target="_blank" rel="noreferrer">Their site</a>}
                    <button className="btn" onClick={() => onOpenDeal?.(cur.id)}>Open deal</button>
                  </div>
                </div>
              </div>
              {flags.length > 0 && <div className="cd-flags">{flags.map(x => <i key={x}>{x}</i>)}</div>}

              <ol className="cd-script">{lines.map(s => <li key={s.k}><b>{s.k}</b><p>{s.t}</p></li>)}</ol>

              <textarea className="input cd-note" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="Notes from this call (who you spoke to, what they said)…"/>

              {!form ? <div className="cd-outcomes">
                <button className="btn cd-o-meet" onClick={() => setForm({ kind: 'meeting', date: slots[0], time: '10:00', place: cur.address || '', who: cur.decisionMaker || '' })}>Meeting booked</button>
                <button className="btn" onClick={() => setForm({ kind: 'callback', date: todayStr, time: '', who: cur.decisionMaker || '' })}>Call back</button>
                <button className="btn" onClick={() => setForm({ kind: 'gatekeeper', date: nextWeekday(todayStr), time: '', who: '' })}>Spoke to staff</button>
                <button className="btn" onClick={() => sendInfo(cur)}>Send info on WhatsApp</button>
                <button className="btn" onClick={() => noAnswer(cur, 'no_answer')}>No answer</button>
                <button className="btn" onClick={() => noAnswer(cur, 'voicemail')}>Voicemail</button>
                <button className="btn" onClick={() => setForm({ kind: 'not_interested', reason: '' })}>Not interested</button>
                <button className="btn" onClick={() => setForm({ kind: 'wrong_number', phone: '' })}>Wrong number</button>
                <button className="link-btn" onClick={() => setSkip(s => [...s, cur.id])}>Skip for now</button>
              </div> : <div className="cd-form">
                {(form.kind === 'meeting' || form.kind === 'callback' || form.kind === 'gatekeeper') && <>
                  <label><span>{form.kind === 'meeting' ? 'Meeting day' : 'Call back on'}</span><input className="input" type="date" min={todayStr} value={form.date} onChange={e => set('date', e.target.value)}/></label>
                  <label><span>Time{form.kind === 'meeting' ? '' : ' (optional)'}</span><input className="input" type="time" value={form.time} onChange={e => set('time', e.target.value)}/></label>
                  <label><span>{form.kind === 'gatekeeper' ? 'Who decides (owner, manager)' : 'Who to ask for'}</span><input className="input" value={form.who} onChange={e => set('who', e.target.value)} placeholder="Name"/></label>
                  {form.kind === 'meeting' && <label className="wide"><span>Where</span><input className="input" value={form.place} onChange={e => set('place', e.target.value)} placeholder="Their address, or where you'll meet"/></label>}
                </>}
                {form.kind === 'not_interested' && <label className="wide"><span>Why (helps you fix the script)</span>
                  <select className="input" value={form.reason} onChange={e => set('reason', e.target.value)}>
                    <option value="">Didn't say</option><option>Happy with how things are</option><option>Already has someone</option><option>Too expensive</option><option>Too busy</option><option>Business is small or closing</option><option>Doesn't want calls</option>
                  </select></label>}
                {form.kind === 'wrong_number' && <label className="wide"><span>Correct number, if they gave one</span><input className="input" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="876-…"/></label>}
                <div className="cd-form-go">
                  <button className="btn btn-primary" onClick={submit} disabled={(form.kind === 'meeting' && (!form.date || !form.time)) || ((form.kind === 'callback' || form.kind === 'gatekeeper') && !form.date)}>
                    {form.kind === 'meeting' ? 'Book the meeting' : form.kind === 'not_interested' ? 'Mark lost' : form.kind === 'wrong_number' ? 'Save' : 'Set the callback'}</button>
                  <button className="link-btn" onClick={() => setForm(null)}>Back</button>
                </div>
              </div>}

              {history.length > 0 && <div className="cd-history"><b>Earlier calls</b>{history.map((c, i) => <span key={i}>{niceDate(c.date)} {niceTime(c.at)} · {OUTCOME_LABEL[c.outcome] || c.outcome}{c.note ? ` · ${c.note}` : ''}</span>)}</div>}
            </div>
          )}

          <div className="card cd-objections">
            <h3>When they push back</h3>
            {OBJECTIONS.map(([q, a], i) => (
              <div key={q} className={`cd-obj ${openObj === i ? 'open' : ''}`}>
                <button aria-expanded={openObj === i} onClick={() => setOpenObj(openObj === i ? null : i)}>{q}</button>
                {openObj === i && <p>{a}</p>}
              </div>
            ))}
          </div>
        </div>

        <aside className="cd-side">
          <div className="card cd-meetings">
            <h3>Meetings</h3>
            {!upcoming.length && !past.length && <p className="cd-muted">Book one from a call. It lands here and on your Schedule.</p>}
            {past.map(l => <div key={l.id} className="cd-meet due">
              <b>{l.businessName}</b><span>{niceDate(l.meetingDate)} {niceTime(l.meetingTime)} · how did it go?</span>
              <div className="cd-meet-go"><button className="btn" onClick={() => meetingDone(l, 'held')}>Held</button><button className="btn" onClick={() => meetingDone(l, 'won')}>Won</button><button className="btn" onClick={() => meetingDone(l, 'noshow')}>No-show</button></div>
            </div>)}
            {upcoming.map(l => <div key={l.id} className={`cd-meet ${l.meetingDate === todayStr ? 'today' : ''}`}>
              <b>{l.businessName}</b><span>{l.meetingDate === todayStr ? 'Today' : niceDate(l.meetingDate)} {niceTime(l.meetingTime)}{l.decisionMaker ? ` · ${l.decisionMaker}` : ''}</span>
              {l.meetingPlace && <span className="cd-muted">{l.meetingPlace}</span>}
              {l.meetingDate === todayStr && <div className="cd-meet-go"><button className="btn" onClick={() => meetingDone(l, 'held')}>Held</button><button className="btn" onClick={() => meetingDone(l, 'won')}>Won</button><button className="btn" onClick={() => meetingDone(l, 'noshow')}>No-show</button></div>}
            </div>)}
          </div>
          {callbacks.length > 0 && <div className="card cd-callbacks"><h3>Callbacks coming up</h3>
            {callbacks.slice(0, 8).map(l => <div key={l.id}><b>{l.businessName}</b><span>{niceDate(l.nextCallDate)}{l.callbackAt ? ` ${niceTime(l.callbackAt)}` : ''}{l.decisionMaker ? ` · ${l.decisionMaker}` : ''}</span></div>)}</div>}
          <div className="card cd-tips"><h3>Call well</h3><ul>{TIPS.map(t => <li key={t}>{t}</li>)}</ul></div>
        </aside>
      </div>
    </div>
  );
}
