// src/OrderWatch.js
// No store has a tablet yet (24 Nov 2026), so the owner answers for every
// store from the console's Order desk. This keeps watch on every page: every
// 15 seconds it reads the open orders (electron/ops.js orderPing, no customer
// details) and raises a Mac alert with a sound for
//   - each new order,
//   - an order waiting for the store's yes: again every minute, with the
//     minutes left before Runner cancels it (shared.ts STORE_CONFIRM_MS),
//   - an order with no runner for 2 minutes: again every 2 minutes.
// The Dock icon shows how many orders are waiting on the owner, and the status
// bar says so too. Acting on them is done on the Order desk (OrderDesk.js).
import { useEffect, useState } from 'react';
import { J } from './runnerOps';

const POLL_MS = 15 * 1000;
const STORE_REPEAT_MS = 60 * 1000;
const RUNNER_AFTER_MS = 2 * 60 * 1000, RUNNER_REPEAT_MS = 2 * 60 * 1000;

const watch = { waiting: 0, subs: new Set() };
const emit = () => watch.subs.forEach(f => f(watch.waiting));
/** How many orders are waiting on the owner right now (for the status bar). */
export function useOrdersWaiting() {
  const [n, setN] = useState(watch.waiting);
  useEffect(() => { watch.subs.add(setN); return () => watch.subs.delete(setN); }, []);
  return n;
}

function chime(urgent) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    (urgent ? [988, 740, 988, 740] : [660, 880]).forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.2; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); o.start(t); o.stop(t + 0.2); });
  } catch {}
}
const target = () => { try { return JSON.parse(localStorage.getItem('jc_runner_target')) || null; } catch { return null; } };
// What an order is waiting for (the same reading as the Order desk)
const needsStore = o => o.status === 'pending' && !!o.verifiedAt && Number(o.storeAskedAt) > 0 && !o.storeConfirmedAt;
const needsRunner = o => o.status === 'pending' && !!o.verifiedAt && !needsStore(o) && o.fulfilment !== 'pickup' && !o.dasherId;
const needsDoor = o => o.status === 'on_the_way' && o.paymentStatus === 'cash_due';

/** Mounted once by the app. */
export default function OrderWatch({ api, notify, badge }) {
  useEffect(() => {
    if (!api?.orderPing) return undefined;
    let stop = false, timer = null, known = null;
    const last = new Map(); // order id + kind → when it was last announced
    const say = (key, every, title, body, urgent) => {
      const t = Date.now();
      if (every && t - (last.get(key) || 0) < every) return;
      last.set(key, t);
      notify?.(title, body); chime(urgent);
      try { localStorage.setItem('rc_tab', 'desk'); } catch {}
    };
    const tick = async () => {
      const tg = target();
      if (tg?.project) {
        const r = await api.orderPing(tg.project).catch(() => null);
        if (!stop && r?.ok) {
          const now = Date.now(), ids = new Set(r.orders.map(o => o.id));
          for (const o of r.orders) {
            const where = `${o.storeName || 'A store'} · ${o.code} · ${J(o.totalAmount)}`;
            if (known && !known.has(o.id)) say(`${o.id}:new`, 0, 'New Runner order', `${where}. Open the Order desk.`, false);
            if (needsStore(o)) {
              const left = Math.max(0, Math.ceil((Number(o.storeAnswerBy) - now) / 60000));
              say(`${o.id}:store`, STORE_REPEAT_MS, `Answer for ${o.storeName || 'the store'}`, `${o.code} · ${J(o.totalAmount)}. Cancelled in ${left} min unless you say yes on the Order desk.`, left <= 3);
            } else if (needsRunner(o) && now - Number(o.storeConfirmedAt || o.verifiedAt || o.createdAt) >= RUNNER_AFTER_MS) {
              say(`${o.id}:runner`, RUNNER_REPEAT_MS, 'Order needs a runner', `${where}. Give it to a runner or take it yourself.`, false);
            }
          }
          for (const k of [...last.keys()]) if (!ids.has(k.split(':')[0])) last.delete(k);
          known = ids;
          watch.waiting = r.orders.filter(o => needsStore(o) || needsRunner(o) || needsDoor(o)).length;
          badge?.(watch.waiting); emit();
        }
      }
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, 3000);
    return () => { stop = true; clearTimeout(timer); };
  }, [api, notify, badge]);
  return null;
}
