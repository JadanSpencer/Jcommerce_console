// src/OrderDesk.js
// Runner's order desk in the control room (launch: Monday 16 Nov 2026). The owner is
// superadmin here:
//   - every open order at every store, refreshed every few seconds, with what
//     it needs next: the store's yes (answer for it), a runner (give it to
//     one, or take it yourself), the next step, or payment at the door;
//   - the launch plan: which stores open, a readiness list that checks itself,
//     and the Launch button (only the chosen stores open, the first-50 free
//     deliveries switched on); opening and closing any store;
//   - coins with no limit: into anyone's wallet, or an admin runner's stock.
//   - a new order for anyone (an account, or a guest from a phone number):
//     someone calls or WhatsApps a KFC order, you place it here;
//   - what's open on an order in progress (Runner functions/src/orderHelp.ts):
//     an item that isn't there and the customer's new list, a cancel request,
//     giving it back or calling it off, for the runner or the customer.
// Pay on delivery is PAID first, DELIVERED after (since 26 Nov 2026).
// Every change goes through Runner's checked ownerAction endpoint
// (functions/src/owner.ts) and is logged there.

import React, { useEffect, useMemo, useState } from 'react';
import { J, jmTime } from './runnerOps';
import { SkPerson, SkSection } from './Skeleton';

const POLL_MS = 8000;
const STEP = { pending: 'Waiting', accepted: 'Runner has it', picking_up: 'At the store', on_the_way: 'On the way' };
const NEXT_WORD = { accepted: 'Mark: at the store', picking_up: 'Mark: on the way', on_the_way: 'Mark: delivered' };
const PAY = o => (o.paymentMethod === 'cash' ? (o.fulfilment === 'pickup' ? 'Cash at the counter' : 'Pay on delivery') : o.paymentMethod === 'tokens' ? 'Runner coins' : o.paymentMethod === 'card' ? 'Card' : 'Not chosen');
const LAUNCH_MATCH = /mother|nardo/i;
// Launch day (owner, 11 Nov 2026): Monday 16 November 2026. The venture's own
// launch date in the console wins if it is set to a later day.
export const LAUNCH_DAY = '2026-11-16';
const STORE_ANSWER_WARN_MS = 3 * 60 * 1000;
export const dayWords = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('en-JM', { weekday: 'long', day: 'numeric', month: 'long' });
const todayIso = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // Jamaica has no daylight saving
export const daysTo = iso => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${todayIso()}T12:00:00Z`)) / 864e5);
const minsLeft = at => Math.max(0, Math.ceil((Number(at) - Date.now()) / 60000));
// The console's own runner (Runner functions/src/shared.ts CONSOLE_RUNNER_UID): you take orders from here.
const CONSOLE_RUNNER = 'console_runner';

// The steps on each docket's tracker, and how far an order has got.
const TRACK = { delivery: ['Placed', 'Store', 'Runner', 'At store', 'On the way', 'Delivered'], pickup: ['Placed', 'Store', 'Being made', 'Ready', 'Collected'] };
function progress(o) {
  if (o.fulfilment === 'pickup') return o.status === 'pending' ? (o.verifiedAt ? 1 : 0) : o.readyAt ? 3 : 2;
  if (o.status === 'pending') return !o.verifiedAt ? 0 : Number(o.storeAskedAt) > 0 && !o.storeConfirmedAt ? 1 : 2;
  return { accepted: 3, picking_up: 3, on_the_way: 4 }[o.status] ?? 2;
}
function Track({ o }) {
  const steps = TRACK[o.fulfilment === 'pickup' ? 'pickup' : 'delivery'], at = progress(o);
  // accepted = heading to the store; picking_up = at the store
  const here = o.fulfilment !== 'pickup' && o.status === 'accepted' ? 2.5 : at;
  return (
    <ol className="dk-track" aria-label={`Step: ${steps[Math.floor(here)]}`}>
      {steps.map((w, i) => <li key={w} className={i < here ? 'done' : i === Math.ceil(here) || i === here ? 'now' : ''}><i/><span>{w}</span></li>)}
    </ol>
  );
}

// What an order needs from someone now.
export function stage(o) {
  if (o.cancelRequest?.state === 'asked') return { key: 'answer', word: 'Customer asked to cancel' };
  if (o.change?.state === 'proposed') return { key: 'answer', word: 'New list to confirm' };
  if (o.paymentStatus === 'cash_due' && o.transferReceipt?.state === 'sent') return { key: 'answer', word: 'Transfer receipt to check' };
  if (o.status === 'pending') {
    if (!o.verifiedAt) return { key: 'checking', word: 'Being checked' };
    if (Number(o.storeAskedAt) > 0 && !o.storeConfirmedAt) return { key: 'store', word: 'Needs the store\'s yes' };
    if (o.fulfilment === 'pickup') return { key: 'other', word: 'Waiting' };
    return { key: 'runner', word: 'Needs a runner' };
  }
  if (o.fulfilment === 'pickup') return { key: 'counter', word: o.readyAt ? 'Ready at the counter' : 'Being made' };
  if (o.status === 'on_the_way' && o.paymentStatus === 'cash_due') return { key: 'door', word: 'Collect payment at the door' };
  return { key: 'moving', word: STEP[o.status] || o.status };
}

export default function OrderDesk({ api, project, notify, launchDate = '' }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  const load = async () => {
    const r = await api.desk(project);
    if (!r?.ok) { setErr(r?.error || 'Couldn\'t read Runner'); return; }
    setErr('');
    // New-order alerts come from OrderWatch.js, on every page, so none here (no double alerts).
    setD(r);
  };
  useEffect(() => {
    if (!api?.desk) return undefined;
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [api, project]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (key, body, okText) => {
    if (busy) return;
    setBusy(key); setMsg(null);
    // Several steps in a row (e.g. the store's yes, then Runner team takes it): stop at the first that fails.
    let r = null;
    for (const step of Array.isArray(body) ? body : [body]) {
      r = await api.ownerAction(project, step);
      if (!r?.ok) break;
    }
    setBusy('');
    setMsg(r.ok ? { ok: true, text: okText(r) } : { ok: false, text: r.error });
    if (r.ok) load();
  };

  if (!api?.desk) return <section className="card rc-sec"><p className="rc-small">Quit JCommerce Console with ⌘Q and open it again to load the order desk.</p></section>;
  if (!d) return err
    ? <section className="card rc-sec"><p className="rc-small">{err}</p></section>
    : <div className="desk sk-room" role="status" aria-label="Reading every open order"><SkSection rows={0} tiles={4}/><SkSection rows={3}/><SkSection rows={2}/></div>;

  const runners = d.runners.filter(x => x.verified && x.id !== CONSOLE_RUNNER);
  const mine = d.orders.filter(o => o.dasherId === CONSOLE_RUNNER);
  const groups = [
    ['answer', 'Needs an answer', 'A customer asked to cancel, or sent a new list after something wasn\'t there. The runner answers in the app; answer for them if they can\'t.'],
    ['store', 'Needs the store\'s yes', 'Call the store, then answer for it. Stores with a tablet answer themselves, but you can answer for any store.'],
    ['runner', 'Needs a runner', 'Take it yourself, or give it to a runner who is free.'],
    ['door', 'Collect payment at the door', 'Pay on delivery: record what happened when it arrived.'],
    ['moving', 'With a runner', 'Move it on if the runner can\'t, or if you are the runner.'],
    ['counter', 'Pickups at the counter', 'The store marks these ready and takes the cash.'],
    ['checking', 'Being checked', 'Runner\'s server is pricing these. They move on by themselves in a few seconds.'],
    ['other', 'Waiting', ''],
  ];
  const byStage = Object.fromEntries(groups.map(([k]) => [k, []]));
  // Runner team's own runs sit in their own panel at the top, not in the trays.
  d.orders.filter(o => o.dasherId !== CONSOLE_RUNNER).forEach(o => byStage[stage(o).key].push(o));
  const needsYou = byStage.answer.length + byStage.store.length + byStage.runner.length + byStage.door.length
    + mine.filter(o => ['answer', 'door'].includes(stage(o).key)).length;
  const online = runners.filter(x => x.online).length;
  const openStores = d.stores.filter(x => x.open).length;
  // The answer clock keeps moving between reads.
  const soon = byStage.store.filter(o => o.storeAnswerBy && Number(o.storeAnswerBy) - Date.now() < STORE_ANSWER_WARN_MS).length;

  return (
    <div className="desk">
      <NewOrder api={api} project={project} onPlaced={load}/>

      <section className="card rc-sec">
        <header><span className={`rc-dot ${d.orders.length ? 'look' : 'good'}`}/><h3>Order desk</h3>
          <span className="rc-quiet">{d.orders.length} open · updated {jmTime(d.at)}{err ? ` · last read failed: ${err}` : ''}</span></header>
        <div className="desk-tiles">
          <div className={needsYou ? 'look' : ''}><b>{needsYou}</b><span>need you now</span></div>
          <div><b>{d.orders.length}</b><span>open orders</span></div>
          <div className={online ? '' : 'look'}><b>{online}</b><span>runners online</span></div>
          <div><b>{openStores}</b><span>stores open</span></div>
          <div><b>{d.offer.given}/{d.offer.max}</b><span>free deliveries {d.offer.on ? 'used' : '(off)'}</span></div>
        </div>
        {soon > 0 && <div className="rc-note rc-bad">{soon} order{soon === 1 ? '' : 's'} will be cancelled within 3 minutes unless the store answers. Answer for the store below.</div>}
        {d.transfersToCheck > 0 && <p className="rc-small">{d.transfersToCheck} door transfer{d.transfersToCheck === 1 ? '' : 's'} to check in Runner admin (Bank transfers).</p>}
        {msg && <div className={`rc-note ${msg.ok ? '' : 'rc-bad'}`}>{msg.text}</div>}
        {mine.length > 0 && (
          <div className="desk-mine">
            <header><b>Your runs · {mine.length}</b><span>Runner team, as customers see it. Move each one on as you go; cash you collect is Runner's own, so nothing is owed.</span></header>
            {mine.map(o => <DeskOrder key={o.id} o={o} k={stage(o).key} runners={runners} busy={busy} act={act} api={api} project={project}/>)}
          </div>
        )}
        {!d.orders.length && <p className="rc-small">No open orders right now. New ones show here within a few seconds, with a desktop alert.</p>}
        {groups.filter(([k]) => byStage[k].length).map(([k, title, help]) => (
          <div key={k} className={`desk-group tray-${k}`}>
            <h4 className="tray"><span>{title}</span><b>{byStage[k].length}</b></h4>
            {help && <p className="rc-small">{help}</p>}
            {byStage[k].map(o => <DeskOrder key={o.id} o={o} k={k} runners={runners} busy={busy} act={act} api={api} project={project}/>)}
          </div>
        ))}
      </section>

      <Launch d={d} api={api} project={project} busy={busy} setBusy={setBusy} setMsg={setMsg} act={act} load={load} launchDate={launchDate} runners={runners}/>

      <Asks d={d} busy={busy} act={act}/>

      <Coins api={api} project={project}/>
    </div>
  );
}

export function DeskOrder({ o, k, runners, busy, act, api, project }) {
  const [runner, setRunner] = useState('');
  const [ref, setRef] = useState('');
  const pick = runner;
  const b = key => busy === `${key}${o.id}`;
  // The reason is typed here: the Mac app has no pop-up to type into.
  const [why, setWhy] = useState(null);
  const cancel = () => {
    if (why === null) { setWhy(''); return; }
    if (why.trim().length >= 3) act(`c${o.id}`, { action: 'cancelOrder', orderId: o.id, reason: why.trim() }, () => `#${o.code} cancelled.`);
  };
  const left = k === 'store' && o.storeAnswerBy && !o.storeConfirmedAt ? minsLeft(o.storeAnswerBy) : null;
  const mine = o.dasherId === CONSOLE_RUNNER;
  const [more, setMore] = useState(false);
  const help = (key, sub, extra, ok) => act(`${key}${o.id}`, { action: 'orderHelp', sub, orderId: o.id, ...extra }, ok);
  return (
    <div className={`desk-order docket ${k}`}>
      <div className="dk-head">
        <span className="dk-code">#{o.code}</span>
        <span className="dk-store">{o.storeName || 'Store'}</span>
        <span className="dk-pay">{PAY(o)}{o.deliveryDiscountJmd ? ' · free delivery' : ''}</span>
        <span className="dk-amt">{J(o.totalAmount)}</span>
      </div>
      <Track o={o}/>
      <p className="rc-why">
        {o.customer} · {o.fulfilment === 'pickup' ? 'Pickup' : o.place || 'No place'} · placed {jmTime(o.createdAt)}
        {o.dasherId ? ` · runner ${mine ? 'you' : (runners.find(x => x.id === o.dasherId)?.name || o.dasherName || 'Runner')}` : ''}
        {left !== null ? ` · store must answer by ${jmTime(o.storeAnswerBy)}` : ''}
      </p>
      {left !== null && <p className={`desk-clock ${left <= 3 ? 'late' : ''}`}>{left ? `${left} min left to answer` : 'Out of time: it is being cancelled'}</p>}
      {o.items.length > 0 && <Lines items={o.items} walkIn={o.walkIn} total={o.totalAmount} cashDue={o.paymentStatus === 'cash_due'}/>}
      {o.studentNote && <p className="rc-why"><b>Note</b> {o.studentNote}</p>}
      {o.releasedAt && o.status === 'pending' && <p className="rc-why"><b>Given back</b> by its runner at {jmTime(o.releasedAt)}; it is open to every runner again.</p>}
      {o.paidAtStatus && o.paymentStatus === 'paid' && o.paymentMethod === 'cash' && <p className="rc-why"><b>Paid</b> {o.paidBy === 'transfer' ? 'by transfer' : 'in cash'}{o.status !== 'on_the_way' ? '; not delivered yet' : '; mark it delivered when it is handed over'}.</p>}
      {o.change && <ChangeBlock o={o} busy={busy} act={act}/>}
      {o.cancelRequest?.state === 'asked' && <CancelAskBlock o={o} busy={busy} act={act}/>}
      {o.paymentStatus === 'cash_due' && o.transferReceipt?.state && <ReceiptBlock o={o} busy={busy} act={act} api={api} project={project}/>}
      {mine && o.chat && <Chat o={o} busy={busy} act={act}/>}
      <div className="rc-row">
        {k === 'store' && <>
          <button className="btn-primary" disabled={!!busy} onClick={() => act(`y${o.id}`, { action: 'answerOrder', orderId: o.id, answer: 'yes' }, () => `#${o.code}: the store said yes${o.fulfilment === 'pickup' ? '' : '. It goes to runners now'}.`)}>{b('y') ? 'Saving…' : 'Store says yes'}</button>
          {o.fulfilment !== 'pickup' && <button className="btn-ghost" disabled={!!busy} onClick={() => act(`yme${o.id}`, [{ action: 'answerOrder', orderId: o.id, answer: 'yes' }, { action: 'assignOrder', orderId: o.id, runnerUid: CONSOLE_RUNNER }], () => `#${o.code}: the store said yes and it is yours (Runner team). Go to ${o.storeName || 'the store'}.`)}>{b('yme') ? 'Taking…' : 'Yes, and I\'ll take it'}</button>}
          <button className="btn-ghost" disabled={!!busy} onClick={() => act(`n${o.id}`, { action: 'answerOrder', orderId: o.id, answer: 'no' }, () => `#${o.code} declined. The customer is told; nothing was charged.`)}>Store can't</button>
        </>}
        {k === 'runner' && <>
          <button className="btn-primary" disabled={!!busy} onClick={() => act(`me${o.id}`, { action: 'assignOrder', orderId: o.id, runnerUid: CONSOLE_RUNNER }, () => `#${o.code} is yours. It is confirmed now: go to ${o.storeName || 'the store'}.`)}>{b('me') ? 'Taking…' : 'Take it myself'}</button>
          <select className="input" value={pick} onChange={e => setRunner(e.target.value)} aria-label="Runner">
            <option value="">or give it to…</option>
            {runners.map(x => <option key={x.id} value={x.id} disabled={x.busy}>{x.name}{x.online ? ' · online' : ''}{x.busy ? ' · busy' : ''}</option>)}
          </select>
          <button className="btn-ghost" disabled={!!busy || !pick} onClick={() => act(`a${o.id}`, { action: 'assignOrder', orderId: o.id, runnerUid: pick }, () => `#${o.code} given to ${runners.find(x => x.id === pick)?.name || 'the runner'}. It is confirmed now.`)}>{b('a') ? 'Giving…' : 'Give it'}</button>
        </>}
        {(k === 'moving' || k === 'answer') && canAdvance(o) &&
          <button className="btn-primary" disabled={!!busy} onClick={() => act(`m${o.id}`, { action: 'advanceOrder', orderId: o.id }, () => `#${o.code}: ${NEXT_WORD[o.status].replace('Mark: ', '')}.`)}>{b('m') ? 'Saving…' : NEXT_WORD[o.status]}</button>}
        {/* Pay on delivery: paid first (a transfer can be checked any time on the run), delivered after. */}
        {((o.paymentStatus === 'cash_due' && o.fulfilment !== 'pickup' && o.dasherId && !o.change) || (k === 'counter' && o.paymentStatus === 'cash_due')) && <>
          {(k === 'door' || k === 'counter') && <button className="btn-primary" disabled={!!busy} onClick={() => act(`p${o.id}`, { action: 'doorPaid', orderId: o.id, how: 'cash' }, () => k === 'door' ? `#${o.code}: cash paid. The runner holds the cash; mark it delivered when it is handed over.` : `#${o.code}: cash paid at the counter, collected.`)}>{b('p') ? 'Saving…' : 'Cash paid'}</button>}
          {k !== 'counter' && <>
            <input className="input" placeholder="Transfer reference" value={ref} onChange={e => setRef(e.target.value)} aria-label="Transfer reference"/>
            <button className="btn-ghost" disabled={!!busy || ref.trim().length < 3} onClick={() => act(`t${o.id}`, { action: 'doorPaid', orderId: o.id, how: 'transfer', reference: ref.trim() }, () => `#${o.code}: paid by transfer. Check the bank, then mark it in Runner admin. Mark it delivered when it is handed over.`)}>Paid by transfer</button>
          </>}
          {(k === 'door' || k === 'counter') && <button className="btn-ghost" disabled={!!busy} onClick={() => {
            // eslint-disable-next-line no-alert
            if (window.confirm('Not paid? The order is cancelled and logged, and they can no longer pay on delivery.')) act(`x${o.id}`, { action: 'doorPaid', orderId: o.id, how: 'none' }, () => `#${o.code}: not paid, logged.`);
          }}>Not paid</button>}
        </>}
        {o.status === 'pending' && !o.confirmedAt && why === null && <button className="btn-ghost" disabled={!!busy} onClick={cancel}>Cancel order</button>}
        {o.dasherId && ['accepted', 'picking_up', 'on_the_way'].includes(o.status) && <button className="btn-ghost" disabled={!!busy} onClick={() => help('ph', 'phone', {}, r => `${o.customer}'s number: ${r.phone}`)}>{b('ph') ? 'Looking up…' : `${o.customer}'s number`}</button>}
        {o.dasherId && ['accepted', 'picking_up', 'on_the_way'].includes(o.status) && !more && <button className="btn-ghost" disabled={!!busy} onClick={() => setMore(true)}>More…</button>}
        {o.status === 'pending' && o.confirmedAt && why === null && <button className="btn-ghost" disabled={!!busy} onClick={() => help('cc', 'cancel', { note: 'Cancelled from the console' }, () => `#${o.code} cancelled. Anything paid comes back.`)}>{b('cc') ? 'Cancelling…' : 'Cancel order'}</button>}
      </div>
      {more && <RunMore o={o} runners={runners} busy={busy} act={act} help={help} close={() => setMore(false)}/>}
      {why !== null && (
        <form className="rc-row" onSubmit={e => { e.preventDefault(); cancel(); }}>
          <input className="input" autoFocus maxLength={300} placeholder="Why cancel it? The customer is told; nothing was charged." value={why} onChange={e => setWhy(e.target.value)} aria-label="Reason for cancelling"/>
          <button className="btn-ghost" disabled={!!busy || why.trim().length < 3}>{b('c') ? 'Cancelling…' : 'Cancel the order'}</button>
          <button type="button" className="btn-ghost" onClick={() => setWhy(null)}>Keep it</button>
        </form>
      )}
    </div>
  );
}

/** The next-step button: not while waiting to be paid, not "delivered" before a pay-on-delivery order is paid, not off the store while a change is open. */
function canAdvance(o) {
  const next = { accepted: 'picking_up', picking_up: 'on_the_way', on_the_way: 'delivered' }[o.status];
  if (!next || !o.dasherId || o.ask) return false;
  if (o.paymentMethod && !['paid', 'cash_due'].includes(o.paymentStatus)) return false;
  if (next === 'delivered' && o.paymentStatus !== 'paid') return false;
  if (o.change && next !== 'picking_up') return false;
  return true;
}

// Every item with its price: what the runner pays at the counter, and what to collect.
function Lines({ items, walkIn, total, cashDue }) {
  const food = items.reduce((t, i) => t + (i.total || 0), 0);
  return (
    <div className="dk-block dk-lines">
      {items.map((i, n) => (
        <div key={n} className="dk-line"><span><b>{i.quantity} ×</b> {i.name}{i.options ? <em> · {i.options}</em> : null}</span><span>{J(i.total)}</span></div>
      ))}
      <div className="dk-line sum"><span>{walkIn ? 'Food at the counter' : 'Food'}</span><span>{J(food)}</span></div>
      <div className="dk-line sum"><span>{cashDue ? 'Collect from the customer' : 'Total'}</span><span>{J(total)}</span></div>
    </div>
  );
}

// Something isn't there (Runner functions/src/orderHelp.ts): what's missing, then the customer's new list.
function ChangeBlock({ o, busy, act }) {
  const c = o.change;
  const help = (key, sub, extra, ok) => act(`${key}${o.id}`, { action: 'orderHelp', sub, orderId: o.id, ...extra }, ok);
  const b = key => busy === `${key}${o.id}`;
  if (c.state === 'proposed' && c.proposal) {
    const diff = c.proposal.totalAmount - o.totalAmount;
    return (
      <div className="dk-block dk-open">
        <p className="rc-why"><b>New list from {o.customer}</b> (not there: {c.missing.join(', ')}). New total {J(c.proposal.totalAmount)}{diff ? ` (${diff > 0 ? '+' : '−'}${J(Math.abs(diff))})` : ''}.</p>
        <Lines items={c.proposal.items} walkIn={o.walkIn} total={c.proposal.totalAmount} cashDue={o.paymentStatus === 'cash_due'}/>
        <div className="rc-row">
          <button className="btn-primary" disabled={!!busy} onClick={() => help('cy', 'answerChange', { accept: true }, r => `#${o.code}: new list confirmed, total ${J(r.totalAmount ?? c.proposal.totalAmount)}.`)}>{b('cy') ? 'Confirming…' : 'It\'s there: confirm'}</button>
          <button className="btn-ghost" disabled={!!busy} onClick={() => help('cn', 'answerChange', { accept: false, note: 'Some of that isn\'t there either' }, () => `#${o.code}: sent back to ${o.customer} to pick again.`)}>Not there either</button>
        </div>
      </div>
    );
  }
  return (
    <div className="dk-block dk-open">
      <p className="rc-why"><b>Not there:</b> {c.missing.join(', ')}{c.note ? ` ("${c.note}")` : ''}. Waiting for {o.customer} to pick again or cancel.</p>
      <div className="rc-row">
        <button className="btn-ghost" disabled={!!busy} onClick={() => help('cw', 'withdrawChange', {}, () => `#${o.code}: found it after all; the order stays as it was.`)}>{b('cw') ? 'Saving…' : 'Found it after all'}</button>
      </div>
    </div>
  );
}

// The customer asked to cancel while a runner has it.
// A bank transfer receipt the customer sent in the app (Runner orderHelp.ts sendReceipt).
// Its runner checks it in the app; the desk can check it for them.
const RECEIPT_PROBLEMS = ['Wrong amount', 'Not to Runner\'s account', 'Not from today', 'Can\'t read it'];
function ReceiptBlock({ o, busy, act, api, project }) {
  const r = o.transferReceipt;
  const [img, setImg] = useState(null);
  const [why, setWhy] = useState(null);
  const help = (key, sub, extra, ok) => act(`${key}${o.id}`, { action: 'orderHelp', sub, orderId: o.id, ...extra }, ok);
  useEffect(() => { setImg(null); setWhy(null); }, [r?.messageId]);
  if (r.state === 'rejected') return <p className="rc-why"><b>Receipt sent back</b>{r.note ? `: "${r.note}"` : ''}. Waiting for {o.customer} to send another, or pay cash.</p>;
  if (r.state !== 'sent') return null;
  const show = async () => {
    if (!api?.receiptImage) { setImg({ ok: false, error: 'Quit JCommerce Console with ⌘Q and open it again to see receipts.' }); return; }
    setImg({ loading: true });
    setImg(await api.receiptImage(project, o.id));
  };
  return (
    <div className="dk-block dk-open">
      <p className="rc-why"><b>{o.customer} sent a transfer receipt</b> at {jmTime(r.sentAt)}. Check it shows {J(o.totalAmount)} to Runner's account, today{o.dasherId === CONSOLE_RUNNER ? '' : `; ${o.dasherName || 'the runner'} is checking it too`}.</p>
      {img?.src && <img className="dk-receipt" src={img.src} alt={`Transfer receipt for #${o.code}`}/>}
      {img && !img.src && !img.loading && <p className="rc-small">{img.error}</p>}
      {why === null ? (
        <div className="rc-row">
          {!img?.src && <button className="btn-ghost" disabled={!!busy || img?.loading} onClick={show}>{img?.loading ? 'Loading…' : 'See the receipt'}</button>}
          <button className="btn-primary" disabled={!!busy} onClick={() => act(`rp${o.id}`, { action: 'doorPaid', orderId: o.id, how: 'transfer', receipt: true }, () => `#${o.code}: paid by transfer, with the receipt as proof. Check the bank; mark it delivered when it is handed over.`)}>{busy === `rp${o.id}` ? 'Saving…' : 'It checks out: paid'}</button>
          <button className="btn-ghost" disabled={!!busy} onClick={() => setWhy('')}>It doesn't match</button>
        </div>
      ) : (
        <form className="rc-row" onSubmit={e => { e.preventDefault(); if (why.trim().length >= 3) help('rr', 'rejectReceipt', { note: why.trim() }, () => `#${o.code}: receipt sent back. ${o.customer} is told why.`); }}>
          {RECEIPT_PROBLEMS.map(x => <button type="button" key={x} className={`btn-ghost ${why === x ? 'on' : ''}`} onClick={() => setWhy(x)}>{x}</button>)}
          <input className="input" maxLength={200} placeholder="Or say what's wrong" value={why} onChange={e => setWhy(e.target.value)} aria-label="What doesn't match"/>
          <button className="btn-ghost danger" disabled={!!busy || why.trim().length < 3}>{busy === `rr${o.id}` ? 'Sending…' : 'Send it back'}</button>
          <button type="button" className="btn-ghost" onClick={() => setWhy(null)}>Back</button>
        </form>
      )}
    </div>
  );
}

function CancelAskBlock({ o, busy, act }) {
  const help = (key, sub, extra, ok) => act(`${key}${o.id}`, { action: 'orderHelp', sub, orderId: o.id, ...extra }, ok);
  return (
    <div className="dk-block dk-open">
      <p className="rc-why"><b>{o.customer} asked to cancel</b>{o.cancelRequest.note ? `: "${o.cancelRequest.note}"` : ''}. Has the runner bought it yet?</p>
      <div className="rc-row">
        <button className="btn-primary" disabled={!!busy} onClick={() => help('ay', 'answerCancel', { agree: true }, () => `#${o.code} cancelled. Anything paid comes back.`)}>Not bought: cancel it</button>
        <button className="btn-ghost" disabled={!!busy} onClick={() => help('an', 'answerCancel', { agree: false, note: 'Already bought' }, () => `#${o.code}: ${o.customer} is told it was already bought.`)}>Already bought</button>
      </div>
    </div>
  );
}

// For the runner, from here: give it back to other runners, or call it off with a reason.
const OFF_REASONS = [['store_closed', 'The store is closed'], ['items_unavailable', 'What was ordered isn\'t there'], ['customer_unreachable', 'The customer isn\'t answering'], ['cant_complete', 'The runner can\'t finish this run']];
function RunMore({ o, runners = [], busy, act, help, close }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [to, setTo] = useState('');
  const b = key => busy === `${key}${o.id}`;
  const mine = o.dasherId === CONSOLE_RUNNER;
  const move = uid => act(`rs${o.id}`, { action: 'reassignOrder', orderId: o.id, runnerUid: uid },
    () => uid === CONSOLE_RUNNER ? `#${o.code} is yours now (Runner team). The runner who had it is told to stop.` : `#${o.code} moved to ${runners.find(x => x.id === uid)?.name || 'the runner'}. Both runners are told.`);
  const off = () => {
    if (!reason || (reason === 'cant_complete' && note.trim().length < 5)) return;
    // eslint-disable-next-line no-alert
    if (window.confirm(`Call off #${o.code}? ${o.customer} is told why and gets back anything they paid.`)) help('off', 'runnerCancel', { reason, note: note.trim() }, () => `#${o.code} called off. ${o.customer} is told.`);
  };
  return (
    <div className="dk-block dk-more">
      <div className="rc-row">
        {!mine && <button className="btn-primary" disabled={!!busy} onClick={() => { if (window.confirm(`Take #${o.code} over as Runner team? ${o.dasherName || 'The runner'} is told to stop.`)) move(CONSOLE_RUNNER); }}>{b('rs') ? 'Taking over…' : 'Take it over (Runner team)'}</button>}
        <select className="input" value={to} onChange={e => setTo(e.target.value)} aria-label="Move it to">
          <option value="">or move it to…</option>
          {runners.filter(x => x.id !== o.dasherId).map(x => <option key={x.id} value={x.id} disabled={x.busy}>{x.name}{x.online ? ' · online' : ''}{x.busy ? ' · busy' : ''}</option>)}
        </select>
        <button className="btn-ghost" disabled={!!busy || !to} onClick={() => move(to)}>Move it</button>
      </div>
      {o.status === 'accepted' && !o.ask && <div className="rc-row">
        <button className="btn-ghost" disabled={!!busy} onClick={() => help('gb', 'release', { note: 'From the console' }, () => `#${o.code} given back: every free runner is offered it now.`)}>{b('gb') ? 'Giving back…' : 'Give it to another runner'}</button>
        <span className="rc-small">Only if nothing was bought yet. It stays confirmed and paid.</span>
      </div>}
      <div className="rc-row">
        <select className="input" value={reason} onChange={e => setReason(e.target.value)} aria-label="Why call it off">
          <option value="">Call it off because…</option>
          {OFF_REASONS.map(([v, w]) => <option key={v} value={v}>{w}</option>)}
        </select>
        <input className="input" maxLength={200} placeholder={reason === 'cant_complete' ? 'What happened? (needed)' : 'Anything to add (optional)'} value={note} onChange={e => setNote(e.target.value)} aria-label="What happened"/>
        <button className="btn-ghost danger" disabled={!!busy || !reason || (reason === 'cant_complete' && note.trim().length < 5)} onClick={off}>{b('off') ? 'Calling off…' : 'Call it off'}</button>
        <button className="btn-ghost" disabled={!!busy} onClick={close}>Close</button>
      </div>
    </div>
  );
}

// ── New order ─────────────────────────────────────────────────────────────
// Someone calls or WhatsApps an order: place it for them. The customer is an
// account (found by email or phone) or a guest made from their name and
// number. Runner's server checks and prices it exactly like an order from the
// app, adds the delivery fee, and it shows on the desk within seconds. A
// walk-in store (KFC, Burger King) goes straight to runners.
const newRequestId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const AREA_WORD = { hall: 'Halls', faculty: 'Faculties', other: 'Other places' };
function NewOrder({ api, project, onPlaced }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(null);       // { stores, points }
  const [menu, setMenu] = useState(null);       // items of the chosen store
  const [storeId, setStoreId] = useState('');
  const [lines, setLines] = useState([]);       // { key, id, name, unit, quantity, groups, picks }
  const [find, setFind] = useState('');
  const [found, setFound] = useState(null);
  const [who, setWho] = useState(null);         // { id, name } or { guest: true }
  const [guest, setGuest] = useState({ name: '', phone: '' });
  const [point, setPoint] = useState('');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState('cash');
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [requestId, setRequestId] = useState(newRequestId);

  useEffect(() => {
    if (!open || form) return;
    api.ownerAction(project, { action: 'orderForm' }).then(r => (r.ok ? setForm(r) : setMsg({ ok: false, text: r.error })));
  }, [open, form, api, project]);
  useEffect(() => {
    if (!storeId) { setMenu(null); return; }
    let live = true;
    setMenu(null); setLines([]);
    api.ownerAction(project, { action: 'orderForm', storeId }).then(r => { if (live) { if (r.ok) setMenu(r.items); else setMsg({ ok: false, text: r.error }); } });
    return () => { live = false; };
  }, [storeId, api, project]);

  const store = form?.stores.find(x => x.id === storeId);
  const unitOf = l => {
    // Variations replace the price, add-ons add (Runner shared.ts priceLine); the server prices it for real.
    let base = l.price, extra = 0;
    l.groups.forEach(g => (l.picks[g.id] || []).forEach(id => { const op = g.options.find(x => x.id === id); if (!op) return; if (g.kind === 'variant') base = op.price; else extra += op.price; }));
    return base + extra;
  };
  const itemsJmd = lines.reduce((t, l) => t + unitOf(l) * l.quantity, 0);
  const count = lines.reduce((t, l) => t + l.quantity, 0);
  const needsPick = lines.find(l => l.groups.some(g => (l.picks[g.id] || []).length < g.min));
  const add = it => setLines(ls => {
    if (!it.groups.length) {
      const same = ls.find(l => l.id === it.id && !l.groups.length);
      if (same) return ls.map(l => (l === same ? { ...l, quantity: Math.min(20, l.quantity + 1) } : l));
    }
    const picks = {};
    it.groups.forEach(g => { if (g.kind === 'variant' && g.options[0]) picks[g.id] = [g.options[0].id]; });
    return [...ls, { key: `${it.id}-${Date.now()}`, id: it.id, name: it.name, price: it.price, quantity: 1, groups: it.groups, picks }];
  });
  const setQty = (key, q) => setLines(ls => (q <= 0 ? ls.filter(l => l.key !== key) : ls.map(l => (l.key === key ? { ...l, quantity: Math.min(20, q) } : l))));
  const pick = (key, g, id) => setLines(ls => ls.map(l => {
    if (l.key !== key) return l;
    const cur = l.picks[g.id] || [];
    const one = g.kind === 'variant' || g.max === 1;
    const next = one ? [id] : cur.includes(id) ? cur.filter(x => x !== id) : (g.max && cur.length >= g.max ? cur : [...cur, id]);
    return { ...l, picks: { ...l.picks, [g.id]: next } };
  }));
  const look = async e => {
    e.preventDefault();
    if (busy || find.trim().length < 4) return;
    setBusy('find'); setFound(null);
    const r = await api.findUser(project, find);
    setBusy('');
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    const students = r.users.filter(u => u.role === 'student');
    setFound(students);
    if (students.length === 1) setWho({ id: students[0].id, name: students[0].name || students[0].email || students[0].phone });
    else if (!students.length && /\d{7}/.test(find.replace(/\D/g, ''))) { setWho({ guest: true }); setGuest(gu => ({ ...gu, phone: find.trim() })); }
  };
  const groupedPoints = useMemo(() => {
    const m = {};
    (form?.points || []).forEach(p => { (m[p.area] = m[p.area] || []).push(p); });
    return Object.entries(m);
  }, [form]);
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (menu || []).filter(i => !q || i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q));
  }, [menu, filter]);
  const ready = (who?.id || (who?.guest && guest.name.trim().length >= 2 && guest.phone.replace(/\D/g, '').length >= 7)) && storeId && lines.length && point && !needsPick;
  const place = async () => {
    if (!ready || busy) return;
    setBusy('place'); setMsg(null);
    const r = await api.ownerAction(project, {
      action: 'placeOrder', requestId, storeId, pointId: point, note: note.trim(), paymentMethod: pay,
      ...(who.id ? { uid: who.id } : { guest: { name: guest.name.trim(), phone: guest.phone.trim() } }),
      items: lines.map(l => ({ id: l.id, quantity: l.quantity, selections: l.groups.map(g => ({ groupId: g.id, optionIds: l.picks[g.id] || [] })).filter(x => x.optionIds.length) })),
    });
    setBusy('');
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    setMsg({ ok: true, text: `#${r.code} placed for ${who.name || guest.name}${r.newGuest ? ' (new guest account)' : ''}. Items ${J(r.itemsJmd)}; Runner adds the delivery fee. ${r.walkIn ? 'It goes straight to runners.' : 'It waits for the store\'s yes.'} It shows on the desk below in a few seconds.` });
    setLines([]); setNote(''); setRequestId(newRequestId());
    onPlaced?.();
  };

  if (!open) {
    return (
      <section className="card rc-sec no-closed">
        <header><span className="rc-dot good"/><h3>New order</h3><span className="rc-quiet">for someone who calls or WhatsApps an order</span></header>
        <div className="rc-row"><button className="btn-primary" onClick={() => setOpen(true)}>Start a new order</button></div>
        {msg && <div className={`rc-note fade-in ${msg.ok ? 'rc-ok' : 'rc-bad'}`} role="status">{msg.text}</div>}
      </section>
    );
  }
  return (
    <section className="card rc-sec no-form fade-in">
      <header><span className="rc-dot look"/><h3>New order</h3><span className="rc-quiet">priced and checked by Runner like any order</span>
        <button className="btn-ghost no-x" onClick={() => setOpen(false)} aria-label="Close the new order">Close</button></header>
      {!form ? <SkSection rows={3}/> : <>
        <div className="no-step"><span className="no-n">1</span><b>Who is it for?</b></div>
        {!who ? <>
          <form className="acct-find" onSubmit={look}>
            <input className="input" placeholder="Their phone number or email" value={find} onChange={e => setFind(e.target.value)} aria-label="Phone or email"/>
            <button className="btn-primary" disabled={busy === 'find' || find.trim().length < 4}>{busy === 'find' ? 'Finding…' : 'Find'}</button>
            <button type="button" className="btn-ghost" onClick={() => setWho({ guest: true })}>No account: new guest</button>
          </form>
          {found && found.length > 1 && <div className="acct-pick">{found.map(u => <button key={u.id} className="acct-mini" onClick={() => setWho({ id: u.id, name: u.name || u.email })}><span>{u.name || u.email}<em>{u.phone || u.email}</em></span></button>)}</div>}
          {found && !found.length && <p className="rc-small">No customer account with exactly that. Make them a guest from their name and number.</p>}
        </> : who.guest ? (
          <div className="rc-row">
            <input className="input" placeholder="Their name" value={guest.name} onChange={e => setGuest({ ...guest, name: e.target.value })} aria-label="Name"/>
            <input className="input" placeholder="Phone, e.g. 876 555 1234" value={guest.phone} onChange={e => setGuest({ ...guest, phone: e.target.value })} aria-label="Phone"/>
            <button className="btn-ghost" onClick={() => setWho(null)}>Find an account instead</button>
          </div>
        ) : (
          <div className="rc-row"><span className="chip gold">{who.name}</span><button className="btn-ghost" onClick={() => { setWho(null); setFound(null); }}>Someone else</button></div>
        )}

        <div className="no-step"><span className="no-n">2</span><b>Store and items</b></div>
        <div className="rc-row">
          <select className="input" value={storeId} onChange={e => setStoreId(e.target.value)} aria-label="Store">
            <option value="">Choose the store…</option>
            {form.stores.map(x => <option key={x.id} value={x.id}>{x.name}{x.open ? '' : ' (closed)'}{x.walkIn ? ' · walk-in' : ''}</option>)}
          </select>
          {menu && <input className="input" placeholder="Search the menu" value={filter} onChange={e => setFilter(e.target.value)} aria-label="Search the menu"/>}
        </div>
        {store && !store.open && <p className="rc-small rc-found">{store.name} is closed. Open it on the desk below first, or the order is turned down.</p>}
        {store?.walkIn && <p className="rc-small">Walk-in: a runner buys it at the counter{store.lineFeeJmd ? `; J$${store.lineFeeJmd} line fee to the runner` : ''}.</p>}
        {storeId && !menu && <SkSection rows={2}/>}
        {menu && (
          <div className="no-menu">
            {shown.map(i => (
              <button key={i.id} className={`no-item ${i.on ? '' : 'off'}`} disabled={!i.on || count >= 20} onClick={() => add(i)} title={i.on ? 'Add' : 'Sold out or switched off'}>
                <span>{i.name}<em>{i.category}{i.groups.length ? ' · choices' : ''}</em></span><b>{i.on ? J(i.price) : 'Not on'}</b>
              </button>
            ))}
            {!shown.length && <p className="rc-small">Nothing matches.</p>}
          </div>
        )}
        {lines.length > 0 && (
          <div className="no-cart">
            {lines.map(l => (
              <div key={l.key} className="no-line">
                <div className="no-line-top">
                  <span className="no-qty"><button onClick={() => setQty(l.key, l.quantity - 1)} aria-label="One less">−</button><b>{l.quantity}</b><button onClick={() => setQty(l.key, l.quantity + 1)} aria-label="One more">+</button></span>
                  <span className="no-name">{l.name}</span><span className="no-price">{J(unitOf(l) * l.quantity)}</span>
                </div>
                {l.groups.map(g => (
                  <div key={g.id} className="no-group"><em>{g.name}{g.min ? ' (choose)' : ''}</em>
                    {g.options.map(op => {
                      const on = (l.picks[g.id] || []).includes(op.id);
                      return <button key={op.id} className={`chip ${on ? 'gold' : ''}`} onClick={() => pick(l.key, g, op.id)}>{op.name}{op.price ? ` ${g.kind === 'variant' ? J(op.price) : `+${J(op.price)}`}` : ''}</button>;
                    })}
                  </div>
                ))}
              </div>
            ))}
            <div className="no-line sum"><span>{count} item{count === 1 ? '' : 's'}</span><span>{J(itemsJmd)} + delivery</span></div>
          </div>
        )}

        <div className="no-step"><span className="no-n">3</span><b>Where, and how they pay</b></div>
        <div className="rc-row">
          <select className="input" value={point} onChange={e => setPoint(e.target.value)} aria-label="Where it goes">
            <option value="">Where does it go?</option>
            {groupedPoints.map(([area, list]) => <optgroup key={area} label={AREA_WORD[area] || area}>{list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
          </select>
          <select className="input" value={pay} onChange={e => setPay(e.target.value)} aria-label="How they pay">
            <option value="cash">Pay on delivery (cash or transfer)</option>
            <option value="tokens">Their Runner coins</option>
          </select>
        </div>
        <div className="rc-row"><input className="input" maxLength={300} placeholder="Note for the runner, e.g. Block C, room 204, call on arrival" value={note} onChange={e => setNote(e.target.value)} aria-label="Note for the runner"/></div>
        {needsPick && <p className="rc-small rc-found">Choose the options for {needsPick.name}.</p>}
        <div className="rc-row">
          <button className="btn-primary" disabled={!ready || !!busy} onClick={place}>{busy === 'place' ? 'Placing…' : `Place the order${lines.length ? ` · ${J(itemsJmd)} + delivery` : ''}`}</button>
        </div>
      </>}
      {msg && <div className={`rc-note fade-in ${msg.ok ? 'rc-ok' : 'rc-bad'}`} role="status">{msg.text}</div>}
    </section>
  );
}

// Launch day. The plan is set here ahead of time (which stores open; saved on
// this Mac), the list underneath checks itself from live data, and one button
// does it: opens only the chosen stores and starts the first free deliveries.
function Launch({ d, api, project, busy, setBusy, setMsg, act, load, launchDate, runners }) {
  const KEY = `rc_launch_stores_${project}`;
  const day = launchDate && launchDate > LAUNCH_DAY ? launchDate : LAUNCH_DAY;
  const [picked, setPicked] = useState(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (Array.isArray(v)) return v; } catch { /* first time */ }
    return null;
  });
  // Until the owner chooses: Mother's and Nardo's (the plan of 10 Nov 2026).
  const ids = (picked ?? d.stores.filter(x => LAUNCH_MATCH.test(x.name)).map(x => x.id)).filter(id => d.stores.some(x => x.id === id));
  const keep = d.stores.filter(x => ids.includes(x.id));
  // Walk-in (no agreement): ask the line fee, J$0 to J$1,000, all to the runner.
  const walkIn = x => {
    if (x.walkIn && !window.confirm(`${x.name}: turn walk-in off? Orders will wait for the store's yes again.`)) return;
    let fee = 0;
    if (!x.walkIn) {
      const v = window.prompt(`${x.name} becomes walk-in: delivery only, runners buy at the counter.\nLine fee added to each delivery, all to the runner (J$0 for none):`, '300');
      if (v === null) return;
      fee = Math.round(Number(String(v).replace(/[^0-9.]/g, '')));
      if (!Number.isFinite(fee) || fee < 0 || fee > 1000) { setMsg({ ok: false, text: 'The line fee is J$0 to J$1,000.' }); return; }
    }
    act(`w${x.id}`, { action: 'storeWalkIn', storeId: x.id, walkIn: !x.walkIn, lineFeeJmd: fee },
      r => r.walkIn ? `${x.name} is walk-in${r.lineFeeJmd ? ` with a J$${r.lineFeeJmd} line fee` : ''}.` : `${x.name} is no longer walk-in.`);
  };
  const toggle = id => {
    const next = ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
    setPicked(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* still works for this visit */ }
  };
  const n = daysTo(day);
  const live = d.offer.on;
  const online = runners.filter(x => x.online).length;
  const noTablet = keep.filter(x => !x.tablet);
  const noAlerts = keep.filter(x => x.tablet && !x.alerts);
  // good: ready. look: works, but know about it. act: fix before launching.
  const checks = [
    keep.length
      ? ['good', `${keep.length} store${keep.length === 1 ? '' : 's'} will open: ${keep.map(x => x.name).join(', ')}`, `Every other store (${d.stores.length - keep.length}) is closed by the Launch button.`]
      : ['act', 'No store is chosen to open', 'Tick at least one store below.'],
    d.bankSet
      ? ['good', 'Runner\'s bank account is entered', 'Customers paying by transfer see it on their order.']
      : ['act', 'Runner\'s bank account isn\'t entered', 'Without it nobody can pay on delivery by transfer, only cash. Enter it: "Is it running" tab → "WhatsApp number and bank account".'],
    ...(noTablet.length ? [['look', `No tablet login: ${noTablet.map(x => x.name).join(', ')}`, 'Its orders wait for you here under "Needs the store\'s yes". Call the store and answer within 10 minutes, or the order is cancelled.']] : []),
    ...(noAlerts.length ? [['look', `Tablet alerts are off: ${noAlerts.map(x => x.name).join(', ')}`, 'The tablet is signed in but won\'t ring for a new order. Open Runner on it and allow notifications, or answer for it here.']] : []),
    ...(keep.length && !noTablet.length && !noAlerts.length ? [['good', 'Every chosen store has a tablet with alerts on', 'They answer their own orders; you can still answer for them here.']] : []),
    online
      ? ['good', `${online} runner${online === 1 ? ' is' : 's are'} online`, `${runners.length} verified in all.`]
      : ['look', 'No runner is online', runners.length ? `${runners.length} verified runner${runners.length === 1 ? '' : 's'}, none online. Orders wait 30 minutes for a runner: give them to one here, or press "Take it myself".` : 'There are no verified runners. You run every order yourself with "Take it myself".'],
    live || !d.orders.length
      ? ['good', live ? 'Free deliveries are running' : 'No test orders are open', live ? `${d.offer.given} of ${d.offer.max} used.` : 'The desk is clear.']
      : ['look', `${d.orders.length} order${d.orders.length === 1 ? ' is' : 's are'} still open`, 'Finish or cancel test orders before launch so they don\'t mix with real ones.'],
    ...(!live && d.offer.given > 0 ? [['look', `${d.offer.given} of the ${d.offer.max} free deliveries are already used`, 'From an earlier switch-on. The count carries on from there.']] : []),
    ...(d.transfersToCheck ? [['look', `${d.transfersToCheck} door transfer${d.transfersToCheck === 1 ? '' : 's'} to check`, 'Runner admin → Bank transfers.']] : []),
  ];
  const blocked = checks.some(c => c[0] === 'act');
  const ready = checks.filter(c => c[0] === 'good').length;
  const launch = () => {
    if (!keep.length) return;
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Launch now?\n\nOpen: ${keep.map(x => x.name).join(', ')}\nClose: every other store (${d.stores.length - keep.length})\nStart the first-${d.offer.max} free deliveries.${d.bankSet ? '' : '\n\nThe bank account is NOT entered: customers can only pay cash on delivery.'}`)) return;
    (async () => {
      setBusy('launch'); setMsg(null);
      const stores = await api.ownerAction(project, { action: 'onlyStoresOpen', storeIds: keep.map(x => x.id) });
      if (!stores.ok) { setBusy(''); setMsg({ ok: false, text: `Nothing changed: ${stores.error}` }); return; }
      const offer = await api.ownerAction(project, { action: 'launchOffer', on: true });
      setBusy('');
      setMsg(offer.ok
        ? { ok: true, text: `Launched. Open: ${keep.map(x => x.name).join(', ')}; ${stores.closed} other stores closed. Free deliveries are on: ${offer.given} of ${offer.max} used.` }
        : { ok: false, text: `Stores done (${stores.closed} closed), but the free deliveries didn't start: ${offer.error}. Press "Start free deliveries only".` });
      load();
    })();
  };
  const when = live ? `live${d.offer.startedAt ? ` since ${jmTime(d.offer.startedAt)}` : ''}` : n > 1 ? `${n} days to go` : n === 1 ? 'tomorrow' : n === 0 ? 'today' : 'launch day has passed';

  return (
    <section className="card rc-sec">
      <header><span className={`rc-dot ${live ? 'good' : blocked ? 'act' : 'look'}`}/><h3>Launch: {dayWords(day)}</h3>
        <span className="rc-quiet">{when} · free deliveries {live ? 'on' : 'off'} · {d.offer.given} of {d.offer.max} used</span></header>
      <div className="launch-board">
        <div className={`launch-count ${live ? 'live' : ''}`}>
          <b>{live ? 'Live' : n > 0 ? n : n === 0 ? 'Today' : 'Past'}</b>
          <span>{live ? `${d.offer.given} of ${d.offer.max} free deliveries used` : n > 0 ? `day${n === 1 ? '' : 's'} to launch` : n === 0 ? 'launch day' : 'the date has passed'}</span>
        </div>
        <div className="launch-meter">
          <p><b>{ready} of {checks.length}</b> checks ready{blocked ? ' · fix the red one before launch' : ready === checks.length ? ' · clear to launch' : ' · the amber ones still work'}</p>
          <div className="meter" role="img" aria-label={`${ready} of ${checks.length} ready`}>{checks.map(([lv, what]) => <i key={what} className={lv}/>)}</div>
        </div>
      </div>
      <p className="rc-small">Set the plan now, then press Launch on the day. Launch opens only the stores you ticked, closes every other store, and starts the free delivery for the first {d.offer.max} people to order. Customers see the places left in the app.</p>

      <h4>Ready for launch?</h4>
      <ul className="desk-checks">
        {checks.map(([lv, what, why]) => <li key={what} className={lv}><span className={`rc-dot ${lv}`}/><div><b>{what}</b><p>{why}</p></div></li>)}
      </ul>

      <div className="rc-row">
        <button className="btn-primary" disabled={!!busy || !keep.length} onClick={launch}>{busy === 'launch' ? 'Launching…' : live ? 'Launch again (re-apply the stores)' : 'Launch now'}</button>
        <button className="btn-ghost" disabled={!!busy} onClick={() => act('offer', { action: 'launchOffer', on: !d.offer.on }, r => `Free deliveries ${r.on ? 'on' : 'off'}: ${r.given} of ${r.max} used.`)}>{d.offer.on ? 'Stop free deliveries' : 'Start free deliveries only'}</button>
      </div>
      {/* Exam-season night runs (the night exams ad): 50 free deliveries from Mother's and Nardo's, 8 pm to 6 am, a new round */}
      <p className="rc-small">
        {d.offer.round
          ? `Free deliveries: ${d.offer.round}, ${d.offer.given} of ${d.offer.max} used${d.offer.storeIds.length ? `, ${d.offer.storeIds.map(id => d.stores.find(x => x.id === id)?.name || id).join(' and ')} only` : ''}${d.offer.nightFrom != null ? `, ${d.offer.nightFrom}:00 to ${d.offer.nightTo}:00` : ''}${d.offer.on ? '' : ' (off)'}.`
          : 'Free deliveries: the launch offer (any store, any time, once per person ever).'}
      </p>
      <div className="rc-row">
        <button className="btn-ghost" disabled={!!busy} onClick={() => {
          const ids = d.stores.filter(x => /mother/i.test(x.name) || /nardo/i.test(x.name)).map(x => x.id);
          act('night', { action: 'launchOffer', on: true, scope: { round: 'exam-nights-2026', storeIds: ids, nightFrom: 20, nightTo: 6 } }, r => `Exam nights on: ${r.given} of ${r.max} used, ${ids.length} stores, 8 pm to 6 am.`);
        }}>{busy === 'night' ? 'Starting…' : "Start exam nights (Mother's + Nardo's, 8 pm–6 am)"}</button>
        {d.offer.round && <button className="btn-ghost" disabled={!!busy} onClick={() => act('plain', { action: 'launchOffer', on: false, scope: null }, () => 'Offer off and back to the plain launch offer.')}>Clear the round</button>}
      </div>

      <h4>Stores</h4>
      <p className="rc-small">Tick the stores that open at launch (kept on this Mac). Open and Close change a store right now. Walk-in is for stores with no agreement (KFC, Burger King, Mother's): orders go straight to runners, who buy at the counter; delivery only; the line fee goes to the runner.</p>
      <ul className="desk-stores">
        {d.stores.map(x => (
          <li key={x.id} className={ids.includes(x.id) ? 'picked' : ''}>
            <label><input type="checkbox" checked={ids.includes(x.id)} onChange={() => toggle(x.id)} aria-label={`Open ${x.name} at launch`}/>
              <i className={`lamp ${x.open ? 'on' : ''}`} aria-hidden="true"/><span className={x.open ? 'good' : ''}>{x.name}</span></label>
            <em>{x.open ? 'Open' : 'Closed'}{x.walkIn ? ` · walk-in${x.lineFeeJmd ? `, line J$${x.lineFeeJmd}` : ''}` : x.tablet ? (x.alerts ? '' : ' · alerts off') : ' · no tablet'}</em>
            <button className="btn-ghost" disabled={!!busy} onClick={() => walkIn(x)} title="Walk-in: no agreement. Runners buy at the counter, delivery only, optional line fee to the runner.">{x.walkIn ? 'Walk-in ✓' : 'Walk-in'}</button>
            <button className="btn-ghost" disabled={!!busy} onClick={() => act(`s${x.id}`, { action: 'storeOpen', storeId: x.id, open: !x.open }, () => `${x.name} is now ${x.open ? 'closed' : 'open'}.`)}>{x.open ? 'Close' : 'Open'}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Runner Asks (Runner functions/src/tasks.ts): tasks students pay runners for,
// coins held until approved. Remove one that breaks the rules (coins back),
// or settle a reported problem (pay the runner, or refund the student).
const ASK_WORDS = { open: 'Waiting for a runner', taken: 'Runner on it', done: 'Done, waiting for approval', disputed: 'Problem reported' };
function Asks({ d, busy, act }) {
  const list = d.tasks || [];
  const remove = t => {
    const reason = window.prompt(`Remove "${t.title}" and give the student their J$${t.priceJmd} back. Why? (they don't see this)`, 'Academic work');
    if (reason && reason.trim().length >= 3) act(`t${t.id}`, { action: 'removeTask', taskId: t.id, reason: reason.trim() }, () => `Removed "${t.title}". Coins returned.`);
  };
  return (
    <section className="card rc-sec">
      <header><span className={`rc-dot ${list.some(t => t.status === 'disputed') ? 'look' : 'good'}`}/><h3>Runner Asks</h3>
        <span className="rc-quiet">{list.length} going</span></header>
      {!list.length && <p className="rc-small">No tasks going. Students post them from Home → Runner Asks; verified runners take them from their Asks tab.</p>}
      <ul className="desk-asks">
        {list.map(t => (
          <li key={t.id} className={t.status === 'disputed' ? 'bad' : ''}>
            <div><b>{t.title}</b><p>{t.place} · J${t.priceJmd.toLocaleString()} (runner J${t.runnerPayJmd.toLocaleString()}) · {t.poster}{t.runner ? ` → ${t.runner}` : ''}</p>
              <p><em>{ASK_WORDS[t.status] || t.status}</em>{t.problem ? ` · "${t.problem}"` : ''}</p></div>
            <div className="rc-row">
              {(t.status === 'done' || t.status === 'disputed') && <>
                <button className="btn-primary" disabled={!!busy} onClick={() => act(`t${t.id}`, { action: 'resolveTask', taskId: t.id, pay: true }, () => `Paid ${t.runner || 'the runner'} for "${t.title}".`)}>Pay runner</button>
                <button className="btn-ghost" disabled={!!busy} onClick={() => act(`t${t.id}`, { action: 'resolveTask', taskId: t.id, pay: false, reason: 'Refunded from the console' }, () => `Refunded "${t.title}".`)}>Refund student</button>
              </>}
              <button className="btn-ghost" disabled={!!busy} onClick={() => remove(t)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The order chat on an order you took: the customer gets it in the app or on WhatsApp.
function Chat({ o, busy, act }) {
  const [text, setText] = useState('');
  const send = e => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    act(`chat${o.id}`, { action: 'orderMessage', orderId: o.id, text: t }, () => `Sent to ${o.customer}.`);
    setText('');
  };
  return (
    <div className="desk-chat">
      {o.chat.length ? o.chat.slice(-8).map((m, i) => <p key={i} className={m.mine ? 'mine' : ''}><b>{m.mine ? 'You' : o.customer}</b> {m.text}</p>)
        : <p className="rc-small">No messages yet.</p>}
      <form className="rc-row" onSubmit={send}>
        <input className="input" maxLength={500} placeholder={`Message ${o.customer}`} value={text} onChange={e => setText(e.target.value)} aria-label="Message the customer"/>
        <button className="btn-ghost" disabled={!!busy || !text.trim()}>Send</button>
      </form>
    </div>
  );
}

// Accounts: find anyone by email or phone, then everything the admin app can do
// to them from here. Runners: verify / reject / back to waiting, and make or
// stop an admin runner. Coins (superadmin, no cap): into their wallet, or as an
// admin runner's stock to sell for cash (they hand the cash in).
const RUNNER_STATUS = { verified: ['good', 'Verified runner'], pending: ['look', 'Waiting to be verified'], rejected: ['act', 'Rejected'] };
const ROLE_WORD = { student: 'Student', dasher: 'Runner', admin: 'Admin', store: 'Store login' };
const initials = u => ((u.name || u.email || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();

function Coins({ api, project }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [who, setWho] = useState(null);
  const [coins, setCoins] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [looking, setLooking] = useState(false);
  const [msg, setMsg] = useState(null);
  const [rejecting, setRejecting] = useState(null);   // null, or the reason being typed
  const look = async e => {
    e.preventDefault();
    if (looking || busy) return;
    setLooking(true); setMsg(null); setWho(null); setFound(null); setRejecting(null);
    const r = await api.findUser(project, text);
    setLooking(false);
    if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
    setFound(r.users);
    if (r.users.length === 1) setWho(r.users[0]);
  };
  const run = async (key, body, ok) => {
    if (busy) return null;
    setBusy(key); setMsg(null);
    const r = await api.ownerAction(project, body);
    setBusy('');
    if (r.ok) setMsg({ ok: true, text: ok(r) }); else setMsg({ ok: false, text: r.error });
    return r.ok ? r : null;
  };
  const name = who ? (who.name || who.email || who.phone) : '';
  const send = async kind => {
    const n = Math.round(Number(coins));
    if (!who || !Number.isInteger(n) || n === 0 || note.trim().length < 3) return;
    // eslint-disable-next-line no-alert
    if (Math.abs(n) >= 10000 && !window.confirm(`${n > 0 ? 'Give' : 'Take back'} ${Math.abs(n).toLocaleString('en-US')} coins (J$${Math.abs(n).toLocaleString('en-US')})${kind === 'allocateCoins' ? ' of selling stock' : ''} for ${name}?`)) return;
    const r = await run(kind, { action: kind, uid: who.id, coins: n, note: note.trim() },
      x => `${name} now has ${Number(x.balanceJmd).toLocaleString('en-US')} ${kind === 'giveCoins' ? 'coins' : 'coins of stock to sell'}.`);
    if (r) { setWho({ ...who, [kind === 'giveCoins' ? 'coins' : 'stock']: r.balanceJmd }); setCoins(''); setNote(''); }
  };
  const setAdminRunner = async on => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(on ? `Make ${name} an admin runner? They can sell coins for cash from the stock you give them, and get the admin referral link.` : `Stop ${name} being an admin runner? Coins left in their stock stay recorded.`)) return;
    const r = await run('admin', { action: 'setAdminRunner', uid: who.id, on }, () => on ? `${name} is an admin runner. Give them stock below to start selling.` : `${name} is no longer an admin runner.`);
    if (r) setWho({ ...who, adminRunner: on });
  };
  const review = async decision => {
    const reason = decision === 'reject' ? (rejecting || '').trim() : '';
    if (decision === 'reject' && reason.length < 3) return;
    const r = await run(decision, { action: 'reviewRunner', uid: who.id, decision, reason },
      () => ({ verify: `${name} is verified and can go online.`, reject: `${name} was rejected. They see your reason in the app.`, pending: `${name} is back in the waiting list.` }[decision]));
    if (r) { setWho({ ...who, dasherStatus: r.dasherStatus, rejectReason: reason, adminRunner: r.dasherStatus === 'verified' ? who.adminRunner : false }); setRejecting(null); }
  };
  const isRunner = who?.role === 'dasher';
  const [tone, statusWord] = isRunner ? (RUNNER_STATUS[who.dasherStatus] || RUNNER_STATUS.verified) : ['good', ''];
  const canAdmin = isRunner && who.isActive && who.dasherStatus === 'verified';
  return (
    <section className="card rc-sec acct-sec">
      <header><span className="rc-dot good"/><h3>Accounts</h3><span className="rc-quiet">runners · admin runners · coins (1 coin = J$1, no limit)</span></header>
      <p className="rc-small">Find anyone by email or phone. Verify runners, make or stop admin runners, and give or take back coins.</p>
      <form className="acct-find" onSubmit={look}>
        <input className="input" placeholder="Email or phone number" value={text} onChange={e => setText(e.target.value)} aria-label="Email or phone"/>
        <button className="btn-primary" disabled={looking || text.trim().length < 4}>{looking ? 'Finding…' : 'Find'}</button>
      </form>

      {looking && <SkPerson/>}
      {found && !found.length && <p className="rc-small acct-empty">No account has exactly that email or phone.</p>}
      {found && found.length > 1 && (
        <div className="acct-pick">{found.map(u => (
          <button key={u.id} className={`acct-mini ${who?.id === u.id ? 'on' : ''}`} onClick={() => { setWho(u); setRejecting(null); setMsg(null); }}>
            <span className="acct-av sm">{initials(u)}</span><span>{u.name || u.email}<em>{ROLE_WORD[u.role] || u.role}</em></span>
          </button>
        ))}</div>
      )}

      {who && (
        <div className="acct fade-in">
          <span className={`acct-av ${isRunner ? tone : ''}`}>{initials(who)}</span>
          <div className="acct-body">
            <div className="acct-name">{who.name || 'No name'}</div>
            <div className="acct-contact">{[who.email, who.phone].filter(Boolean).join(' · ')}</div>
            <div className="acct-chips">
              <span className="chip">{ROLE_WORD[who.role] || who.role || 'No role'}</span>
              {isRunner && <span className={`chip ${tone}`}>{statusWord}</span>}
              {who.adminRunner && <span className="chip gold">Admin runner</span>}
              {!who.isActive && <span className="chip act">Switched off</span>}
            </div>
            {isRunner && who.dasherStatus === 'rejected' && who.rejectReason && <p className="rc-small">Reason given: {who.rejectReason}</p>}
          </div>
          <div className="acct-stats">
            <div><span>Wallet</span><b>{who.coins.toLocaleString('en-US')}</b><em>coins</em></div>
            {who.adminRunner && <div><span>Stock to sell</span><b>{who.stock.toLocaleString('en-US')}</b><em>coins</em></div>}
          </div>
        </div>
      )}

      {who && isRunner && (
        <div className="acct-block fade-in">
          <div className="acct-label">Runner</div>
          <div className="rc-row">
            {who.dasherStatus !== 'verified' && <button className="btn-primary" disabled={!!busy} onClick={() => review('verify')}>{busy === 'verify' ? 'Verifying…' : 'Verify runner'}</button>}
            {who.dasherStatus !== 'rejected' && rejecting === null && <button className="btn-ghost" disabled={!!busy} onClick={() => setRejecting('')}>Reject…</button>}
            {who.dasherStatus === 'rejected' && <button className="btn-ghost" disabled={!!busy} onClick={() => review('pending')}>{busy === 'pending' ? 'Moving…' : 'Back to waiting'}</button>}
            {canAdmin && <button className={who.adminRunner ? 'btn-ghost' : 'btn-primary'} disabled={!!busy} onClick={() => setAdminRunner(!who.adminRunner)}>
              {busy === 'admin' ? 'Saving…' : who.adminRunner ? 'Stop admin runner' : 'Make admin runner'}</button>}
          </div>
          {!canAdmin && !who.adminRunner && <p className="rc-small">{!who.isActive ? 'This account is switched off, so it can\'t be an admin runner.' : 'Verify this runner first to make them an admin runner.'}</p>}
          {rejecting !== null && (
            <div className="rc-row">
              <input className="input" autoFocus placeholder="Reason they'll see, e.g. Photo ID unclear" value={rejecting} onChange={e => setRejecting(e.target.value)} aria-label="Reason"/>
              <button className="btn-primary danger" disabled={!!busy || rejecting.trim().length < 3} onClick={() => review('reject')}>{busy === 'reject' ? 'Rejecting…' : 'Reject'}</button>
              <button className="btn-ghost" onClick={() => setRejecting(null)}>Keep</button>
            </div>
          )}
        </div>
      )}

      {who && (
        <div className="acct-block fade-in">
          <div className="acct-label">Coins</div>
          <div className="rc-row">
            <input className="input acct-coins" placeholder="Coins, e.g. 5000" value={coins} onChange={e => setCoins(e.target.value.replace(/[^0-9-]/g, ''))} aria-label="Coins"/>
            <input className="input" placeholder="Note, e.g. Launch float for Kemar" value={note} onChange={e => setNote(e.target.value)} aria-label="Note"/>
          </div>
          <div className="rc-row">
            <button className="btn-ghost" disabled={!!busy || !coins || note.trim().length < 3} onClick={() => send('giveCoins')}>{busy === 'giveCoins' ? 'Sending…' : 'Into their wallet'}</button>
            {who.adminRunner && <button className="btn-ghost" disabled={!!busy || !coins || note.trim().length < 3} onClick={() => send('allocateCoins')}>{busy === 'allocateCoins' ? 'Sending…' : 'As stock to sell'}</button>}
          </div>
          <p className="rc-small">A minus number takes coins back, never more than they have free.</p>
        </div>
      )}
      {msg && <div className={`rc-note fade-in ${msg.ok ? 'rc-ok' : 'rc-bad'}`} role="status">{msg.text}</div>}
    </section>
  );
}
