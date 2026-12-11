// src/OrdersHub.js
// The Orders page: every Runner order lands here, live (owner, 30 Nov 2026:
// "a section where all orders pop into, where I can intervene or accept any
// order with the Runner team account").
//
//   - A live list of every open order, read every 8 seconds (electron/ops.js
//     desk), sorted with what needs you first; delivered and cancelled orders
//     from the last day or week underneath (ops.js recentOrders, read once a
//     minute, only while a history view is open).
//   - One button on every open order: "Accept as Runner team". It does what
//     the order needs (the store's yes, then the console's runner; or just the
//     runner; or taking it over from another runner), so any order can be
//     taken from here at any stage. The console's runner is
//     Runner functions/src/shared.ts CONSOLE_RUNNER_UID, "Runner team" to customers.
//   - The order panel on the right has every other action from the old Order
//     desk (OrderDesk.js DeskOrder): give it to a runner, move it on, cash or
//     transfer at the door, receipts, swaps, cancel requests, call it off.
//   - Stores and offers, Runner Asks and Coins sit in the same page.
// Every change goes through Runner's checked ownerAction endpoint (functions/src/owner.ts).

import React, { useEffect, useMemo, useState } from 'react';
import { J, jmTime } from './runnerOps';
import { SkSection } from './Skeleton';
import { ORDERS_ICON as OI, IconTile, StoreMark } from './proIcons';
import { DeskOrder, NewOrder, Launch, Asks, Coins, Lines, stage, canAdvance, NEXT_WORD, PAY, CONSOLE_RUNNER } from './OrderDesk';
import { REOPEN } from './platformText';

const POLL_MS = 8000;
const HISTORY_POLL_MS = 60000;
const STORE_ANSWER_WARN_MS = 3 * 60 * 1000;
const NEEDS_YOU = ['answer', 'store', 'runner', 'door'];
// Which stage comes first in the list: what needs you, the most urgent first.
const RANK = { store: 0, answer: 1, door: 2, runner: 3, checking: 4, moving: 5, counter: 6, other: 7 };
const PILL = {
  store: ['warn', 'Needs store yes'], answer: ['warn', 'Needs an answer'], runner: ['warn', 'Needs a runner'], door: ['warn', 'Payment at door'],
  checking: ['muted', 'Being checked'], moving: ['info', 'With a runner'], counter: ['info', 'Pickup'], other: ['muted', 'Waiting'],
};
const CLOSED_PILL = { delivered: ['good', 'Delivered'], cancelled: ['bad', 'Cancelled'], declined: ['bad', 'Declined'], refunded: ['bad', 'Refunded'] };
const STATUS_WORD = { accepted: 'Heading to the store', picking_up: 'At the store', on_the_way: 'On the way' };

const target = () => { try { return JSON.parse(localStorage.getItem('jc_runner_target')) || null; } catch { return null; } };
const mins = at => Math.max(0, Math.round((Date.now() - Number(at || 0)) / 60000));
const age = at => { const m = mins(at); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 24 * 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`; };
const minsLeft = at => Math.max(0, Math.ceil((Number(at) - Date.now()) / 60000));

/**
 * What "Accept as Runner team" does for this order, or null when there's nothing to take.
 * Steps run one after another and stop at the first that fails.
 */
export function acceptPlan(o) {
  if (o.dasherId === CONSOLE_RUNNER || o.fulfilment === 'pickup' && o.status !== 'pending') return null;
  const k = stage(o).key;
  const take = { action: 'assignOrder', orderId: o.id, runnerUid: CONSOLE_RUNNER };
  if (k === 'checking') return { label: 'Being checked', steps: null };
  if (o.status === 'pending' && Number(o.storeAskedAt) > 0 && !o.storeConfirmedAt) {
    const yes = { action: 'answerOrder', orderId: o.id, answer: 'yes' };
    return o.fulfilment === 'pickup'
      ? { label: 'Accept for the store', steps: [yes], ok: `#${o.code}: accepted for ${o.storeName || 'the store'}.` }
      : { label: 'Accept as Runner team', steps: [yes, take], ok: `#${o.code} accepted: the store's yes is in and Runner team has it. Go to ${o.storeName || 'the store'}.` };
  }
  if (o.status === 'pending' && o.fulfilment !== 'pickup' && !o.dasherId) return { label: 'Accept as Runner team', steps: [take], ok: `#${o.code} accepted by Runner team. Go to ${o.storeName || 'the store'}.` };
  if (o.dasherId && ['accepted', 'picking_up', 'on_the_way'].includes(o.status)) {
    return { label: 'Take over', steps: [{ action: 'reassignOrder', orderId: o.id, runnerUid: CONSOLE_RUNNER }], confirm: `Take #${o.code} over as Runner team? ${o.dasherName || 'The runner'} is told to stop.`, ok: `#${o.code} is Runner team's now. The runner who had it is told to stop.` };
  }
  return null;
}

export default function OrdersHub({ api }) {
  const project = target()?.project || 'dormdash-71035';
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [view, setView] = useState(() => { try { return localStorage.getItem('oh_view') || 'orders'; } catch { return 'orders'; } });
  const [filter, setFilter] = useState(() => { try { return localStorage.getItem('oh_filter') || 'needs'; } catch { return 'needs'; } });
  const [hours, setHours] = useState(24);
  const [hist, setHist] = useState(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [adding, setAdding] = useState(false);
  const [, tick] = useState(0);

  const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine for this visit */ } };
  const go = v => { setView(v); remember('oh_view', v); };
  const pickFilter = f => { setFilter(f); remember('oh_filter', f); };

  const load = async () => {
    const r = await api.desk(project);
    if (!r?.ok) { setErr(r?.error || 'Couldn\'t read Runner'); return; }
    setErr(''); setD(r);
  };
  useEffect(() => {
    if (!api?.desk) return undefined;
    load();
    const t = setInterval(load, POLL_MS);
    const clock = setInterval(() => tick(n => n + 1), 15000); // ages and answer clocks keep moving
    return () => { clearInterval(t); clearInterval(clock); };
  }, [api, project]); // eslint-disable-line react-hooks/exhaustive-deps

  const historyOn = view === 'orders' && ['delivered', 'cancelled', 'all'].includes(filter);
  useEffect(() => {
    if (!historyOn || !api?.recentOrders) return undefined;
    let live = true;
    const read = () => api.recentOrders(project, hours).then(r => { if (live) setHist(r?.ok ? r : { ok: false, error: r?.error || 'Couldn\'t read Runner', orders: [] }); });
    read();
    const t = setInterval(read, HISTORY_POLL_MS);
    return () => { live = false; clearInterval(t); };
  }, [historyOn, hours, api, project]);

  const act = async (key, body, okText) => {
    if (busy) return;
    setBusy(key); setMsg(null);
    let r = null;
    for (const step of Array.isArray(body) ? body : [body]) {
      r = await api.ownerAction(project, step);
      if (!r?.ok) break;
    }
    setBusy('');
    setMsg(r?.ok ? { ok: true, text: typeof okText === 'function' ? okText(r) : okText } : { ok: false, text: r?.error || 'That didn\'t go through.' });
    if (r?.ok) load();
  };
  const accept = o => {
    const plan = acceptPlan(o);
    if (!plan?.steps) return;
    // eslint-disable-next-line no-alert
    if (plan.confirm && !window.confirm(plan.confirm)) return;
    act(`acc${o.id}`, plan.steps, plan.ok);
  };

  const runners = useMemo(() => (d ? d.runners.filter(x => x.verified && x.id !== CONSOLE_RUNNER) : []), [d]);
  const open = useMemo(() => (d ? d.orders.map(o => ({ o, k: stage(o).key })) : []), [d]);
  const mine = open.filter(x => x.o.dasherId === CONSOLE_RUNNER);
  const needs = open.filter(x => NEEDS_YOU.includes(x.k));
  const closed = hist?.orders || [];
  const deliveredN = closed.filter(o => o.status === 'delivered').length;
  const cancelledN = closed.length - deliveredN;

  const rows = useMemo(() => {
    const text = q.trim().toLowerCase();
    const hit = o => !text || [o.code, o.storeName, o.customer, o.place, o.dasherName].some(v => String(v || '').toLowerCase().includes(text));
    const live = (filter === 'needs' ? needs : filter === 'mine' ? mine : filter === 'open' || filter === 'all' ? open : [])
      .filter(x => hit(x.o))
      .sort((a, b) => (RANK[a.k] - RANK[b.k]) || ((a.o.createdAt || 0) - (b.o.createdAt || 0)));
    const done = (filter === 'delivered' ? closed.filter(o => o.status === 'delivered') : filter === 'cancelled' ? closed.filter(o => o.status !== 'delivered') : filter === 'all' ? closed : [])
      .filter(hit).map(o => ({ o, k: 'closed' }));
    return [...live, ...done];
  }, [filter, q, open, needs, mine, closed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the chosen order in view; pick the first one when nothing is chosen.
  const chosen = rows.find(x => x.o.id === sel) || open.find(x => x.o.id === sel) || (closed.find(o => o.id === sel) ? { o: closed.find(o => o.id === sel), k: 'closed' } : null);
  useEffect(() => { if (!chosen && rows.length) setSel(rows[0].o.id); }, [rows.length, chosen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!api?.desk) return <div className="oh"><div className="oh-empty"><b>The Orders page needs the desktop app.</b><p>{REOPEN}.</p></div></div>;
  if (!d) return err
    ? <div className="oh"><div className="oh-empty"><b>Couldn't read Runner's orders</b><p>{err}</p><button className="btn-primary" onClick={load}>Try again</button></div></div>
    : <div className="oh" role="status" aria-label="Reading Runner's orders"><SkSection rows={0} tiles={5}/><SkSection rows={5}/></div>;

  const online = runners.filter(x => x.online).length;
  const openStores = d.stores.filter(x => x.open).length;
  const soon = open.filter(x => x.k === 'store' && x.o.storeAnswerBy && Number(x.o.storeAnswerBy) - Date.now() < STORE_ANSWER_WARN_MS).length;
  const asksOpen = (d.tasks || []).filter(t => t.status !== 'done').length;
  const FILTERS = [
    ['needs', 'Needs you', needs.length], ['open', 'All open', open.length], ['mine', 'Runner team', mine.length],
    ['delivered', 'Delivered', hist ? deliveredN : null], ['cancelled', 'Cancelled', hist ? cancelledN : null], ['all', 'Everything', null],
  ];

  return (
    <div className="oh">
      <header className="oh-head">
        <div>
          <h1>Orders</h1>
          <p><span className={`oh-live ${err ? 'off' : ''}`}/>{err ? `Last read failed: ${err}` : `Live · updated ${jmTime(d.at)}`}</p>
        </div>
        <div className="oh-head-act">
          {/* Runner team online (Runner owner.ts teamOnline): counts as a runner online for customers
              and the control room, but is never offered orders. Orders show here either way. */}
          <button className={`oh-online ${d.teamOnline ? 'on' : ''}`} role="switch" aria-checked={!!d.teamOnline} disabled={!!busy}
            onClick={() => act('online', { action: 'teamOnline', on: !d.teamOnline }, r => r.on ? 'Runner team is online. Customers see a runner online; every order still lands here.' : 'Runner team is offline. Orders still land here.')}>
            <i aria-hidden="true"/><span><b>Runner team</b><small>{busy === 'online' ? 'Switching…' : d.teamOnline ? 'Online' : 'Offline'}</small></span>
          </button>
          <button className="btn-ghost" onClick={load}>Refresh</button>
          <button className="btn-primary" onClick={() => { setAdding(true); go('orders'); }}>New order</button>
        </div>
      </header>

      <div className="oh-kpis">
        <button className={`oh-kpi ${needs.length ? 'warn' : ''}`} onClick={() => { go('orders'); pickFilter('needs'); }}><IconTile icon={OI.needs} tone={needs.length ? 'look' : 'accent'} size={16} className="sm"/><span>Need you now</span><b>{needs.length}</b></button>
        <button className="oh-kpi" onClick={() => { go('orders'); pickFilter('open'); }}><IconTile icon={OI.open} size={16} className="sm"/><span>Open orders</span><b>{open.length}</b></button>
        <button className="oh-kpi" onClick={() => { go('orders'); pickFilter('mine'); }}><IconTile icon={OI.mine} size={16} className="sm"/><span>Runner team runs</span><b>{mine.length}</b></button>
        <div className={`oh-kpi ${online || d.teamOnline ? '' : 'warn'}`}><IconTile icon={OI.online} tone={online || d.teamOnline ? 'accent' : 'look'} size={16} className="sm"/><span>Runners online</span><b>{online}<small> / {runners.length}{d.teamOnline ? ' + Runner team' : ''}</small></b></div>
        <button className="oh-kpi" onClick={() => go('stores')}><IconTile icon={OI.stores} size={16} className="sm"/><span>Stores open</span><b>{openStores}<small> / {d.stores.length}</small></b></button>
        <div className="oh-kpi"><IconTile icon={OI.offer} size={16} className="sm"/><span>Free deliveries</span><b>{d.offer.given}<small> / {d.offer.max}{d.offer.on ? '' : ' · off'}</small></b></div>
      </div>

      {soon > 0 && <div className="oh-alert bad">{soon} order{soon === 1 ? '' : 's'} will be cancelled within 3 minutes unless the store answers. Accept {soon === 1 ? 'it' : 'them'} below.</div>}
      {d.transfersToCheck > 0 && <div className="oh-alert">{d.transfersToCheck} door transfer{d.transfersToCheck === 1 ? '' : 's'} to check in Runner admin (Bank transfers).</div>}
      {msg && <div className={`oh-alert ${msg.ok ? 'good' : 'bad'}`} role="status">{msg.text}<button className="oh-x" onClick={() => setMsg(null)} aria-label="Dismiss">×</button></div>}

      <nav className="oh-views" aria-label="Orders page">
        {[['orders', 'Orders', needs.length], ['stores', 'Stores & offers', null], ['asks', 'Runner Asks', asksOpen], ['coins', 'Accounts & coins', null]].map(([id, label, n]) => (
          <button key={id} className={view === id ? 'on' : ''} onClick={() => go(id)}>{React.createElement(OI.views[id], { size: 15, 'aria-hidden': true })}{label}{n ? <i>{n}</i> : null}</button>
        ))}
      </nav>

      {view === 'orders' && (<>
        {adding && <NewOrder api={api} project={project} startOpen onClose={() => setAdding(false)} onPlaced={load}/>}
        <div className="oh-bar">
          <div className="oh-seg" role="tablist">
            {FILTERS.map(([id, label, n]) => (
              <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? 'on' : ''} onClick={() => pickFilter(id)}>{React.createElement(OI.filters[id], { size: 14, 'aria-hidden': true })}{label}{n !== null && n !== undefined ? <i className={id === 'needs' && n ? 'warn' : ''}>{n}</i> : null}</button>
            ))}
          </div>
          {historyOn && (
            <select className="input oh-hours" value={hours} onChange={e => setHours(Number(e.target.value))} aria-label="How far back">
              <option value={24}>Last 24 hours</option><option value={72}>Last 3 days</option><option value={168}>Last 7 days</option>
            </select>
          )}
          <input className="input oh-search" placeholder="Search code, store, customer, place" value={q} onChange={e => setQ(e.target.value)} aria-label="Search orders"/>
        </div>

        <div className="oh-split">
          <div className="oh-list" role="list">
            <div className="oh-row oh-th" aria-hidden="true"><span>Status</span><span>Order</span><span>Customer</span><span>Runner</span><span className="r">Total</span><span/></div>
            {historyOn && !hist && <SkSection rows={3}/>}
            {hist && !hist.ok && historyOn && <p className="oh-note">{hist.error}</p>}
            {rows.map(({ o, k }) => {
              const [tone, word] = k === 'closed' ? (CLOSED_PILL[o.status] || ['muted', o.status]) : PILL[k] || ['muted', k];
              const plan = k === 'closed' ? null : acceptPlan(o);
              const isMine = o.dasherId === CONSOLE_RUNNER;
              const left = k === 'store' && o.storeAnswerBy ? minsLeft(o.storeAnswerBy) : null;
              return (
                <div key={o.id} role="listitem" className={`oh-row ${sel === o.id ? 'sel' : ''} ${k === 'closed' ? 'closed' : ''}`} onClick={() => setSel(o.id)}>
                  <span><em className={`oh-pill ${tone}`}>{isMine && k === 'moving' ? 'Runner team' : word}</em>{left !== null && <small className={left <= 3 ? 'late' : ''}>{left} min left</small>}</span>
                  <span className="oh-ord"><StoreMark name={o.storeName} image={d.stores.find(x => x.id === o.storeId)?.image} size={34}/><b>#{o.code} · {o.storeName || 'Store'}</b><small>{age(o.createdAt)} ago · {PAY(o)}{o.deliveryDiscountJmd ? ' · free delivery' : ''}</small></span>
                  <span className="oh-cust"><b>{o.customer}</b><small>{o.fulfilment === 'pickup' ? 'Pickup' : o.place || 'No place'}</small></span>
                  <span className="oh-run">{isMine ? <b>Runner team</b> : o.dasherId ? (runners.find(x => x.id === o.dasherId)?.name || o.dasherName || 'Runner') : <small>None yet</small>}{k !== 'closed' && STATUS_WORD[o.status] ? <small>{STATUS_WORD[o.status]}</small> : null}</span>
                  <span className="r oh-amt">{J(o.totalAmount)}</span>
                  <span className="oh-go" onClick={e => e.stopPropagation()}>
                    {plan?.steps && <button className={plan.confirm ? 'btn-ghost' : 'btn-primary'} disabled={!!busy} onClick={() => accept(o)}>{busy === `acc${o.id}` ? 'Accepting…' : plan.label}</button>}
                    {isMine && canAdvance(o) && <button className="btn-primary" disabled={!!busy} onClick={() => act(`m${o.id}`, { action: 'advanceOrder', orderId: o.id }, `#${o.code}: ${NEXT_WORD[o.status].replace('Mark: ', '')}.`)}>{busy === `m${o.id}` ? 'Saving…' : NEXT_WORD[o.status].replace('Mark: ', '')}</button>}
                  </span>
                </div>
              );
            })}
            {!rows.length && !(historyOn && !hist) && (
              <div className="oh-none">
                <IconTile icon={filter === 'needs' ? OI.filters.delivered : OI.filters[filter] || OI.open} tone={filter === 'needs' ? 'good' : 'accent'} size={22} className="lg"/>
                <b>{filter === 'needs' ? 'Nothing needs you right now' : filter === 'mine' ? 'Runner team has no runs' : 'No orders here'}</b>
                <p>{filter === 'needs' ? 'New orders appear here within seconds, with a desktop alert and a sound.' : q ? 'Nothing matches the search.' : 'They show up here as they come in.'}</p>
              </div>
            )}
          </div>

          <aside className="oh-detail" aria-label="Order">
            {!chosen ? <div className="oh-none"><IconTile icon={OI.views.orders} size={22} className="lg"/><b>No order chosen</b><p>Pick an order on the left to see everything about it and step in.</p></div>
              : chosen.k === 'closed' ? <ClosedOrder o={chosen.o} runners={runners} stores={d.stores}/>
                : (() => {
                  const plan = acceptPlan(chosen.o);
                  return (<>
                    {plan?.steps && (
                      <div className="oh-accept">
                        <IconTile icon={OI.mine} size={18}/>
                        <div><b>{plan.confirm ? 'With another runner' : 'Runner team can take this'}</b><span>{plan.confirm ? 'Take it over if they can\'t finish it.' : 'One tap: it\'s accepted and Runner team runs it.'}</span></div>
                        <button className={plan.confirm ? 'btn-ghost' : 'btn-primary'} disabled={!!busy} onClick={() => accept(chosen.o)}>{busy === `acc${chosen.o.id}` ? 'Accepting…' : plan.label}</button>
                      </div>
                    )}
                    <DeskOrder key={chosen.o.id} o={chosen.o} k={chosen.k} runners={runners} busy={busy} act={act} api={api} project={project}/>
                  </>);
                })()}
          </aside>
        </div>
      </>)}

      {view === 'stores' && <Launch d={d} api={api} project={project} busy={busy} setBusy={setBusy} setMsg={setMsg} act={act} load={load} launchDate="" runners={runners}/>}
      {view === 'asks' && ((d.tasks || []).length ? <Asks d={d} busy={busy} act={act}/> : <div className="oh-none"><IconTile icon={OI.views.asks} size={22} className="lg"/><b>No Runner Asks open</b><p>Paid tasks customers post show up here.</p></div>)}
      {view === 'coins' && <Coins api={api} project={project}/>}
    </div>
  );
}

// A delivered or cancelled order: what it was and how it ended. Nothing to act on.
function ClosedOrder({ o, runners, stores = [] }) {
  const [tone, word] = CLOSED_PILL[o.status] || ['muted', o.status];
  const runner = o.dasherId === CONSOLE_RUNNER ? 'Runner team' : o.dasherId ? (runners.find(x => x.id === o.dasherId)?.name || o.dasherName || 'Runner') : 'No runner';
  return (
    <div className="desk-order docket closed">
      <div className="dk-head"><StoreMark name={o.storeName} image={stores.find(x => x.id === o.storeId)?.image} size={40}/><span className="dk-code">#{o.code}</span><span className="dk-store">{o.storeName || 'Store'}</span><span className="dk-pay">{PAY(o)}</span><span className="dk-amt">{J(o.totalAmount)}</span></div>
      <p className="rc-why"><em className={`oh-pill ${tone}`}>{word}</em> {o.customer} · {o.fulfilment === 'pickup' ? 'Pickup' : o.place || 'No place'} · placed {jmTime(o.createdAt)}
        {o.deliveredAt ? ` · delivered ${jmTime(o.deliveredAt)}` : ''}{o.cancelledAt ? ` · cancelled ${jmTime(o.cancelledAt)}` : ''} · {runner}</p>
      {(o.cancelReason || o.cancelNote) && <p className="rc-why"><b>Why</b> {[o.cancelReason, o.cancelNote].filter(Boolean).join(': ').replace(/_/g, ' ')}</p>}
      {o.items.length > 0 && <Lines items={o.items} walkIn={o.walkIn} total={o.totalAmount} cashDue={false}/>}
      {o.studentNote && <p className="rc-why"><b>Note</b> {o.studentNote}</p>}
    </div>
  );
}
