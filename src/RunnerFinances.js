// src/RunnerFinances.js
// Runner's money, in the control room (26 Nov 2026).
//   - The period's totals: what customers paid, the food (to stores), the
//     runners' delivery shares, what Runner keeps, free deliveries, admin
//     commissions, your own income and expenses, and the net.
//   - Runner's ledger: every day's money from orders worked out from the
//     orders themselves, next to income and expenses you add (saved with the
//     Runner venture, so they also show in Finance).
//   - Each runner and each admin runner: deliveries, earnings, cash they hold,
//     runs called off or given back; commissions and coins sold for cash.
//   - Every order in the period and where it is now. Open one to step in:
//     anything the order desk can do, including taking it over as Runner team.
// Money per order (Runner functions/src/shared.ts splitDeliveryFee):
//   customer pays  food + delivery fee - free delivery
//   runner gets    dasherPayoutJmd (the line fee is all theirs)
//   Runner keeps   delivery fee - free delivery - runner's share

import React, { useEffect, useMemo, useState } from 'react';
import { J, jmTime } from './runnerOps';
import { DeskOrder, stage } from './OrderDesk';
import { SkSection } from './Skeleton';
import { REOPEN } from './platformText';

const PERIODS = [[1, 'Today'], [7, '7 days'], [30, '30 days'], [90, '90 days']];
const POLL_MS = 30000;
const OPEN = ['pending', 'accepted', 'picking_up', 'on_the_way'];
const CONSOLE_RUNNER = 'console_runner';
const dayOf = ms => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10); // Jamaica, no daylight saving
const todayIso = () => dayOf(Date.now());
const CANCEL_WORD = {
  customer_cancelled: 'customer cancelled', runner_cancelled: 'runner called it off', items_unavailable: 'items not there', no_dasher: 'no runner took it',
  store_declined: 'store said no', store_no_answer: 'store didn\'t answer', store_cancelled: 'store cancelled', admin: 'Runner cancelled', cash_refused: 'not paid at the door',
  payment_timeout: 'not paid in time', duplicate_order: 'duplicate', item_unavailable: 'item sold out', store_closed: 'store closed', cash_unavailable: 'cash not allowed',
};
const EXPENSE_CATS = ['Runner pay', 'Store settlement', 'Marketing', 'Printing', 'Hosting', 'Phone & data', 'Refund', 'Other'];
const INCOME_CATS = ['Delivery fees', 'Coin sales', 'Store fees', 'Investment', 'Other'];

/** One order's money. Only delivered orders count as earned. */
function money(o) {
  const fee = Number(o.deliveryFee) || 0;
  const free = Math.min(fee, Number(o.deliveryDiscountJmd) || 0);
  const total = Number(o.totalAmount) || 0;
  const runner = o.dasherId && o.dasherId !== CONSOLE_RUNNER ? Number(o.dasherPayoutJmd) || 0 : 0;
  const food = Math.max(0, total - (fee - free));
  return { total, food, fee, free, runner, keeps: fee - free - runner, line: Number(o.lineFeeJmd) || 0 };
}
const stageWord = o => o.status === 'delivered' ? 'Delivered' : o.status === 'cancelled' ? `Cancelled${o.cancelReason ? ` · ${CANCEL_WORD[o.cancelReason] || o.cancelReason}` : ''}` : stage(o).word;

export default function RunnerFinances({ api, project, ledger = [], onAddLedger, onDeleteLedger }) {
  const [days, setDays] = useState(30);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [show, setShow] = useState('open');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState('');

  const load = async () => {
    const r = await api.runnerFinance(project, days);
    if (!r?.ok) { setErr(r?.error || 'Couldn\'t read Runner'); return; }
    setErr(''); setD(r);
  };
  useEffect(() => {
    if (!api?.runnerFinance) return undefined;
    setD(null); load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [api, project, days]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (key, body, okText) => {
    if (busy) return;
    setBusy(key); setMsg(null);
    const r = await api.ownerAction(project, body);
    setBusy('');
    setMsg(r.ok ? { ok: true, text: okText(r) } : { ok: false, text: r.error });
    if (r.ok) load();
  };

  const view = useMemo(() => {
    if (!d) return null;
    const from = d.from;
    const delivered = d.orders.filter(o => o.status === 'delivered');
    const sum = (list, k) => list.reduce((t, o) => t + money(o)[k], 0);
    const commissions = d.commissions.filter(c => c.at >= from && c.status !== 'reversed' && c.status !== 'reversed_after_paid');
    const commissionJmd = commissions.reduce((t, c) => t + c.amountJmd, 0);
    const mine = ledger.filter(f => f.date >= dayOf(from));
    const inc = mine.filter(f => f.type === 'income').reduce((t, f) => t + (Number(f.amount) || 0), 0);
    const exp = mine.filter(f => f.type === 'expense').reduce((t, f) => t + (Number(f.amount) || 0), 0);
    const keeps = sum(delivered, 'keeps');
    // Per day, from the orders: what Runner kept, the free deliveries it paid for, commissions.
    const days_ = {};
    delivered.forEach(o => { const k = dayOf(o.deliveredAt || o.createdAt); const m = money(o); const x = days_[k] || (days_[k] = { orders: 0, total: 0, keeps: 0, free: 0, commissions: 0 }); x.orders++; x.total += m.total; x.keeps += m.keeps; x.free += m.free; });
    commissions.forEach(c => { const k = dayOf(c.at); (days_[k] || (days_[k] = { orders: 0, total: 0, keeps: 0, free: 0, commissions: 0 })).commissions += c.amountJmd; });
    // Each runner
    const name = Object.fromEntries([...d.runners, ...d.admins].map(u => [u.id, u.name]));
    const per = {};
    const row = id => per[id] || (per[id] = { id, deliveries: 0, earned: 0, line: 0, collected: 0, sales: 0, commissions: 0, commissionsPaid: 0 });
    delivered.forEach(o => { if (!o.dasherId || o.dasherId === CONSOLE_RUNNER) return; const r = row(o.dasherId); const m = money(o); r.deliveries++; r.earned += m.runner; r.line += m.line; if (o.paymentMethod === 'cash' && o.paidBy !== 'transfer') r.collected += m.total; });
    d.coinSales.forEach(s => { row(s.runnerUid).sales += s.amountJmd; });
    commissions.forEach(c => { const r = row(c.adminUid); r.commissions += c.amountJmd; if (c.status === 'paid') r.commissionsPaid += c.amountJmd; });
    d.runners.forEach(u => { if (u.adminRunner || d.dashers[u.id]?.cashOwedJmd) row(u.id); });
    const people = Object.values(per).map(r => ({ ...r, name: name[r.id] || 'Unknown', adminRunner: d.runners.find(u => u.id === r.id)?.adminRunner, admin: d.admins.some(u => u.id === r.id), now: d.dashers[r.id] || {} }))
      .sort((a, b) => b.earned + b.commissions + b.sales - (a.earned + a.commissions + a.sales));
    return {
      delivered, open: d.orders.filter(o => OPEN.includes(o.status)), cancelled: d.orders.filter(o => o.status === 'cancelled'),
      gross: sum(delivered, 'total'), food: sum(delivered, 'food'), runnerPay: sum(delivered, 'runner'), free: sum(delivered, 'free'), keeps,
      commissionJmd, inc, exp, net: keeps - commissionJmd + inc - exp, mine,
      days: Object.entries(days_).sort((a, b) => b[0].localeCompare(a[0])),
      runners: people.filter(p => !p.admin || p.deliveries), admins: people.filter(p => p.adminRunner || p.admin || p.commissions || p.sales),
    };
  }, [d, ledger]);

  if (!api?.runnerFinance) return <section className="card rc-sec"><p className="rc-small">{REOPEN} to load Runner finances.</p></section>;
  if (!view) return err ? <section className="card rc-sec"><p className="rc-small">{err}</p></section>
    : <div className="desk sk-room" role="status" aria-label="Reading Runner's money"><SkSection rows={0} tiles={4}/><SkSection rows={4}/><SkSection rows={3}/></div>;

  const deskRunners = d.runners.filter(u => u.active && u.verified && u.id !== CONSOLE_RUNNER).map(u => ({ ...u, online: !!d.dashers[u.id]?.online, busy: !!d.dashers[u.id]?.busy }));
  const list = (show === 'open' ? view.open : show === 'delivered' ? view.delivered : show === 'cancelled' ? view.cancelled : d.orders)
    .filter(o => !q.trim() || `${o.code} ${o.storeName} ${o.customer} ${o.dasherName || ''}`.toLowerCase().includes(q.trim().toLowerCase()))
    .slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  return (
    <div className="desk fin-room">
      <section className="card rc-sec">
        <header><span className={`rc-dot ${view.net >= 0 ? 'good' : 'act'}`}/><h3>Runner finances</h3>
          <span className="rc-quiet">{view.delivered.length} delivered · updated {jmTime(d.at)}{err ? ` · last read failed: ${err}` : ''}</span>
          <div className="seg rf-seg" role="tablist">{PERIODS.map(([n, w]) => <button key={n} role="tab" aria-selected={days === n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>{w}</button>)}</div>
        </header>
        <div className="rc-tiles rf-tiles">
          <div className="fin-tile"><span>Customers paid</span><b>{J(view.gross)}</b><span className="fin-delta">{view.delivered.length} delivered orders</span></div>
          <div className="fin-tile"><span>Food (to stores)</span><b>{J(view.food)}</b><span className="fin-delta">bought or settled</span></div>
          <div className="fin-tile"><span>Runners earned</span><b>{J(view.runnerPay)}</b><span className="fin-delta">delivery shares</span></div>
          <div className="fin-tile"><span>Runner keeps</span><b className={view.keeps >= 0 ? 'good' : 'bad'}>{J(view.keeps)}</b><span className="fin-delta">after {J(view.free)} of free deliveries</span></div>
          <div className="fin-tile"><span>Admin commissions</span><b>{J(view.commissionJmd)}</b><span className="fin-delta">2.5% of fees paid</span></div>
          <div className="fin-tile"><span>Your income / expenses</span><b>{J(view.inc - view.exp)}</b><span className="fin-delta">{J(view.inc)} in · {J(view.exp)} out</span></div>
          <div className="fin-tile"><span>Net</span><b className={view.net >= 0 ? 'good' : 'bad'}>{J(view.net)}</b><span className="fin-delta">kept − commissions + income − expenses</span></div>
        </div>
        {d.hitLimit && <p className="rc-small rc-found">Over 3,000 orders in this period: the oldest aren't counted. Pick a shorter period.</p>}
        {msg && <div className={`rc-note fade-in ${msg.ok ? 'rc-ok' : 'rc-bad'}`} role="status">{msg.text}</div>}
      </section>

      <section className="card rc-sec">
        <header><span className="rc-dot look"/><h3>Every order</h3><span className="rc-quiet">{view.open.length} open · {view.delivered.length} delivered · {view.cancelled.length} cancelled</span></header>
        <div className="rc-row">
          <div className="seg">{[['open', `Open (${view.open.length})`], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['all', 'All']].map(([k, w]) => <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{w}</button>)}</div>
          <input className="input" placeholder="Find by code, store, customer or runner" value={q} onChange={e => setQ(e.target.value)} aria-label="Find an order"/>
        </div>
        <p className="rc-small">Open one to step in: answer for the store or the runner, take it over as Runner team, move it, record the payment, or call it off.</p>
        <table className="rc-table rf-orders"><thead><tr><th>Order</th><th>Placed</th><th>Store</th><th>Customer</th><th>Runner</th><th>Stage now</th><th>Total</th><th>Runner's share</th><th>Runner keeps</th></tr></thead>
          <tbody>
            {list.slice(0, 300).map(o => {
              const m = money(o);
              const isOpen = OPEN.includes(o.status);
              return (
                <React.Fragment key={o.id}>
                  <tr className={`${isOpen ? 'rf-open' : ''} ${openId === o.id ? 'on' : ''}`} onClick={() => isOpen && setOpenId(openId === o.id ? '' : o.id)} style={isOpen ? { cursor: 'pointer' } : undefined}>
                    <td><code>#{o.code}</code></td><td>{jmTime(o.createdAt)}</td><td>{o.storeName}</td><td>{o.customer}</td>
                    <td>{o.dasherId === CONSOLE_RUNNER ? 'Runner team (you)' : o.dasherName || '—'}</td>
                    <td className={o.status === 'cancelled' ? 'warn' : isOpen ? 'rc-on' : ''}>{stageWord(o)}</td>
                    <td>{J(m.total)}</td><td>{o.status === 'cancelled' ? '—' : J(m.runner)}</td><td>{o.status === 'cancelled' ? '—' : J(m.keeps)}</td>
                  </tr>
                  {openId === o.id && isOpen && <tr className="rf-expand"><td colSpan={9}><DeskOrder o={o} k={stage(o).key} runners={deskRunners} busy={busy} act={act} api={api} project={project}/></td></tr>}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        {!list.length && <p className="rc-small">No orders here in this period.</p>}
        {list.length > 300 && <p className="rc-small">Showing the newest 300. Search to find others.</p>}
      </section>

      <section className="card rc-sec">
        <header><span className="rc-dot good"/><h3>Runners</h3><span className="rc-quiet">earnings from delivered orders in this period; cash held is now</span></header>
        <table className="rc-table"><thead><tr><th>Runner</th><th>Deliveries</th><th>Earned</th><th>Of it, line fees</th><th>Cash collected</th><th>Cash held now</th><th>All-time earned</th><th>Called off / given back</th></tr></thead>
          <tbody>{view.runners.map(r => (
            <tr key={r.id}><td>{r.name}{r.adminRunner ? <em> · admin runner</em> : ''}</td><td>{r.deliveries}</td><td>{J(r.earned)}</td><td>{J(r.line)}</td><td>{J(r.collected)}</td>
              <td className={r.now.cashOwedJmd ? 'warn' : ''}>{J(r.now.cashOwedJmd || 0)}</td><td>{J(r.now.totalEarnings || 0)}</td><td>{(r.now.cancelledRuns || 0)} / {(r.now.releasedRuns || 0)}</td></tr>
          ))}</tbody>
        </table>
        {!view.runners.length && <p className="rc-small">No deliveries by runners in this period.</p>}
      </section>

      <section className="card rc-sec">
        <header><span className="rc-dot good"/><h3>Admin runners and admins</h3><span className="rc-quiet">commissions and coins sold for cash in this period</span></header>
        <table className="rc-table"><thead><tr><th>Who</th><th>Commissions earned</th><th>Of it, paid</th><th>Coins sold for cash</th><th>Deliveries</th><th>Delivery earnings</th></tr></thead>
          <tbody>{view.admins.map(r => (
            <tr key={r.id}><td>{r.name}<em>{r.admin ? ' · admin' : ' · admin runner'}</em></td><td>{J(r.commissions)}</td><td>{J(r.commissionsPaid)}</td><td>{J(r.sales)}</td><td>{r.deliveries}</td><td>{J(r.earned)}</td></tr>
          ))}</tbody>
        </table>
        {!view.admins.length && <p className="rc-small">No admin runners yet. Make one from Orders → Accounts & coins.</p>}
      </section>

      <Ledger view={view} onAdd={onAddLedger} onDelete={onDeleteLedger}/>
    </div>
  );
}

// Runner's ledger: each day's money from the orders, and the income and expenses you add.
function Ledger({ view, onAdd, onDelete }) {
  const [e, setE] = useState({ type: 'expense', amount: '', date: todayIso(), category: 'Runner pay', description: '' });
  const [saving, setSaving] = useState(false);
  const cats = e.type === 'income' ? INCOME_CATS : EXPENSE_CATS;
  const save = async ev => {
    ev.preventDefault();
    const amount = Math.round(Number(String(e.amount).replace(/[^0-9.]/g, '')));
    if (!onAdd || saving || !amount || !e.description.trim()) return;
    setSaving(true);
    await onAdd({ type: e.type, amount, date: e.date, category: e.category, description: e.description.trim(), source: 'runner' });
    setSaving(false);
    setE({ ...e, amount: '', description: '' });
  };
  const entries = [...view.mine].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return (
    <section className="card rc-sec">
      <header><span className="rc-dot good"/><h3>Ledger</h3><span className="rc-quiet">money from orders, by day, and your own income and expenses</span></header>
      {onAdd ? (
        <form className="rc-row rf-add" onSubmit={save}>
          <select className="input" value={e.type} onChange={x => setE({ ...e, type: x.target.value, category: x.target.value === 'income' ? INCOME_CATS[0] : EXPENSE_CATS[0] })} aria-label="Income or expense"><option value="expense">Expense</option><option value="income">Income</option></select>
          <input className="input" inputMode="decimal" placeholder="J$ amount" value={e.amount} onChange={x => setE({ ...e, amount: x.target.value })} aria-label="Amount"/>
          <input className="input" type="date" value={e.date} onChange={x => setE({ ...e, date: x.target.value })} aria-label="Date"/>
          <select className="input" value={e.category} onChange={x => setE({ ...e, category: x.target.value })} aria-label="Category">{cats.map(c => <option key={c}>{c}</option>)}</select>
          <input className="input" placeholder="What for, e.g. Paid Taynia for Tuesday" value={e.description} onChange={x => setE({ ...e, description: x.target.value })} aria-label="Description"/>
          <button className="btn-primary" disabled={saving || !e.amount || !e.description.trim()}>{saving ? 'Saving…' : 'Add'}</button>
        </form>
      ) : <p className="rc-small">Open this from the Runner venture to add income and expenses.</p>}
      {entries.length > 0 && (
        <table className="rc-table"><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>What for</th><th>Amount</th><th/></tr></thead>
          <tbody>{entries.map(f => (
            <tr key={f.id}><td>{f.date}</td><td className={f.type === 'income' ? 'rc-on' : 'warn'}>{f.type === 'income' ? 'Income' : 'Expense'}</td><td>{f.category}</td><td>{f.description}</td>
              <td>{f.type === 'income' ? '' : '−'}{J(f.amount)}</td>
              <td>{onDelete && <button className="btn-ghost" onClick={() => { if (window.confirm(`Delete "${f.description}"?`)) onDelete(f.id); }}>Delete</button>}</td></tr>
          ))}</tbody>
        </table>
      )}
      <h4>From orders, by day</h4>
      <table className="rc-table"><thead><tr><th>Day</th><th>Delivered</th><th>Customers paid</th><th>Runner keeps</th><th>Free deliveries</th><th>Commissions</th></tr></thead>
        <tbody>{view.days.map(([day, x]) => <tr key={day}><td>{day}</td><td>{x.orders}</td><td>{J(x.total)}</td><td>{J(x.keeps)}</td><td>{J(x.free)}</td><td>{J(x.commissions)}</td></tr>)}</tbody>
      </table>
      {!view.days.length && <p className="rc-small">Nothing delivered in this period yet.</p>}
    </section>
  );
}
