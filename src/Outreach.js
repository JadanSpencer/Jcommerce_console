// ─── OUTREACH: twenty businesses a day, one click each ───────────────────────
// Who to message next (JAXON's researched finds, then New leads in Pipeline),
// the message ready to send (no demos: a link to j-commerce.online and the
// socials), follow-ups that are due, and which niche answers. Settings live in
// settings/outreach. A lead's first message stamps firstContactedOn.
import React, { useEffect, useMemo, useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import './Outreach.css';
import { isSunday, plus } from './walkRules';

export const OUTREACH_DEFAULTS = {
  target: 20,
  offerUntil: '2026-11-30',
  links: 'Our work: j-commerce.online · Instagram @jcommerceandtech · TikTok @jc_and_tech',
  niches: [
    { id: 'distributors', label: 'Distributors & wholesale', share: 14, match: 'wholesale|distribut|supplier|packaging|warehouse|importer|depot',
      pitch: 'ordering and stock systems for Jamaican distributors: orders from WhatsApp or your reps go straight into stock, credit limits and invoices, and deliveries are tracked' },
    { id: 'schools', label: 'Private schools', share: 6, match: 'school|academy|prep|preparatory|kindergarten|basic school|college|institute',
      pitch: 'systems for Jamaican schools: bus check-in with alerts to parents, fees and notices in one place, and updates on WhatsApp' },
    { id: 'pharmacies', label: 'Pharmacies', share: 0, match: 'pharma|drug|chemist|medical supply',
      pitch: 'systems for pharmacies: refill reminders on WhatsApp, stock and expiry tracking, and orders for delivery' },
    { id: 'hardware', label: 'Hardware stores', share: 0, match: 'hardware|building suppl|lumber|plumbing|electrical suppl|paint|block factory',
      pitch: 'systems for hardware stores: find any item with its aisle and bin, contractor quotes in minutes, credit accounts and limits, and deliveries to site' },
    { id: 'supermarkets', label: 'Supermarkets', share: 0, match: 'supermarket|grocery|mini ?mart|food store|wholesale grocer',
      pitch: 'systems for supermarkets: every sale updates stock, reorders before you run out, expiry alerts, and online orders picked and packed' },
    { id: 'restaurants', label: 'Restaurants', share: 0, match: 'restaurant|grill|jerk|cook ?shop|eatery|pizza|chicken|fast food|kitchen|bar & grill',
      pitch: 'systems for restaurants: table ordering, one kitchen screen for every order, bookings, and specials that fill the quiet hours' },
    { id: 'cafes', label: 'Cafés & bakeries', share: 0, match: 'caf[eé]|coffee|bakery|pastry|juice|smoothie|ice cream|dessert',
      pitch: 'systems for cafés: order ahead, loyalty that brings regulars back, and a simple counter screen' },
    { id: 'salons', label: 'Salons & barbers', share: 0, match: 'salon|barber|beauty|spa|nail|lash|braid|hair',
      pitch: 'systems for salons and barbers: online booking, deposits and reminders that cut no-shows, and a walk-in line customers watch from home' },
    { id: 'hotels', label: 'Hotels & guesthouses', share: 0, match: 'hotel|guest ?house|villa|motel|resort|\\binn\\b|apartment|lodge|suites|airbnb',
      pitch: 'systems for hotels and guesthouses: direct bookings on your own site, one calendar for Airbnb and Booking.com, check-in messages, and housekeeping' },
  ],
  first: 'Hi{first}, Jadan here from Jcommerce & Tech in Mandeville. {hook}We build {pitch}. Would a 10-minute call this week be worth it for {business}?',
  follow1: 'Hi{first}, just checking you saw my message. Happy to show you in 10 minutes how it would work for {business}, whenever suits you.',
  follow2: 'Hi{first}, last note from me. If it is ever useful, our work is at j-commerce.online. All the best with {business}.',
  offer: 'Until 30 November, every new system comes with a custom AI assistant at no extra cost.',
};

const waDigits = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? `1${d}` : d.length === 7 ? `1876${d}` : d; };
const waHref = (p, text) => `https://wa.me/${waDigits(p)}?text=${encodeURIComponent(text)}`;
const firstName = n => { const f = String(n || '').trim().split(/\s+/)[0]; return f && !/^(the|mr|mrs|ms|dr)\.?$/i.test(f) ? ` ${f}` : ''; };
// No demos any more: drop any demo link or "example" line an older draft carries
export const stripDemo = msg => String(msg || '').split('\n').filter(l => !/\/demos\/|quick example|put together a/i.test(l)).join('\n').trim();
export const withLinks = (msg, cfg) => { const m = stripDemo(msg); return /j-commerce\.online/.test(m) ? m : `${m}\n\n${cfg.links}`; };

export function nicheOf(lead, cfg) {
  if (lead.niche) return lead.niche;
  const t = `${lead.businessType || ''} ${lead.businessName || ''}`.toLowerCase();
  const n = cfg.niches.find(x => x.match && new RegExp(x.match, 'i').test(t));
  return n ? n.id : 'other';
}
const fill = (tpl, l, cfg, niche) => tpl
  .replace(/\{first\}/g, firstName(l.contactName))
  .replace(/\{business\}/g, l.businessName || 'your business')
  .replace(/\{pitch\}/g, (cfg.niches.find(n => n.id === niche) || cfg.niches[0]).pitch)
  .replace(/\{hook\}/g, '');

// Saved niches win; niches added to the defaults later still show up
export const outreachCfg = settings => {
  const s = settings.find(x => x.key === 'outreach') || {};
  const saved = s.niches?.length ? s.niches : [];
  const niches = [...saved, ...OUTREACH_DEFAULTS.niches.filter(d => !saved.some(n => n.id === d.id))];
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
  // The niche's ad video goes with the first message (Mac app only)
  const [files, setFiles] = useState([]);
  const [vidPick, setVidPick] = useState(null);
  const [attach, setAttach] = useState(true);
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
  const baseMsg = cur ? (cur.l.outreachDraft ? withLinks(cur.l.outreachDraft, cfg) : withLinks(fill(cfg.first, cur.l, cfg, curNiche), cfg)) : '';
  const offerOn = todayStr <= cfg.offerUntil;
  const msg = draft ?? (offerOn && cfg.offer && !baseMsg.includes(cfg.offer) ? baseMsg.replace(`\n\n${cfg.links}`, ` ${cfg.offer}\n\n${cfg.links}`) : baseMsg);
  const vid = cur ? (vidPick ?? videoFor(curNiche, files)) : null;
  const withVideo = !!(attach && vid && window.desktop?.outreach);
  const msgOut = !withVideo || msg.includes(VIDEO_LINE) ? msg : msg.includes(`\n\n${cfg.links}`) ? msg.replace(`\n\n${cfg.links}`, `\n\n${VIDEO_LINE}\n\n${cfg.links}`) : `${msg}\n\n${VIDEO_LINE}`;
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
    const stamp = { channel: how === 'wa' ? 'WhatsApp' : 'Call', firstContactedOn: todayStr, lastContacted: todayStr, niche: n, outreachDraft: how === 'wa' ? msgOut : msg, ...(sentVideo ? { videoSent: sentVideo } : {}), status: 'Contacted', nextAction: how === 'wa' ? 'Follow up on the WhatsApp message' : 'Follow up on the call', nextActionDate: plus(todayStr, 3), followUps: 0 };
    const act = { date: todayStr, text: how === 'wa' ? `First WhatsApp message sent (site and socials${sentVideo ? `, ${VIDEO_LABEL(sentVideo)} video` : ''}, no demo)` : 'First call made' };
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

  // Follow-ups due: contacted, no reply yet, two nudges at most
  const due = leads.filter(l => l.status === 'Contacted' && l.firstContactedOn && l.nextActionDate && l.nextActionDate <= todayStr && (l.followUps || 0) < 1)
    .sort((a, b) => a.nextActionDate.localeCompare(b.nextActionDate));
  const followMsg = l => withLinks(fill((l.followUps || 0) === 0 ? cfg.follow1 : cfg.follow2, l, cfg, nicheOf(l, cfg)), cfg);
  const followed = async l => {
    window.open(waHref(l.phone, followMsg(l)), '_blank');
    const n = (l.followUps || 0) + 1;
    await onUpdateLead(l.id, { followUps: n, followUpDates: [...(l.followUpDates || []), todayStr], lastContacted: todayStr,
      nextActionDate: plus(todayStr, 60), nextAction: 'Check back in 60 days',
      activity: [...(l.activity || []), { date: todayStr, text: `Follow-up ${n} sent` }] });
  };
  const replied = l => onUpdateLead(l.id, { status: 'Replied', repliedOn: todayStr, nextAction: 'Book the 10-minute call', nextActionDate: todayStr, activity: [...(l.activity || []), { date: todayStr, text: 'They replied' }] });
  const noThanks = l => onUpdateLead(l.id, { status: 'Lost', activity: [...(l.activity || []), { date: todayStr, text: 'Not interested' }] });
  // Every other deal with a step due today (replied, proposal, negotiating, older contacts): one list for all of it
  const dueIds = new Set(due.map(l => l.id));
  const steps = leads.filter(l => ['Contacted', 'Replied', 'Demo Sent', 'Negotiating'].includes(l.status) && l.nextActionDate && l.nextActionDate <= todayStr && !dueIds.has(l.id))
    .sort((a, b) => ['Negotiating', 'Demo Sent', 'Replied', 'Contacted'].indexOf(a.status) - ['Negotiating', 'Demo Sent', 'Replied', 'Contacted'].indexOf(b.status) || a.nextActionDate.localeCompare(b.nextActionDate));

  // Which niche answers: messaged, replied, won
  const board = useMemo(() => {
    const rows = [...cfg.niches.map(n => ({ id: n.id, label: n.label })), { id: 'other', label: 'Other' }].map(r => ({ ...r, sent: 0, replied: 0, won: 0 }));
    leads.filter(l => l.firstContactedOn).forEach(l => {
      const r = rows.find(x => x.id === nicheOf(l, cfg)) || rows[rows.length - 1];
      r.sent++; if (l.repliedOn || repliedStatuses.includes(l.status)) r.replied++; if (l.status === 'Paid') r.won++;
    });
    return rows.filter(r => r.sent || r.id !== 'other');
  }, [leads, cfg]);
  const week = Array.from({ length: 7 }, (_, i) => plus(todayStr, i - 6)).map(d => ({ d, n: sentOn(leads, d), sun: isSunday(d) }));

  return (
    <div className="section outreach">
      <div className="card or-head">
        <div className="or-count"><b>{sent}</b><span>/ {sunday ? 0 : target} today</span></div>
        <div className="or-bar"><i style={{ width: `${Math.min(100, sent / Math.max(1, target) * 100)}%` }}/></div>
        <div className="or-week">{week.map(x => <div key={x.d} className={x.sun ? 'sun' : x.n >= target ? 'hit' : x.n ? 'some' : ''} title={`${x.d}: ${x.n}`}><b>{x.sun ? '·' : x.n}</b><span>{'SMTWTFS'[new Date(x.d + 'T12:00:00').getDay()]}</span></div>)}</div>
        <p className="or-note">{sunday ? 'Sunday: rest from outreach. Follow-ups can wait for tomorrow.' : 'Twenty touches, any channel: warm contacts and partner introductions first, then calls and walk-ins, then WhatsApp (one message, one follow-up at most, to protect your number). No free demos.'}</p>
      </div>

      {notice && (
        <div className={`card or-notice ${notice.error ? 'err' : ''}`}>
          {notice.error ? <p>{notice.error}</p> : <>
            <b>Chat with {notice.business} is open.</b>
            <ol><li>Press <kbd>Enter</kbd> to send the message.</li><li>Press <kbd>⌘V</kbd>, then <kbd>Enter</kbd>, to send the {VIDEO_LABEL(notice.video)} video.</li></ol>
            <p className="or-small">If ⌘V doesn't attach it, use <button className="link-btn" onClick={() => window.desktop.outreach.reveal(notice.video)}>Show in Finder</button> and drag the video into the chat.</p>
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
              <p className="or-small">JAXON finds new businesses every morning (Places search). Add leads by hand in Pipeline, or run a search in JAXON.</p>
            </div>
          ) : (<>
            <div className="or-who">
              <h3>{cur.l.businessName}</h3>
              <div className="or-meta">{[cur.l.businessType, cur.l.location].filter(Boolean).join(' · ')} · <span className="or-niche">{(cfg.niches.find(n => n.id === curNiche) || { label: 'Other' }).label}</span>{cur.l.googleRating ? ` · ${cur.l.googleRating}★` : ''}</div>
              {cur.q?.research?.model && <p className="or-small">{cur.q.research.model}{cur.q.research.best ? ` Best first: ${cur.q.research.best}.` : ''}</p>}
            </div>
            <textarea className="input or-msg" rows={7} value={msg} onChange={e => setDraft(e.target.value)}/>
            {window.desktop?.outreach ? (
              <div className={`or-video ${withVideo ? 'on' : ''}`}>
                <label className="or-vcheck"><input type="checkbox" checked={withVideo} disabled={!vid} onChange={e => setAttach(e.target.checked)}/> Send the ad video</label>
                <select className="input" value={vid || ''} onChange={e => { setVidPick(e.target.value); setAttach(true); }} disabled={!videoChoices.length}>
                  {!vid && <option value="">No videos found</option>}
                  {videoChoices.map(f => <option key={f} value={f}>{VIDEO_LABEL(f)}</option>)}
                </select>
                {vid && <button className="link-btn" onClick={() => window.desktop.outreach.reveal(vid)}>Show in Finder</button>}
                <span className="or-small">{withVideo ? 'Adds a line about the video. After the chat opens: Enter, then ⌘V and Enter.' : 'Text only.'}</span>
              </div>
            ) : <p className="or-small">Sending the ad video works in the Mac app.</p>}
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
          </>)}
        </div>

        <div className="or-side">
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
            <div className="or-h"><h3>Follow-ups due</h3><span className="or-small">{due.length}</span></div>
            {due.length === 0 && <p className="or-small">None due today.</p>}
            {due.slice(0, 12).map(l => (
              <div key={l.id} className="or-fu">
                <div><b>{l.businessName}</b><span className="or-small">One follow-up · first contact {l.firstContactedOn}{l.channel ? ` by ${l.channel.toLowerCase()}` : ''}</span></div>
                <div className="or-fu-b">
                  <button className="btn-ghost" onClick={() => followed(l)}>Nudge</button>
                  <button className="btn-ghost" onClick={() => replied(l)}>They replied</button>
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
            <table className="or-board"><thead><tr><th>Niche</th><th>Sent</th><th>Replied</th><th>Won</th><th>%</th></tr></thead>
              <tbody>{board.map(r => <tr key={r.id}><td>{r.label}</td><td>{r.sent}</td><td>{r.replied}</td><td>{r.won}</td><td>{r.sent ? Math.round(r.replied / r.sent * 100) : 0}%</td></tr>)}</tbody></table>
            <p className="or-small">After about 100 messages in a niche, keep the one that replies and drop the one that does not.</p>
          </div>

          <div className="card">
            <div className="or-h"><h3>Messages</h3><button className="link-btn" onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Edit'}</button></div>
            {edit ? <OutreachSettings cfg={cfg} onSave={p => saveCfg(settings, p)}/> : <p className="or-small">Daily target {target}. {offerOn ? `The free AI assistant offer is added until ${cfg.offerUntil}.` : 'No offer running.'} Every message ends with your site and socials.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function OutreachSettings({ cfg, onSave }) {
  const [f, setF] = useState({ target: cfg.target, links: cfg.links, first: cfg.first, follow1: cfg.follow1, follow2: cfg.follow2, offer: cfg.offer, offerUntil: cfg.offerUntil });
  const s = (k, v) => setF(x => ({ ...x, [k]: v }));
  return (
    <div className="or-set">
      <label>Daily target<input className="input" type="number" min="1" value={f.target} onChange={e => s('target', Number(e.target.value) || 20)}/></label>
      <label>First message ({'{first}'}, {'{business}'}, {'{pitch}'})<textarea className="input" rows={4} value={f.first} onChange={e => s('first', e.target.value)}/></label>
      <label>Follow-up 1<textarea className="input" rows={2} value={f.follow1} onChange={e => s('follow1', e.target.value)}/></label>
      <label>Follow-up 2<textarea className="input" rows={2} value={f.follow2} onChange={e => s('follow2', e.target.value)}/></label>
      <label>Links line<input className="input" value={f.links} onChange={e => s('links', e.target.value)}/></label>
      <label>Offer line<input className="input" value={f.offer} onChange={e => s('offer', e.target.value)}/></label>
      <label>Offer ends<input className="input" type="date" value={f.offerUntil} onChange={e => s('offerUntil', e.target.value)}/></label>
      <button className="btn-primary" onClick={() => onSave(f)}>Save</button>
    </div>
  );
}

// The Sales section's tabs: Today (send and follow up), Deals (the board), Finder (JAXON)
export function SalesBar({ tab, onTab, leads = [], queue = [], settings = [], todayStr, finder = true }) {
  const cfg = outreachCfg(settings);
  const open = leads.filter(l => ['New', 'Contacted', 'Replied', 'Demo Sent', 'Negotiating'].includes(l.status)).length;
  const found = queue.filter(q => q.status === 'pending' && q.action === 'ADD_LEAD').length;
  const tabs = [['today', 'Today', `${sentOn(leads, todayStr)}/${isSunday(todayStr) ? 0 : cfg.target}`], ['deals', 'Deals', open], ...(finder ? [['finder', 'Finder', found]] : [])];
  return (
    <div className="sales-bar" role="tablist">
      {tabs.map(([id, label, n]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => onTab(id)}>{label}<span>{n}</span></button>)}
    </div>
  );
}
