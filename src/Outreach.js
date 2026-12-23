// ─── OUTREACH: twenty businesses a day, one click each ───────────────────────
// The sequence (since Dec 2026), built to win a free 15-minute check, not to
// pitch a stranger:
//   1. First message: short, one real fact about them, one easy question. No links, no pitch.
//   2. They reply: offer the free 15-minute check (visit or call), then book it.
//   3. No reply: follow-up 1 on day 3 (the free-check offer), follow-up 2 on day 8 (last note,
//      with the site). Then rest for 60 days.
// Who to message next: JAXON's researched finds, then New leads in Pipeline.
// Settings live in settings/outreach. A lead's first message stamps firstContactedOn.
import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import './Outreach.css';
import { isSunday, plus } from './walkRules';
import { MOD, FILE_MGR } from './platformText';
import { callCfg, callsOn } from './CallDesk';

// Bump when the default messages change, so older saved copies stop overriding them
export const MSG_VERSION = 2;

export const OUTREACH_DEFAULTS = {
  target: 20,
  offerUntil: '2026-11-30',
  links: 'Our work: j-commerce.online · Instagram @jcommerceandtech · TikTok @jc_and_tech',
  // plural: how the free-check offer names their kind of business; flow: what comes in (orders, bookings…)
  niches: [
    { id: 'distributors', label: 'Distributors & wholesale', plural: 'distributors', flow: 'orders', share: 14, match: 'wholesale|distribut|supplier|packaging|warehouse|importer|depot',
      pitch: 'ordering and stock systems for Jamaican distributors: orders from WhatsApp or your reps go straight into stock, credit limits and invoices, and deliveries are tracked' },
    { id: 'schools', label: 'Private schools', plural: 'private schools', flow: 'enquiries and fees', ask: 'do parents mostly reach you by WhatsApp, phone or in person?', share: 6, match: 'school|academy|prep|preparatory|kindergarten|basic school|college|institute',
      pitch: 'systems for Jamaican schools: bus check-in with alerts to parents, fees and notices in one place, and updates on WhatsApp' },
    { id: 'pharmacies', label: 'Pharmacies', plural: 'pharmacies', flow: 'orders and refills', share: 0, match: 'pharma|drug|chemist|medical supply',
      pitch: 'systems for pharmacies: refill reminders on WhatsApp, stock and expiry tracking, and orders for delivery' },
    { id: 'hardware', label: 'Hardware stores', plural: 'hardware stores', flow: 'orders and quotes', share: 0, match: 'hardware|building suppl|lumber|plumbing|electrical suppl|paint|block factory',
      pitch: 'systems for hardware stores: find any item with its aisle and bin, contractor quotes in minutes, credit accounts and limits, and deliveries to site' },
    { id: 'supermarkets', label: 'Supermarkets', plural: 'supermarkets', flow: 'orders', share: 0, match: 'supermarket|grocery|mini ?mart|food store|wholesale grocer',
      pitch: 'systems for supermarkets: every sale updates stock, reorders before you run out, expiry alerts, and online orders picked and packed' },
    { id: 'restaurants', label: 'Restaurants', plural: 'restaurants', flow: 'orders', share: 0, match: 'restaurant|grill|jerk|cook ?shop|eatery|pizza|chicken|fast food|kitchen|bar & grill',
      pitch: 'systems for restaurants: table ordering, one kitchen screen for every order, bookings, and specials that fill the quiet hours' },
    { id: 'cafes', label: 'Cafés & bakeries', plural: 'cafés and bakeries', flow: 'orders', share: 0, match: 'caf[eé]|coffee|bakery|pastry|juice|smoothie|ice cream|dessert',
      pitch: 'systems for cafés: order ahead, loyalty that brings regulars back, and a simple counter screen' },
    { id: 'salons', label: 'Salons & barbers', plural: 'salons and barbers', flow: 'bookings', ask: 'do most clients book by WhatsApp and Instagram, or just walk in?', share: 0, match: 'salon|barber|beauty|spa|nail|lash|braid|hair',
      pitch: 'systems for salons and barbers: online booking, deposits and reminders that cut no-shows, and a walk-in line customers watch from home' },
    { id: 'hotels', label: 'Hotels & guesthouses', plural: 'guesthouses and hotels', flow: 'bookings', ask: 'do most guests book direct by WhatsApp and phone, or through Airbnb and Booking.com?', share: 0, match: 'hotel|guest ?house|villa|motel|resort|\\binn\\b|apartment|lodge|suites|airbnb',
      pitch: 'systems for hotels and guesthouses: direct bookings on your own site, one calendar for Airbnb and Booking.com, check-in messages, and housekeeping' },
  ],
  first: 'Hi{first}, Jadan here. I run a small software studio in Mandeville. Saw {business} on Google{hook}. Quick question: {ask}',
  ask: 'do most of your orders come in by WhatsApp and phone, or in person?',
  consult: 'Thanks{first}. I\'m doing free 15-minute checks for a few {plural} in {town} this month. I look at how {flow} come in and show you 2 or 3 things that would save time or win more customers. No charge, no obligation. Could I stop by this week, or is a call easier?',
  follow1: 'Hi{first}, I\'m offering a free 15-minute check for a few {plural} in {town}: where {flow} slip through and how to fix it, whether or not you work with us. Want one this week?',
  follow2: 'Last note from me{first}. If it\'s ever useful, our work is at j-commerce.online. All the best with {business}.',
  offer: '',
};

const waDigits = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? `1${d}` : d.length === 7 ? `1876${d}` : d; };
const waHref = (p, text) => `https://wa.me/${waDigits(p)}?text=${encodeURIComponent(text)}`;
// JAXON files unknown contacts as "To be found": greet those with a plain "Hi"
const firstName = n => { const s = String(n || '').trim(); if (!s || /to be found|unknown|^n\/?a$|^-$/i.test(s)) return ''; const f = s.split(/\s+/)[0]; return !/^(the|mr|mrs|ms|dr|owner|manager)\.?$/i.test(f) ? ` ${f}` : ''; };
// No demos any more: drop any demo link or "example" line an older draft carries
export const stripDemo = msg => String(msg || '').split('\n').filter(l => !/\/demos\/|quick example|put together a/i.test(l)).join('\n').trim();
export const withLinks = (msg, cfg) => { const m = stripDemo(msg); return /j-commerce\.online/.test(m) ? m : `${m}\n\n${cfg.links}`; };

export function nicheOf(lead, cfg) {
  if (lead.niche) return lead.niche;
  const t = `${lead.businessType || ''} ${lead.businessName || ''}`.toLowerCase();
  const n = cfg.niches.find(x => x.match && new RegExp(x.match, 'i').test(t));
  return n ? n.id : 'other';
}

// One real, checkable fact from the Google listing, never invented
const SOCIAL = [['Facebook', /facebook\.com|fb\.com|fb\.me/i], ['Instagram', /instagram\.com/i], ['TikTok', /tiktok\.com/i], ['Linktree', /linktr\.ee/i]];
export function hookOf(l) {
  const r = Number(l.googleRating), site = String(l.websiteUrl || '').trim();
  const social = site ? (SOCIAL.find(([, re]) => re.test(site)) || [null])[0] : null;
  const n = Number(l.reviews) || 0;
  const rated = r >= 4 ? `, rated ${r % 1 ? r.toFixed(1) : r} stars${n >= 5 ? ` from ${n} reviews` : ''}` : '';
  if (!site) return rated ? `${rated}, but with no website yet` : ', but with no website yet';
  if (social) return `${rated}${rated ? ', but' : ', and'} the only page I could find is on ${social}`;
  return rated;
}

const nicheCfg = (cfg, id) => cfg.niches.find(n => n.id === id) || { plural: 'businesses', flow: 'orders and enquiries' };
const fill = (tpl, l, cfg, niche) => {
  const n = nicheCfg(cfg, niche);
  return tpl
    .replace(/\{first\}/g, firstName(l.contactName))
    .replace(/\{business\}/g, l.businessName || 'your business')
    .replace(/\{hook\}/g, hookOf(l))
    .replace(/\{ask\}/g, n.ask || cfg.ask)
    .replace(/\{plural\}/g, n.plural || 'businesses')
    .replace(/\{flow\}/g, n.flow || 'orders')
    .replace(/\{town\}/g, l.location || 'your area')
    .replace(/\{pitch\}/g, (cfg.niches.find(x => x.id === niche) || cfg.niches[0]).pitch);
};

// Saved niches win; niches added to the defaults later still show up. Saved messages
// from before MSG_VERSION are dropped so the new sequence takes over.
export const outreachCfg = settings => {
  const raw = settings.find(x => x.key === 'outreach') || {};
  const s = { ...raw };
  if ((raw.msgVersion || 1) < MSG_VERSION) ['first', 'follow1', 'follow2', 'consult', 'offer', 'ask'].forEach(k => delete s[k]);
  const saved = s.niches?.length ? s.niches : [];
  const niches = [...saved.map(n => ({ ...(OUTREACH_DEFAULTS.niches.find(d => d.id === n.id) || {}), ...n })), ...OUTREACH_DEFAULTS.niches.filter(d => !saved.some(n => n.id === d.id))];
  return { ...OUTREACH_DEFAULTS, ...s, niches: niches.length ? niches : OUTREACH_DEFAULTS.niches };
};

// The ad made for each niche (runner-ads/ready-to-post, the small copy for WhatsApp)
export const NICHE_VIDEO = {
  distributors: 'jcommerce-distributors', schools: 'jcommerce-schools', pharmacies: 'jcommerce-pharmacies', hardware: 'jcommerce-hardware',
  supermarkets: 'jcommerce-supermarkets', restaurants: 'jcommerce-restaurants', cafes: 'jcommerce-cafes', salons: 'jcommerce-salons',
  hotels: 'jcommerce-hotels', other: 'jcommerce-need-an-app',
};
const VIDEO_LABEL = v => v.replace(/^jcommerce-?/, '').replace(/-small\.mp4$|\.mp4$/, '').replace(/-/g, ' ') || 'jcommerce';
const videoFor = (niche, files) => { const base = NICHE_VIDEO[niche] || NICHE_VIDEO.other; return [`${base}-small.mp4`, `${base}.mp4`].find(f => files.includes(f)) || null; };
const VIDEO_LINE = '🎬 30-second video below showing how it works.';
export const sentOn = (leads, date) => leads.filter(l => l.firstContactedOn === date).length;
const repliedStatuses = ['Replied', 'Demo Sent', 'Negotiating', 'Paid'];
// Messaged at least once: new leads stamp firstContactedOn; the November batch only has lastContacted
const contacted = l => !!(l.firstContactedOn || (l.status !== 'New' && l.lastContacted));
const replied = l => !!(l.repliedOn || repliedStatuses.includes(l.status));
const MAX_FOLLOWUPS = 2;

// XP: +2 a first message, +1 a follow-up, +15 a reply; −10 a weekday (not Sunday) under the target
export function outreachXP({ leads, settings, since, todayStr }) {
  const cfg = outreachCfg(settings), s = settings.find(x => x.key === 'outreach');
  const from = [since, s?.startedOn].filter(Boolean).sort().pop();
  if (!from) return { plus: 0, minus: 0 };
  let p = 0, m = 0;
  leads.forEach(l => {
    if ((l.firstContactedOn || '') >= from) p += 2;
    p += (l.followUpDates || []).filter(d => d >= from).length;
    if ((l.repliedOn || '') >= from) p += 15;
  });
  for (let d = from; d < todayStr; d = plus(d, 1)) if (!isSunday(d) && sentOn(leads, d) < cfg.target) m += 10;
  return { plus: p, minus: m };
}

async function saveCfg(settings, patch) {
  const s = settings.find(x => x.key === 'outreach');
  await setDoc(doc(db, 'settings', 'outreach'), { key: 'outreach', ...patch, ...(s?.createdAt ? {} : { createdAt: serverTimestamp(), startedOn: patch.startedOn }) }, { merge: true });
}

export default function Outreach({ leads = [], queue = [], settings = [], todayStr, onAddLead, onUpdateLead, onQueueUpdate, onOpenDeal }) {
  const cfg = outreachCfg(settings);
  const started = settings.find(x => x.key === 'outreach')?.startedOn;
  const [niche, setNiche] = useState('all');
  const [draft, setDraft] = useState(null);
  const [edit, setEdit] = useState(false);
  const [skipped, setSkipped] = useState([]);
  const [bookFor, setBookFor] = useState(null);
  const [bookDate, setBookDate] = useState('');
  // The niche's ad video can go with the first message (Mac app only). Off by default:
  // the first message is meant to read like one person writing to another.
  const [files, setFiles] = useState([]);
  const [vidPick, setVidPick] = useState(null);
  const [attach, setAttach] = useState(false);
  const [notice, setNotice] = useState(null);
  useEffect(() => { window.desktop?.outreach?.videos().then(f => setFiles(f || [])).catch(() => {}); }, []);
  const sunday = isSunday(todayStr);
  const [touch, setTouch] = useState({ businessName: '', channel: 'Walk-in', phone: '', niche: 'distributors' });
  const logTouch = async () => {
    if (!touch.businessName.trim()) return;
    await onAddLead({ businessName: touch.businessName.trim(), phone: touch.phone.trim(), niche: touch.niche, channel: touch.channel, source: 'Manual',
      status: 'Contacted', firstContactedOn: todayStr, lastContacted: todayStr, followUps: 0, nextAction: 'Follow up', nextActionDate: plus(todayStr, 3),
      activity: [{ date: todayStr, text: `First contact: ${touch.channel.toLowerCase()}` }] });
    if (!started) await saveCfg(settings, { startedOn: todayStr });
    setTouch(t => ({ ...t, businessName: '', phone: '' }));
  };
  const sent = sentOn(leads, todayStr);
  const target = cfg.target;

  // Who's next: JAXON's researched finds with a phone, then New pipeline leads never messaged
  const known = new Set(leads.map(l => waDigits(l.phone)).filter(Boolean));
  const fromJaxon = queue.filter(q => q.status === 'pending' && q.action === 'ADD_LEAD' && q.data?.phone && !known.has(waDigits(q.data.phone)))
    .sort((a, b) => (b.research ? 1 : 0) - (a.research ? 1 : 0) || (Number(b.data?.weaknessScore) || 0) - (Number(a.data?.weaknessScore) || 0))
    .map(q => ({ kind: 'jaxon', key: `q${q.id}`, q, l: q.data }));
  const fromPipe = leads.filter(l => l.status === 'New' && l.phone && !l.firstContactedOn).map(l => ({ kind: 'lead', key: `l${l.id}`, l }));
  const next = [...fromJaxon, ...fromPipe].filter(c => !skipped.includes(c.key) && (niche === 'all' || nicheOf(c.l, cfg) === niche));
  const cur = next[0];
  const curNiche = cur ? nicheOf(cur.l, cfg) : null;
  // Numbers on 876-9xx exchanges are nearly all landlines: call those first
  const landline = cur ? (cur.l.phoneType === 'landline' || /^18769/.test(waDigits(cur.l.phone))) : false;
  // JAXON's newer drafts (draftVersion 2) follow the same short style; older long pitches are not used
  const baseMsg = cur ? (cur.l.outreachDraft && (cur.l.draftVersion || 1) >= MSG_VERSION ? stripDemo(cur.l.outreachDraft) : fill(cfg.first, cur.l, cfg, curNiche)) : '';
  const offerOn = todayStr <= cfg.offerUntil && !!cfg.offer;
  const msg = draft ?? (offerOn && !baseMsg.includes(cfg.offer) ? `${baseMsg} ${cfg.offer}` : baseMsg);
  const vid = cur ? (vidPick ?? videoFor(curNiche, files)) : null;
  const withVideo = !!(attach && vid && window.desktop?.outreach);
  const msgOut = !withVideo || msg.includes(VIDEO_LINE) ? msg : `${msg}\n\n${VIDEO_LINE}`;
  const videoChoices = files.filter(f => /-small\.mp4$/.test(f) || !files.includes(f.replace(/\.mp4$/, '-small.mp4')));

  const sendCur = async (how = 'wa') => {
    if (!cur) return;
    const n = curNiche;
    let sentVideo = null;
    if (how === 'wa') {
      if (window.desktop?.outreach) {
        const r = await window.desktop.outreach.send(waDigits(cur.l.phone), msgOut, withVideo ? vid : null);
        if (!r?.ok) { setNotice({ error: r?.error || 'Could not open WhatsApp' }); return; }
        sentVideo = r.copied ? vid : null;
        setNotice(r.copied ? { video: vid, business: cur.l.businessName } : null);
      } else window.open(waHref(cur.l.phone, msgOut), '_blank');
    } else window.open(`tel:+${waDigits(cur.l.phone)}`, '_blank');
    const stamp = { channel: how === 'wa' ? 'WhatsApp' : 'Call', firstContactedOn: todayStr, lastContacted: todayStr, niche: n, outreachDraft: how === 'wa' ? msgOut : msg, ...(sentVideo ? { videoSent: sentVideo } : {}), status: 'Contacted', nextAction: how === 'wa' ? 'Follow up: offer the free check' : 'Follow up on the call', nextActionDate: plus(todayStr, 3), followUps: 0 };
    const act = { date: todayStr, text: how === 'wa' ? `First WhatsApp message sent (question, no links${sentVideo ? `, ${VIDEO_LABEL(sentVideo)} video` : ''})` : 'First call made' };
    if (cur.kind === 'jaxon') {
      await onAddLead({ ...cur.l, demoUrl: null, ...stamp, source: 'JAXON Agent', activity: [{ date: todayStr, text: 'Found by JAXON' }, act] });
      await onQueueUpdate(cur.q.id, { status: 'executed', executedAt: new Date(), sentBy: 'outreach' });
    } else {
      await onUpdateLead(cur.l.id, { ...stamp, activity: [...(cur.l.activity || []), act] });
    }
    if (!started) await saveCfg(settings, { startedOn: todayStr });
    setDraft(null); setVidPick(null);
  };
  const skip = async () => {
    if (!cur) return;
    if (cur.kind === 'jaxon') await onQueueUpdate(cur.q.id, { status: 'rejected' });
    else setSkipped(s => [...s, cur.key]);
    setDraft(null); setVidPick(null);
  };

  // Follow-ups due: messaged, no reply, step date reached, at most two nudges (day 3 and day 8)
  const due = leads.filter(l => l.status === 'Contacted' && l.channel !== 'Call' && contacted(l) && l.nextActionDate && l.nextActionDate <= todayStr && (l.followUps || 0) < MAX_FOLLOWUPS)
    .sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  const nudgedToday = leads.filter(l => (l.followUpDates || []).includes(todayStr)).length;
  const followMsg = l => fill((l.followUps || 0) === 0 ? cfg.follow1 : cfg.follow2, l, cfg, nicheOf(l, cfg));
  const followed = async l => {
    window.open(waHref(l.phone, followMsg(l)), '_blank');
    const n = (l.followUps || 0) + 1, last = n >= MAX_FOLLOWUPS;
    await onUpdateLead(l.id, { followUps: n, followUpDates: [...(l.followUpDates || []), todayStr], lastContacted: todayStr,
      nextActionDate: plus(todayStr, last ? 60 : 5), nextAction: last ? 'Check back in 60 days' : 'Last follow-up (day 8)',
      activity: [...(l.activity || []), { date: todayStr, text: n === 1 ? 'Follow-up 1 sent (free check offer)' : 'Follow-up 2 sent (last note)' }] });
  };
  const markReplied = l => onUpdateLead(l.id, { status: 'Replied', repliedOn: todayStr, nextAction: 'Offer the free 15-minute check', nextActionDate: todayStr, activity: [...(l.activity || []), { date: todayStr, text: 'They replied' }] });
  const noThanks = l => onUpdateLead(l.id, { status: 'Lost', activity: [...(l.activity || []), { date: todayStr, text: 'Not interested' }] });

  // Replied: offer the free check, then book it
  const toOffer = leads.filter(l => l.status === 'Replied' && !l.consultOfferedOn && (!l.nextActionDate || l.nextActionDate <= todayStr));
  const offered = leads.filter(l => l.status === 'Replied' && l.consultOfferedOn && !l.consultBookedOn);
  const booked = leads.filter(l => l.consultBookedOn && l.consultDate && ['Replied', 'Demo Sent', 'Negotiating'].includes(l.status) && !l.consultDoneOn)
    .sort((a, b) => a.consultDate.localeCompare(b.consultDate));
  const sendOffer = async l => {
    window.open(waHref(l.phone, fill(cfg.consult, l, cfg, nicheOf(l, cfg))), '_blank');
    await onUpdateLead(l.id, { consultOfferedOn: todayStr, lastContacted: todayStr, nextAction: 'Book the free check', nextActionDate: plus(todayStr, 2),
      activity: [...(l.activity || []), { date: todayStr, text: 'Offered the free 15-minute check' }] });
  };
  const bookCheck = async l => {
    if (!bookDate) return;
    await onUpdateLead(l.id, { consultOfferedOn: l.consultOfferedOn || todayStr, consultBookedOn: todayStr, consultDate: bookDate, nextAction: 'Do the free 15-minute check', nextActionDate: bookDate,
      activity: [...(l.activity || []), { date: todayStr, text: `Free check booked for ${bookDate}` }] });
    setBookFor(null); setBookDate('');
  };
  const checkDone = l => onUpdateLead(l.id, { consultDoneOn: todayStr, status: 'Demo Sent', nextAction: 'Send the proposal', nextActionDate: plus(todayStr, 1),
    activity: [...(l.activity || []), { date: todayStr, text: 'Free check done' }] });
  const notNow = l => onUpdateLead(l.id, { nextAction: 'Check back in 60 days', nextActionDate: plus(todayStr, 60), notNowCount: (l.notNowCount || 0) + 1,
    activity: [...(l.activity || []), { date: todayStr, text: 'Said not now; check back in 60 days' }] });

  // Every other deal with a step due today (proposal, negotiating…): one list for all of it
  const shownIds = new Set([...due, ...toOffer, ...offered, ...booked].map(l => l.id));
  const steps = leads.filter(l => ['Contacted', 'Replied', 'Demo Sent', 'Negotiating'].includes(l.status) && l.nextActionDate && l.nextActionDate <= todayStr && !shownIds.has(l.id))
    .sort((a, b) => ['Negotiating', 'Demo Sent', 'Replied', 'Contacted'].indexOf(a.status) - ['Negotiating', 'Demo Sent', 'Replied', 'Contacted'].indexOf(b.status) || a.nextActionDate.localeCompare(b.nextActionDate));

  // The funnel: what each step turns into, last 30 days and all time
  const funnel = useMemo(() => {
    const from = plus(todayStr, -30);
    const row = list => [list.filter(contacted).length, list.filter(replied).length, list.filter(l => l.consultOfferedOn).length, list.filter(l => l.consultBookedOn).length, list.filter(l => l.status === 'Paid').length];
    return { all: row(leads), recent: row(leads.filter(l => (l.firstContactedOn || l.lastContacted || '') >= from)) };
  }, [leads, todayStr]);

  // Which niche answers: messaged, replied, free checks, won
  const board = useMemo(() => {
    const rows = [...cfg.niches.map(n => ({ id: n.id, label: n.label })), { id: 'other', label: 'Other' }].map(r => ({ ...r, sent: 0, replied: 0, checks: 0, won: 0 }));
    leads.filter(contacted).forEach(l => {
      const r = rows.find(x => x.id === nicheOf(l, cfg)) || rows[rows.length - 1];
      r.sent++; if (replied(l)) r.replied++; if (l.consultBookedOn) r.checks++; if (l.status === 'Paid') r.won++;
    });
    return rows.filter(r => r.sent || r.id !== 'other');
  }, [leads, cfg]);
  const week = Array.from({ length: 7 }, (_, i) => plus(todayStr, i - 6)).map(d => ({ d, n: sentOn(leads, d), sun: isSunday(d) }));
  const pct = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '–');

  return (
    <div className="section outreach">
      <div className="card or-head">
        <div className="or-count"><b>{sent}</b><span>/ {sunday ? 0 : target} today</span></div>
        <div className="or-bar"><i style={{ width: `${Math.min(100, sent / Math.max(1, target) * 100)}%` }}/></div>
        <div className="or-week">{week.map(x => <div key={x.d} className={x.sun ? 'sun' : x.n >= target ? 'hit' : x.n ? 'some' : ''} title={`${x.d}: ${x.n}`}><b>{x.sun ? '·' : x.n}</b><span>{'SMTWTFS'[new Date(x.d + 'T12:00:00').getDay()]}</span></div>)}</div>
        <p className="or-note">{sunday ? 'Sunday: rest from outreach. Follow-ups can wait for tomorrow.'
          : 'The goal of every message is a free 15-minute check. First message: one real fact and one easy question, no links. When they reply, offer the check. No reply: one nudge on day 3, a last note on day 8. Warm contacts, walk-ins and calls count too.'}</p>
        <div className="or-funnel">
          {[['Messaged', 0], ['Replied', 1], ['Check offered', 2], ['Check booked', 3], ['Won', 4]].map(([label, i]) => (
            <div key={label}><b>{funnel.recent[i]}</b><span>{label}</span><em>{i ? pct(funnel.recent[i], funnel.recent[i - 1]) : '30 days'}</em></div>
          ))}
        </div>
        <p className="or-small">All time: {funnel.all[0]} messaged · {funnel.all[1]} replied · {funnel.all[2]} offered a check · {funnel.all[3]} booked · {funnel.all[4]} won.</p>
      </div>

      {notice && (
        <div className={`card or-notice ${notice.error ? 'err' : ''}`}>
          {notice.error ? <p>{notice.error}</p> : <>
            <b>Chat with {notice.business} is open.</b>
            <ol><li>Press <kbd>Enter</kbd> to send the message.</li><li>Press <kbd>{MOD}V</kbd>, then <kbd>Enter</kbd>, to send the {VIDEO_LABEL(notice.video)} video.</li></ol>
            <p className="or-small">If {MOD}V doesn't attach it, use <button className="link-btn" onClick={() => window.desktop.outreach.reveal(notice.video)}>Show in {FILE_MGR}</button> and drag the video into the chat.</p>
          </>}
          <button className="link-btn" onClick={() => setNotice(null)}>Done</button>
        </div>
      )}

      <div className="or-grid">
        <div className="card or-next">
          <div className="or-tabs">
            <button className={`btn-ghost ${niche === 'all' ? 'on' : ''}`} onClick={() => { setNiche('all'); setDraft(null); }}>All</button>
            {cfg.niches.map(n => <button key={n.id} className={`btn-ghost ${niche === n.id ? 'on' : ''}`} onClick={() => { setNiche(n.id); setDraft(null); }}>{n.label}{n.share ? ` · ${n.share}/day` : ''}</button>)}
          </div>
          {!cur ? (
            <div className="or-empty">
              <p>No one left to message{niche !== 'all' ? ' in this niche' : ''}.</p>
              <p className="or-small">Find businesses in Sales → Finder (free, by town), or add one by hand in Deals.</p>
            </div>
          ) : (<>
            <div className="or-who">
              <h3>{cur.l.businessName}</h3>
              <div className="or-meta">{[cur.l.businessType, cur.l.location].filter(Boolean).join(' · ')} · <span className="or-niche">{(cfg.niches.find(n => n.id === curNiche) || { label: 'Other' }).label}</span>{cur.l.googleRating ? ` · ${cur.l.googleRating}★` : ''}{cur.l.websiteUrl ? '' : ' · no website'}</div>
              {cur.q?.research?.model && <p className="or-small">{cur.q.research.model}{cur.q.research.best ? ` Best first: ${cur.q.research.best}.` : ''} <i>(For the free check, not for this message.)</i></p>}
            </div>
            <textarea className="input or-msg" rows={5} value={msg} onChange={e => setDraft(e.target.value)}/>
            {window.desktop?.outreach ? (
              <div className={`or-video ${withVideo ? 'on' : ''}`}>
                <label className="or-vcheck"><input type="checkbox" checked={withVideo} disabled={!vid} onChange={e => setAttach(e.target.checked)}/> Send the ad video too</label>
                <select className="input" value={vid || ''} onChange={e => { setVidPick(e.target.value); setAttach(true); }} disabled={!videoChoices.length}>
                  {!vid && <option value="">No videos found</option>}
                  {videoChoices.map(f => <option key={f} value={f}>{VIDEO_LABEL(f)}</option>)}
                </select>
                {vid && <button className="link-btn" onClick={() => window.desktop.outreach.reveal(vid)}>Show in {FILE_MGR}</button>}
                <span className="or-small">{withVideo ? `Adds a line about the video. After the chat opens: Enter, then ${MOD}V and Enter.` : 'Text only. A first message reads best as one person writing to another.'}</span>
              </div>
            ) : null}
            <div className="or-actions">
              {landline ? <>
                <button className="btn-primary" onClick={() => sendCur('call')}>Call (landline)</button>
                <button className="btn-ghost" onClick={() => sendCur('wa')}>WhatsApp anyway</button>
              </> : <>
                <button className="btn-primary" onClick={() => sendCur('wa')}>Send on WhatsApp</button>
                <button className="btn-ghost" onClick={() => sendCur('call')}>Call instead</button>
              </>}
              <button className="btn-ghost" onClick={skip}>{cur.kind === 'jaxon' ? 'Not a fit' : 'Skip for now'}</button>
              <span className="or-small">{next.length - 1} more waiting</span>
            </div>
            {landline && <p className="or-small">On the call: "Hi, Jadan from a small software studio in Mandeville. I'm doing free 15-minute checks for a few {nicheCfg(cfg, curNiche).plural} in {cur.l.location || 'the area'}: how {nicheCfg(cfg, curNiche).flow} come in and 2 or 3 things to fix. Could I stop by this week?"</p>}
          </>)}
        </div>

        <div className="or-side">
          {(toOffer.length > 0 || offered.length > 0 || booked.length > 0) && <div className="card or-steps">
            <div className="or-h"><h3>Replied: get the free check booked</h3><span className="or-small">{toOffer.length + offered.length + booked.length}</span></div>
            {toOffer.map(l => (
              <div key={l.id} className="or-fu">
                <div><b>{l.businessName}</b><span className="or-small">Replied {l.repliedOn || ''}. Offer the free 15-minute check.</span></div>
                <div className="or-fu-b">
                  <button className="btn-primary" onClick={() => sendOffer(l)}>Send the offer</button>
                  <button className="link-btn" onClick={() => notNow(l)}>Not now</button>
                </div>
              </div>
            ))}
            {offered.map(l => (
              <div key={l.id} className="or-fu">
                <div><b>{l.businessName}</b><span className="or-small">Offered {l.consultOfferedOn}. When they say yes, book it.</span></div>
                <div className="or-fu-b">
                  {bookFor === l.id ? <>
                    <input className="input" type="date" min={todayStr} value={bookDate} onChange={e => setBookDate(e.target.value)}/>
                    <button className="btn-primary" disabled={!bookDate} onClick={() => bookCheck(l)}>Book</button>
                    <button className="link-btn" onClick={() => setBookFor(null)}>Cancel</button>
                  </> : <>
                    <button className="btn-ghost" onClick={() => { setBookFor(l.id); setBookDate(''); }}>Booked</button>
                    <button className="link-btn" onClick={() => notNow(l)}>Not now</button>
                    <button className="link-btn" onClick={() => noThanks(l)}>No</button>
                  </>}
                </div>
              </div>
            ))}
            {booked.map(l => (
              <div key={l.id} className="or-fu">
                <div><b>{l.businessName}</b><span className={`or-small ${l.consultDate < todayStr ? 'bad' : ''}`}>Free check {l.consultDate === todayStr ? 'today' : l.consultDate < todayStr ? `was on ${l.consultDate}` : `on ${l.consultDate}`}</span></div>
                <div className="or-fu-b">
                  <button className="btn-ghost" onClick={() => checkDone(l)}>Done: send proposal</button>
                  {onOpenDeal && <button className="link-btn" onClick={() => onOpenDeal(l.id)}>Open</button>}
                </div>
              </div>
            ))}
          </div>}

          {steps.length > 0 && <div className="card or-steps">
            <div className="or-h"><h3>Deals with a step due</h3><span className="or-small">{steps.length}</span></div>
            {steps.slice(0, 10).map(l => (
              <button key={l.id} className="or-step" onClick={() => onOpenDeal && onOpenDeal(l.id)}>
                <b>{l.businessName}</b>
                <span className="or-small">{l.status === 'Demo Sent' ? 'Proposal' : l.status} · {l.nextAction || 'Next step'}{l.nextActionDate < todayStr ? ` · ${Math.round((new Date(todayStr) - new Date(l.nextActionDate)) / 864e5)}d late` : ''}</span>
              </button>
            ))}
          </div>}

          <div className="card">
            <div className="or-h"><h3>Follow-ups due</h3><span className="or-small">{due.length}{nudgedToday ? ` · ${nudgedToday} sent today` : ''}</span></div>
            {due.length === 0 && <p className="or-small">None due today.</p>}
            {due.length > 0 && <p className="or-small">Oldest first. Send about 20 a day at most, spread out, to keep your number safe.</p>}
            {due.slice(0, 12).map(l => (
              <div key={l.id} className="or-fu">
                <div><b>{l.businessName}</b><span className="or-small">{(l.followUps || 0) === 0 ? 'Nudge 1: the free check' : 'Nudge 2: last note'} · messaged {l.firstContactedOn || l.lastContacted}</span></div>
                <div className="or-fu-b">
                  <button className="btn-ghost" onClick={() => followed(l)}>Nudge</button>
                  <button className="btn-ghost" onClick={() => markReplied(l)}>They replied</button>
                  <button className="link-btn" onClick={() => noThanks(l)}>No</button>
                </div>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="or-h"><h3>Log another touch</h3><span className="or-small">counts toward today</span></div>
            <div className="or-touch">
              <input className="input" placeholder="Business or person" value={touch.businessName} onChange={e => setTouch(t => ({ ...t, businessName: e.target.value }))} onKeyDown={e => e.key === 'Enter' && logTouch()}/>
              <select className="input" value={touch.channel} onChange={e => setTouch(t => ({ ...t, channel: e.target.value }))}>{['Walk-in', 'Call', 'Email', 'Warm contact', 'Partner intro', 'LinkedIn'].map(c => <option key={c}>{c}</option>)}</select>
              <select className="input" value={touch.niche} onChange={e => setTouch(t => ({ ...t, niche: e.target.value }))}>{[...cfg.niches.map(n => [n.id, n.label]), ['other', 'Other']].map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
              <input className="input" placeholder="Phone (optional)" value={touch.phone} onChange={e => setTouch(t => ({ ...t, phone: e.target.value }))}/>
              <button className="btn-primary" onClick={logTouch}>Log it</button>
            </div>
          </div>

          <div className="card">
            <div className="or-h"><h3>Which niche answers</h3><span className="or-small">reply rate</span></div>
            <table className="or-board"><thead><tr><th>Niche</th><th>Sent</th><th>Replied</th><th>Checks</th><th>Won</th><th>%</th></tr></thead>
              <tbody>{board.map(r => <tr key={r.id}><td>{r.label}</td><td>{r.sent}</td><td>{r.replied}</td><td>{r.checks}</td><td>{r.won}</td><td>{r.sent ? Math.round(r.replied / r.sent * 100) : 0}%</td></tr>)}</tbody></table>
            <p className="or-small">After about 100 messages in a niche, keep the one that replies and drop the one that does not.</p>
          </div>

          <div className="card">
            <div className="or-h"><h3>Messages</h3><button className="link-btn" onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Edit'}</button></div>
            {edit ? <OutreachSettings cfg={cfg} onSave={p => saveCfg(settings, { ...p, msgVersion: MSG_VERSION })}/> : <p className="or-small">Daily target {target}. First message: a question, no links. Replied: the free-check offer. Day 3: the offer again. Day 8: a last note with your site.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function OutreachSettings({ cfg, onSave }) {
  const [f, setF] = useState({ target: cfg.target, links: cfg.links, first: cfg.first, ask: cfg.ask, consult: cfg.consult, follow1: cfg.follow1, follow2: cfg.follow2, offer: cfg.offer, offerUntil: cfg.offerUntil });
  const s = (k, v) => setF(x => ({ ...x, [k]: v }));
  return (
    <div className="or-set">
      <p className="or-small">Fill-ins: {'{first}'} first name, {'{business}'}, {'{hook}'} a fact from Google (rating, no website), {'{ask}'} the niche's question, {'{plural}'} e.g. "hardware stores", {'{flow}'} e.g. "orders", {'{town}'}.</p>
      <label>Daily target<input className="input" type="number" min="1" value={f.target} onChange={e => s('target', Number(e.target.value) || 20)}/></label>
      <label>First message<textarea className="input" rows={3} value={f.first} onChange={e => s('first', e.target.value)}/></label>
      <label>Default question ({'{ask}'})<input className="input" value={f.ask} onChange={e => s('ask', e.target.value)}/></label>
      <label>When they reply: the free-check offer<textarea className="input" rows={4} value={f.consult} onChange={e => s('consult', e.target.value)}/></label>
      <label>Follow-up 1 (day 3)<textarea className="input" rows={3} value={f.follow1} onChange={e => s('follow1', e.target.value)}/></label>
      <label>Follow-up 2 (day 8, last)<textarea className="input" rows={2} value={f.follow2} onChange={e => s('follow2', e.target.value)}/></label>
      <label>Links line (kept for reference)<input className="input" value={f.links} onChange={e => s('links', e.target.value)}/></label>
      <label>Offer line (added to first messages until the date)<input className="input" value={f.offer} onChange={e => s('offer', e.target.value)}/></label>
      <label>Offer ends<input className="input" type="date" value={f.offerUntil} onChange={e => s('offerUntil', e.target.value)}/></label>
      <button className="btn-primary" onClick={() => onSave(f)}>Save</button>
    </div>
  );
}

// The Sales section's tabs: Today (send and follow up), Deals (the board), Finder (JAXON)
export function SalesBar({ tab, onTab, leads = [], queue = [], settings = [], todayStr, finder = true }) {
  const cfg = outreachCfg(settings);
  const open = leads.filter(l => ['New', 'Contacted', 'Replied', 'Meeting', 'Demo Sent', 'Negotiating'].includes(l.status)).length;
  const found = queue.filter(q => q.status === 'pending' && q.action === 'ADD_LEAD').length;
  const calls = callCfg(settings);
  const tabs = [['calls', 'Calls', `${callsOn(leads, todayStr)}/${isSunday(todayStr) ? 0 : calls.target}`], ['finder', 'Finder', leads.filter(l => l.status === 'New').length],
    ['today', 'WhatsApp', `${sentOn(leads, todayStr)}/${isSunday(todayStr) ? 0 : cfg.target}`], ['deals', 'Deals', open], ...(finder ? [['jaxon', 'JAXON', found]] : [])];
  return (
    <div className="sales-bar" role="tablist">
      {tabs.map(([id, label, n]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => onTab(id)}>{label}<span>{n}</span></button>)}
    </div>
  );
}
