// electron/ops.js
// Runner control room: a read-only snapshot of how Runner is running. It reads
// Runner's database and Google's own status pages with this Mac's Firebase CLI
// login, the same way venture.js does. It never writes, never deploys and never
// stores a key.
//
// Personal data: orders and bank transfers are read without names, phone
// numbers, emails or addresses. The only personal fields read are a runner's name and phone (the
// owner has to be able to call them), admin emails (the admin list), and the
// name of each customer on the cash list (the owner decides who may pay cash).
// The order desk (desk, below) is the exception: to facilitate open orders it
// reads each one's customer first name, place, note and items, and the coin
// lookup (findUser) reads the one account the owner searched for.
// A store's phone number is its public business number.
//
// Writing: the control room changes Runner only through ownerAction (below):
// Runner's own server endpoint, which checks this login can already write
// Runner's database, applies the change in a transaction and logs it.
//
// Cost: every Runner document read is billed. Checks run at three speeds:
//   fast    every refresh (kept at least a minute): open orders, today's orders and money
//   medium  every 10 minutes: stores, runners, floats, admins, Google's status pages
//   slow    every hour: the last 7 days of orders, sign-ups and menus
//   speed   every 6 hours: the last 7 days of anonymous speed reports from
//           real phones (at most 3,000, newest first)
// Finished days are therefore read about once an hour, not on every refresh.

const path = require('path');
const fs = require('fs/promises');
const { execFile } = require('child_process');
const dns = require('dns').promises;

// Firebase Hosting's address for custom domains: the domain's A record must
// point here directly (Cloudflare's proxy, the orange cloud, breaks it).
const FIREBASE_HOSTING_IP = '199.36.158.100';
// Two callable functions, asked without signing in: a running server says
// "sign in first" (4xx); a stopped one (billing closed, outage) says 5xx.
const PROBE_FUNCTIONS = ['claimLaunchCode', 'myReferral'];
const FAST_MS = 60 * 1000, MEDIUM_MS = 10 * 60 * 1000, SLOW_MS = 60 * 60 * 1000, MENU_MS = 6 * 60 * 60 * 1000, SPEED_MS = 6 * 60 * 60 * 1000;
const SCHEDULER_REGION = 'us-central1'; // where Firebase puts scheduled jobs unless told otherwise
const JAMAICA_OFFSET_MS = -5 * 60 * 60 * 1000; // no daylight saving
const dayStart = now => Math.floor((now + JAMAICA_OFFSET_MS) / 86400000) * 86400000 - JAMAICA_OFFSET_MS;

const fromValue = v => {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromValue(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  return null;
};
const num = n => ({ integerValue: String(n) });
const str = s => ({ stringValue: s });
const cmp = (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } });
const all = filters => (filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } });
const oneOf = list => ({ arrayValue: { values: list.map(str) } });

const BASE = project => `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
const unauthorized = () => Object.assign(new Error('unauthorized'), { code: 401 });

// One query. `rows` also carry `movedAt`: when the document last changed.
async function query(project, token, { parent, collectionId, allDescendants, where, orderBy, fields, limit }) {
  const body = { structuredQuery: {
    from: [{ collectionId, ...(allDescendants ? { allDescendants: true } : {}) }],
    select: { fields: fields.map(fieldPath => ({ fieldPath })) },
    ...(where ? { where } : {}),
    ...(orderBy ? { orderBy: [{ field: { fieldPath: orderBy }, direction: 'DESCENDING' }] } : {}),
    limit,
  } };
  const r = await fetch(`${BASE(project)}${parent ? `/${parent}` : ''}:runQuery`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 401) throw unauthorized();
  const out = await r.json();
  if (!Array.isArray(out)) throw new Error(out?.error?.message || 'Query failed');
  const rows = out.filter(x => x.document).map(x => ({
    id: x.document.name.split('/').pop(),
    parent: x.document.name.split('/').slice(-3, -2)[0],
    movedAt: Date.parse(x.document.updateTime) || null,
    ...Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, fromValue(v)])),
  }));
  return { rows, hitLimit: rows.length >= limit };
}
// Several documents at once, only the named fields.
async function batchGet(project, token, paths, fields) {
  if (!paths.length) return {};
  const r = await fetch(`${BASE(project)}:batchGet`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: paths.map(p => `projects/${project}/databases/(default)/documents/${p}`), mask: { fieldPaths: fields } }) });
  if (r.status === 401) throw unauthorized();
  const out = await r.json();
  if (!Array.isArray(out)) throw new Error(out?.error?.message || 'Read failed');
  return Object.fromEntries(out.filter(x => x.found).map(x => [x.found.name.split('/').pop(), Object.fromEntries(Object.entries(x.found.fields || {}).map(([k, v]) => [k, fromValue(v)]))]));
}
async function getDoc(project, token, docPath) {
  const r = await fetch(`${BASE(project)}/${docPath}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) throw unauthorized();
  const serverNow = Date.parse(r.headers.get('date') || '') || null;
  if (r.status === 404) return { doc: null, serverNow };
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);
  return { doc: Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, fromValue(v)])), serverNow };
}
// A Google status page (read-only GET or a read-only POST such as a log search)
async function google(token, project, url, body) {
  const r = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': project, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (r.status === 401) throw unauthorized();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j?.error?.message || `HTTP ${r.status}`), { status: r.status, disabled: j?.error?.details?.some?.(d => d.reason === 'SERVICE_DISABLED') });
  return j;
}

// A part that failed is reported as failed. It is never turned into "none".
const part = async job => {
  try { return { ok: true, ...(await job()) }; }
  catch (e) { if (e.code === 401) throw e; return { ok: false, error: e.message || 'Could not check', disabled: !!e.disabled }; }
};

const ORDER_FIELDS = ['status', 'paymentStatus', 'paymentMethod', 'fulfilment', 'storeId', 'storeName', 'totalAmount', 'deliveryFee', 'platformFeeJmd', 'dasherPayoutJmd',
  'createdAt', 'verifiedAt', 'acceptedAt', 'paidAt', 'deliveredAt', 'readyAt', 'cancelledAt', 'cancelReason', 'deliveryMins', 'payDeadline',
  'storeAskedAt', 'storeAnswerBy', 'storeConfirmedAt', 'slotDispatchAt', 'pickupSlot', 'pickupSlotAt', 'placedVia', 'waGuest', 'receipt.code', 'dasherId', 'refundAttemptFailed', 'refundAttemptReason', 'groupId', 'deliveryDiscountJmd', 'studentId', 'ask.place', 'waterRun.trip'];
// The order code is what everyone uses to talk about an order
const tidyOrder = ({ receipt, ...o }) => ({ ...o, code: receipt?.code || o.id.slice(-6).toUpperCase(), hasRunner: !!o.dasherId });

// Where a domain's DNS points. A lookup can fail for reasons that have nothing
// to do with the domain (the Mac just woke, Wi-Fi dropped, one DNS server is
// slow), and on 22 Oct 2026 one such blip showed "uwi-runner.online points to
// nothing" while it was fine. So: ask the Mac's DNS, then Cloudflare's and
// Google's directly, then the Mac's own resolver; a domain counts as pointing
// nowhere only when DNS answers that it has no address (NXDOMAIN / no data).
// If none of them could be reached, `failed` says so and it is "couldn't check".
async function addressesOf(name) {
  const NO_ADDRESS = ['ENOTFOUND', 'ENODATA', 'NXDOMAIN'];
  const ways = [
    () => dns.resolve4(name),
    () => { const r = new dns.Resolver({ timeout: 4000, tries: 2 }); r.setServers(['1.1.1.1', '8.8.8.8']); return r.resolve4(name); },
    async () => (await dns.lookup(name, { all: true, family: 4 })).map(x => x.address),
  ];
  let answeredEmpty = false, lastError = null;
  for (const way of ways) {
    try { const ips = await way(); if (ips.length) return { ips, failed: null }; answeredEmpty = true; }
    catch (e) { if (NO_ADDRESS.includes(e.code)) answeredEmpty = true; else lastError = e.code || e.message; }
  }
  return { ips: [], failed: answeredEmpty ? null : (lastError || 'no DNS server answered') };
}

// ── Runner's own folder: its lists, its web address, its newest code ──────
// shared.ts holds every status, reason and time limit. They are read from
// there so the control room can't drift from what Runner actually does.
async function sharedLists(dir) {
  const src = await fs.readFile(path.join(dir, 'functions', 'src', 'shared.ts'), 'utf8');
  const union = name => {
    const m = new RegExp(`export type ${name} =([\\s\\S]*?);`).exec(src);
    if (!m) return null;
    return [...m[1].replace(/\/\/.*$/gm, '').matchAll(/'([a-z_]+)'/g)].map(x => x[1]);
  };
  const limits = {};
  for (const m of src.matchAll(/export const ([A-Z_]+_(?:MS|JMD|SIZE|WAVE))\s*=\s*([\d\s*+.]+);/g)) {
    if (/^[\d\s*+.]+$/.test(m[2])) limits[m[1]] = m[2].split('+').reduce((t, term) => t + term.split('*').reduce((p, f) => p * Number(f), 1), 0);
  }
  for (const m of src.matchAll(/export const (MAX_ACTIVE_ORDERS|TOKEN_JMD|PLATFORM_TAKE_RATE)\s*=\s*([\d.]+);/g)) limits[m[1]] = Number(m[2]);
  // The on/off switches, shown under Is it running → What is switched on
  const flags = {};
  for (const m of src.matchAll(/export const ([A-Z_]+)\s*=\s*(true|false);/g)) flags[m[1]] = m[2] === 'true';
  return { orderStatus: union('OrderStatus'), paymentStatus: union('PaymentStatus'), cancelReason: union('CancelReason'), limits, flags };
}
// Only the public web address is taken from Runner's settings file; every
// other line in it is ignored and nothing from it leaves this function.
async function appUrl(dir, project) {
  for (const f of [`.env.${project}`, '.env']) {
    const text = await fs.readFile(path.join(dir, 'functions', f), 'utf8').catch(() => '');
    const m = /^\s*APP_URL\s*=\s*["']?(https:\/\/[A-Za-z0-9.-]+(?::\d+)?)\/?["']?\s*$/m.exec(text);
    if (m) return m[1];
  }
  return null;
}
// Two settings reduced to yes or no: whether the bank details are filled in, and
// whether card payments are on in the website build. Their values never leave here.
async function settings(dir, project) {
  const read = f => fs.readFile(path.join(dir, f), 'utf8').catch(() => '');
  const bank = /^\s*WA_BANK_DETAILS\s*=\s*["']?[^"'\s#]/m.test(await read(`functions/.env.${project}`));
  const cards = /^\s*EXPO_PUBLIC_CARD_PAYMENTS\s*=\s*["']?on\b/m.test(await read('.env'));
  return { bank, cards };
}
const git = (dir, args) => new Promise(resolve => execFile('git', args, { cwd: dir, timeout: 8000 }, (err, out) => resolve(err ? null : String(out).trim())));
async function newestCode(dir) {
  const line = await git(dir, ['log', '-1', '--format=%ct|%s', 'main']) || await git(dir, ['log', '-1', '--format=%ct|%s']);
  if (!line) throw new Error('Could not read the Runner folder\'s history');
  const [t, ...msg] = line.split('|');
  // Finished work still sitting in the folder, and when the rules last changed
  const dirty = await git(dir, ['status', '--porcelain']);
  const rulesAt = async f => Number(await git(dir, ['log', '-1', '--format=%ct', 'main', '--', f])) * 1000 || null;
  return { at: Number(t) * 1000, message: msg.join('|').slice(0, 140), unsaved: dirty === null ? null : dirty ? dirty.split('\n').length : 0,
    firestoreRulesAt: await rulesAt('firestore.rules'), storageRulesAt: await rulesAt('storage.rules') };
}

// ── The three speeds ──────────────────────────────────────────────────────
async function fast(project, token, ctx) {
  const { now, today, siteUrl } = ctx;
  const q = spec => part(() => query(project, token, spec));
  const orders = spec => part(async () => { const r = await query(project, token, spec); return { rows: r.rows.map(tidyOrder), hitLimit: r.hitLimit }; });
  const PAY = ['status', 'purpose', 'amountJmd', 'createdAt', 'orderId', 'failReason', 'reviewReason', 'returnVerifiedAt'];
  const [ordersActive, ordersToday, paymentsOpen, paymentsToday, walletToday, floatToday, transfers, site, scheduler, server] = await Promise.all([
    // Anything still open, whatever day it was placed
    orders({ collectionId: 'orders', where: cmp('status', 'IN', oneOf(['pending', 'accepted', 'picking_up', 'on_the_way'])), fields: ORDER_FIELDS, limit: 150 }),
    orders({ collectionId: 'orders', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(today)), orderBy: 'createdAt', fields: ORDER_FIELDS, limit: 800 }),
    // The same list Runner admin shows under "Card payments to check", plus confirmed-but-not-applied
    q({ collectionId: 'payments', where: cmp('status', 'IN', oneOf(['pending', 'review', 'verified'])), orderBy: 'createdAt', fields: PAY, limit: 50 }),
    q({ collectionId: 'payments', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(today - 3600000)), orderBy: 'createdAt', fields: PAY, limit: 500 }),
    // Coin movements today; the note is only kept for top-ups an admin made by hand
    part(async () => { const r = await query(project, token, { collectionId: 'walletTx', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(today)), orderBy: 'createdAt', fields: ['type', 'orderId', 'amountJmd', 'createdAt', 'note', 'paymentId'], limit: 1500 });
      return { rows: r.rows.map(({ note, ...t }) => (t.type === 'admin_adjust' ? { ...t, note: String(note || '').slice(0, 120) } : t)), hitLimit: r.hitLimit }; }),
    q({ collectionId: 'floatTx', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(today)), orderBy: 'createdAt', fields: ['kind', 'targetId', 'orderId', 'amountJmd', 'note', 'createdAt', 'by'], limit: 1000 }),
    // WhatsApp bank transfers an admin has to check: customers wait on these, so every refresh (Runner: functions/src/botOrders.ts)
    part(async () => {
      const F = ['status', 'amountJmd', 'proofAt', 'createdAt'];
      const [open, late] = await Promise.all([
        query(project, token, { collectionId: 'transferPayments', where: cmp('status', 'EQUAL', str('pending_review')), fields: F, limit: 100 }),
        // Timed out with a picture sent, last 7 days: the customer may really have paid
        query(project, token, { collectionId: 'transferPayments', where: all([cmp('status', 'EQUAL', str('timed_out')), cmp('proofAt', 'GREATER_THAN_OR_EQUAL', num(now - 7 * 86400000))]), fields: F, limit: 100 }),
      ]);
      return { rows: [...open.rows, ...late.rows], hitLimit: open.hitLimit || late.hitLimit };
    }),
    part(async () => {
      const url = siteUrl;
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10000);
      try { const t0 = Date.now(); const r = await fetch(url, { signal: ctl.signal, redirect: 'follow' }); return { url, status: r.status, ms: Date.now() - t0 }; }
      catch (e) { return { url, status: 0, down: e.name === 'AbortError' ? 'It took more than 10 seconds to answer' : 'It did not answer' }; }
      finally { clearTimeout(timer); }
    }),
    part(async () => {
      const j = await google(token, project, `https://cloudscheduler.googleapis.com/v1/projects/${project}/locations/${SCHEDULER_REGION}/jobs?pageSize=50`);
      return { jobs: (j.jobs || []).map(x => ({ name: x.name.split('/').pop(), state: x.state, lastRunAt: Date.parse(x.lastAttemptTime) || null, failed: !!(x.status && x.status.code) })) };
    }),
    // Is the server answering at all? (On 16 Oct 2026 a declined card closed the
    // billing account and every function returned 503 while billing still
    // said "enabled".) No sign-in is sent, so nothing runs past the door.
    part(async () => {
      const ask = async name => {
        const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10000);
        try {
          const r = await fetch(`https://${SCHEDULER_REGION}-${project}.cloudfunctions.net/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"data":{}}', signal: ctl.signal });
          return { name, status: r.status };
        } catch { return { name, status: 0 }; } finally { clearTimeout(timer); }
      };
      const answers = await Promise.all(PROBE_FUNCTIONS.map(ask));
      return { answers, up: answers.filter(a => a.status > 0 && a.status < 500).length, asked: answers.length };
    }),
  ]);
  return { ordersActive, ordersToday, paymentsOpen, paymentsToday, walletToday, floatToday, transfers, site, scheduler, server, at: now };
}

async function medium(project, token, ctx, dir) {
  const { now } = ctx;
  const q = spec => part(() => query(project, token, spec));
  const g = (url, body) => google(token, project, url, body);
  const hourAgo = new Date(now - 3600000).toISOString();
  const logs = filter => g('https://logging.googleapis.com/v2/entries:list', { resourceNames: [`projects/${project}`], filter: `${filter} AND timestamp>="${hourAgo}"`, orderBy: 'timestamp desc', pageSize: 100 });
  const AUDIT = 'logName:"cloudaudit.googleapis.com"';
  const firstLine = e => String(e.jsonPayload?.message || e.textPayload || '').split('\n')[0].slice(0, 160);
  // Runner's own address comes from its settings file, not from the last check
  const address = await appUrl(dir, project).catch(() => null) || ctx.siteUrl;
  const siteHost = (() => { try { return new URL(address).hostname; } catch { return null; } })();
  const hosts = [...new Set([siteHost, `${project}.web.app`].filter(Boolean))];
  const [stores, storeFloats, dashers, runners, storeLogins, admins, errors, pushes, release, functions, policies, billing, backups, lists, url, code,
    launchCodes, problems, freeDeliveries, domains, signInHosts, fnErrors, topupBatches, whatsappStats, botLessons, sellerApps, botHelp, suggestions, rulesLive, keys] = await Promise.all([
    q({ collectionId: 'stores', fields: ['name', 'phone', 'isOpen', 'hours', 'model', 'colorNo', 'estimatedTime', 'offersPickup', 'pickupPointId', 'dailyMenu', 'pickupSlots', 'autoConfirm'], limit: 150 }),
    q({ collectionId: 'storeFloats', fields: ['floatJmd'], limit: 150 }),
    q({ collectionId: 'dashers', fields: ['isOnline', 'floatJmd', 'cashOwedJmd', 'lastSeenAt', 'offlineReason', 'offlineAt', 'activeOrderId', 'activeOrderIds'], limit: 400 }),
    // Runners: name and phone are read so the owner can call them; nothing else personal
    q({ collectionId: 'users', where: cmp('role', 'EQUAL', str('dasher')), fields: ['name', 'phone', 'dasherStatus', 'createdAt', 'isActive'], limit: 400 }),
    // Store tablet logins: which store, switched on, and whether the tablet can get alerts (yes or no only)
    part(async () => { const r = await query(project, token, { collectionId: 'users', where: cmp('role', 'EQUAL', str('store')), fields: ['storeId', 'storeName', 'isActive', 'pushToken'], limit: 200 });
      return { rows: r.rows.map(({ pushToken, ...u }) => ({ ...u, canNotify: !!pushToken })), hitLimit: r.hitLimit }; }),
    q({ collectionId: 'users', where: cmp('role', 'EQUAL', str('admin')), fields: ['email', 'isActive', 'createdAt'], limit: 50 }),
    // Google's own audit entries are left out: a brief quota limit while deploying
    // logged an error against runnerSellCoins on 30 Oct and read as a payment problem.
    // A deploy that really failed shows under "Every server function".
    part(async () => { const j = await logs(`severity>=ERROR AND NOT ${AUDIT}`); return { rows: (j.entries || []).map(e => ({ at: Date.parse(e.timestamp), where: e.resource?.labels?.service_name || e.resource?.labels?.function_name || e.resource?.type || '', text: firstLine(e) })), more: !!j.nextPageToken }; }),
    part(async () => { const j = await logs('(jsonPayload.message:"Dead web push token" OR jsonPayload.message:"push failed" OR jsonPayload.message:"Push notification failed" OR jsonPayload.message:"push batch failed")');
      const rows = (j.entries || []).map(e => firstLine(e)); return { dead: rows.filter(t => /Dead/i.test(t)).length, failed: rows.filter(t => !/Dead/i.test(t)).length, more: !!j.nextPageToken }; }),
    part(async () => { const j = await g(`https://firebasehosting.googleapis.com/v1beta1/sites/${project}/releases?pageSize=1`); const r = (j.releases || [])[0];
      return r ? { at: Date.parse(r.releaseTime), message: r.message || '', by: r.releaseUser?.email || '', type: r.type } : { at: null }; }),
    part(async () => { const j = await g(`https://cloudfunctions.googleapis.com/v2/projects/${project}/locations/-/functions?pageSize=200`);
      return { names: (j.functions || []).map(f => f.name.split('/').pop()), at: Math.max(0, ...(j.functions || []).map(f => Date.parse(f.updateTime) || 0)) || null,
        // Each function's own state: ACTIVE, or FAILED / DEPLOYING / DELETING
        rows: (j.functions || []).map(f => ({ name: f.name.split('/').pop(), state: f.state || '', updatedAt: Date.parse(f.updateTime) || null, trigger: f.eventTrigger ? 'event' : 'call' })) }; }),
    part(async () => { const j = await g(`https://monitoring.googleapis.com/v3/projects/${project}/alertPolicies?pageSize=50`);
      return { rows: (j.alertPolicies || []).map(a => ({ name: a.displayName, on: a.enabled !== false, emails: (a.notificationChannels || []).length })) }; }),
    // "Enabled" only says a billing account is linked. The account itself can be
    // closed (a declined card), which stops the server all the same.
    part(async () => {
      const j = await g(`https://cloudbilling.googleapis.com/v1/projects/${project}/billingInfo`);
      const account = (j.billingAccountName || '').split('/').pop();
      let open = null;
      if (account) { try { open = (await g(`https://cloudbilling.googleapis.com/v1/billingAccounts/${account}`)).open !== false; } catch { open = null; } }
      return { enabled: !!j.billingEnabled, account, open };
    }),
    part(async () => {
      const [b, s] = await Promise.all([g(`https://firestore.googleapis.com/v1/projects/${project}/locations/-/backups`), g(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/backupSchedules`)]);
      const ready = (b.backups || []).filter(x => x.state === 'READY').map(x => Date.parse(x.snapshotTime)).filter(Boolean);
      return { last: ready.length ? Math.max(...ready) : null, scheduled: (s.backupSchedules || []).length > 0 };
    }),
    part(() => sharedLists(dir)),
    part(async () => ({ url: await appUrl(dir, project) })),
    part(() => newestCode(dir)),
    // Launch codes: only when each was made and used. Who used it is not read.
    q({ collectionId: 'launchCodes', fields: ['createdAt', 'usedAt'], limit: 200 }),
    // Students' reports of a delivered order gone wrong, last 14 days (Runner's functions/src/problems.ts)
    part(async () => { const r = await query(project, token, { collectionId: 'orders', where: cmp('problem.at', 'GREATER_THAN_OR_EQUAL', num(now - 14 * 86400000)), orderBy: 'problem.at',
      fields: ['problem', 'receipt.code', 'storeName', 'dasherId', 'deliveredAt', 'totalAmount', 'fulfilment', 'dasherPayoutJmd'], limit: 100 });
      return { rows: r.rows.map(tidyOrder), hitLimit: r.hitLimit }; }),
    // Free deliveries students still hold (launch packs and referral rewards)
    q({ collectionId: 'wallets', where: cmp('freeDeliveries', 'GREATER_THAN', num(0)), fields: ['freeDeliveries'], limit: 3000 }),
    // The site's own domain: Firebase's view of it, and where its DNS really points
    part(async () => {
      const j = await g(`https://firebasehosting.googleapis.com/v1beta1/projects/${project}/sites/${project}/customDomains`);
      const rows = await Promise.all((j.customDomains || []).map(async d => {
        const name = d.name.split('/').pop();
        const { ips, failed } = await addressesOf(name);
        // direct: true / false, or null when no DNS server could be reached (not the same as "points nowhere")
        return { name, host: d.hostState || '', ownership: d.ownershipState || '', cert: d.cert?.state || '', ips, dnsFailed: failed || null,
          direct: failed ? null : ips.includes(FIREBASE_HOSTING_IP) };
      }));
      return { rows };
    }),
    // Every Runner address must be allowed for sign-in and for the bot check, or
    // Google sign-in hangs and the database refuses the app on that address
    part(async () => {
      const [auth, keys] = await Promise.all([
        g(`https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`),
        g(`https://recaptchaenterprise.googleapis.com/v1/projects/${project}/keys?pageSize=50`),
      ]);
      const web = (keys.keys || []).filter(k => k.webSettings);
      return { hosts, missing: hosts.map(h => ({ host: h,
        signIn: !(auth.authorizedDomains || []).includes(h),
        botCheck: web.length > 0 && !web.some(k => k.webSettings.allowAllDomains || (k.webSettings.allowedDomains || []).includes(h)),
      })).filter(m => m.signIn || m.botCheck) };
    }),
    // Every function's errors over the last 24 hours, counted per function
    // (Cloud Run names a function's service in lower case), with its newest one
    part(async () => {
      const j = await g('https://logging.googleapis.com/v2/entries:list', { resourceNames: [`projects/${project}`],
        filter: `severity>=ERROR AND NOT ${AUDIT} AND timestamp>="${new Date(now - 86400000).toISOString()}"`, orderBy: 'timestamp desc', pageSize: 500 });
      const by = {};
      (j.entries || []).forEach(e => {
        const where = String(e.resource?.labels?.service_name || e.resource?.labels?.function_name || '').toLowerCase();
        if (!where) return;
        const b = by[where] || (by[where] = { n: 0, lastAt: Date.parse(e.timestamp), last: firstLine(e) });
        b.n += 1;
      });
      return { by, more: !!j.nextPageToken };
    }),
    // Top-up card batches: who holds each, and what has been redeemed (cash the seller owes Runner)
    q({ collectionId: 'topupBatches', fields: ['holder', 'valueJmd', 'count', 'redeemedCount', 'redeemedJmd', 'voidedCount', 'needsActivation', 'activatedAt', 'createdAt'], limit: 300 }),
    // WhatsApp assistant: messages and AI tokens per day (Runner: functions/src/whatsapp.ts)
    q({ collectionId: 'whatsappStats', fields: ['messages', 'inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'], limit: 400 }),
    // What the WhatsApp assistant has learned: 'draft' waits for the owner, 'live' is in use (Runner: functions/src/botLearning.ts)
    q({ collectionId: 'botLearning', fields: ['text', 'status', 'turns', 'createdAt', 'approvedAt'], limit: 5 }),
    // Businesses that asked to sell on Runner, not answered yet
    q({ collectionId: 'sellerApplications', where: cmp('status', 'EQUAL', str('new')), fields: ['createdAt'], limit: 50 }),
    // WhatsApp customers who asked for a person, last hour. Runner logs the last 4 digits of the number only.
    part(async () => { const j = await logs('jsonPayload.message:"WhatsApp customer asked for a person"'); return { rows: (j.entries || []).map(e => ({ at: Date.parse(e.timestamp), last4: String(e.jsonPayload?.phone || '').slice(-4) })) }; }),
    // Places students asked Runner to add (Ask Runner), most recent first
    q({ collectionId: 'storeSuggestions', orderBy: 'lastAt', fields: ['place', 'count', 'lastAt'], limit: 20 }),
    // When the database and photo rules last went live
    part(async () => {
      const j = await g(`https://firebaserules.googleapis.com/v1/projects/${project}/releases?pageSize=20`);
      const when = re => Math.max(0, ...(j.releases || []).filter(x => re.test(x.name)).map(x => Date.parse(x.updateTime) || 0)) || null;
      return { firestoreAt: when(/cloud\.firestore/), storageAt: when(/firebase\.storage/) };
    }),
    part(() => settings(dir, project)),
  ]);
  // Batch kitchens: today's dishes for each daily-menu store. Normal stores take no reads.
  const today = new Date(now + JAMAICA_OFFSET_MS).toISOString().slice(0, 10);
  const dailyMenus = await part(async () => {
    const daily = (stores.ok ? stores.rows : []).filter(s => s.dailyMenu === true);
    const lists = await Promise.all(daily.map(async s => [s.id, (await query(project, token, { parent: `stores/${s.id}`, collectionId: 'menuItems', where: cmp('onDate', 'EQUAL', str(today)), fields: ['onDate'], limit: 100 })).rows.length]));
    return { by: Object.fromEntries(lists) };
  });
  return { stores, storeFloats, dashers, runners, storeLogins, admins, errors, pushes, release, functions, policies, billing, backups, lists, url, code,
    launchCodes, problems, freeDeliveries, domains, signInHosts, fnErrors, topupBatches, whatsappStats, botLessons, sellerApps, botHelp, suggestions, rulesLive, keys, dailyMenus, at: now };
}

// Measured use for the cost forecast (src/runnerCost.js) and the deploy count:
// the last 30 full days, from Google's own meters, by function and by UTC day.
async function usageMonth(project, token, { now, dir }) {
  const end = Math.floor(now / 86400000) * 86400000, start = end - 30 * 86400000;
  const metric = async (type, aligner, group) => {
    const qs = new URLSearchParams({ filter: `metric.type="${type}"`, 'interval.startTime': new Date(start).toISOString(), 'interval.endTime': new Date(end).toISOString(),
      'aggregation.alignmentPeriod': '86400s', 'aggregation.perSeriesAligner': aligner, 'aggregation.crossSeriesReducer': 'REDUCE_SUM' });
    if (group) qs.append('aggregation.groupByFields', group);
    const j = await google(token, project, `https://monitoring.googleapis.com/v3/projects/${project}/timeSeries?${qs}`);
    return (j.timeSeries || []).flatMap(t => (t.points || []).map(p => ({ key: t.resource?.labels?.service_name, d: new Date(Date.parse(p.interval.endTime) - 1000).toISOString().slice(0, 10), v: Number(p.value?.int64Value ?? p.value?.doubleValue ?? 0) })));
  };
  const [reads, writes, deletes, hosting, seconds, stored, fns, repos, jobs, releases, builds, limits, log] = await Promise.all([
    metric('firestore.googleapis.com/document/read_ops_count', 'ALIGN_SUM'),
    metric('firestore.googleapis.com/document/write_ops_count', 'ALIGN_SUM'),
    metric('firestore.googleapis.com/document/delete_ops_count', 'ALIGN_SUM'),
    metric('firebasehosting.googleapis.com/network/sent_bytes_count', 'ALIGN_SUM'),
    metric('run.googleapis.com/container/billable_instance_time', 'ALIGN_SUM', 'resource.label.service_name'),
    metric('storage.googleapis.com/storage/total_bytes', 'ALIGN_MEAN'),
    google(token, project, `https://cloudfunctions.googleapis.com/v2/projects/${project}/locations/-/functions?pageSize=200`),
    google(token, project, `https://artifactregistry.googleapis.com/v1/projects/${project}/locations/${SCHEDULER_REGION}/repositories`),
    google(token, project, `https://cloudscheduler.googleapis.com/v1/projects/${project}/locations/${SCHEDULER_REGION}/jobs?pageSize=50`),
    google(token, project, `https://firebasehosting.googleapis.com/v1beta1/sites/${project}/channels/live/releases?pageSize=100`),
    google(token, project, `https://cloudbuild.googleapis.com/v1/projects/${project}/locations/${SCHEDULER_REGION}/builds?pageSize=300`),
    fs.readFile(path.join(dir, 'deploy-limits.json'), 'utf8').then(JSON.parse).catch(() => null),
    fs.readFile(path.join(dir, '.deploy-log.json'), 'utf8').then(JSON.parse).catch(() => []),
  ]);
  const days = {};
  const day = d => (days[d] = days[d] || { d, reads: 0, writes: 0, deletes: 0, hostingBytes: 0, seconds: {} });
  for (const [rows, key] of [[reads, 'reads'], [writes, 'writes'], [deletes, 'deletes'], [hosting, 'hostingBytes']]) for (const r of rows) day(r.d)[key] += r.v;
  for (const r of seconds) if (r.key) day(r.d).seconds[r.key] = r.v;
  const functions = Object.fromEntries((fns.functions || []).map(f => [f.name.split('/').pop().toLowerCase(), {
    warm: Number(f.serviceConfig?.minInstanceCount) > 0, cpu: Number(f.serviceConfig?.availableCpu) || 1, gib: (parseInt(f.serviceConfig?.availableMemory, 10) || 256) / 1024 }]));
  return {
    days: Object.values(days).sort((a, b) => a.d.localeCompare(b.d)), functions,
    storageBytes: stored.reduce((t, r) => (r.d > t.d ? r : t), { d: '', v: 0 }).v,
    imagesBytes: (repos.repositories || []).reduce((t, r) => t + Number(r.sizeBytes || 0), 0),
    schedulerJobs: (jobs.jobs || []).length,
    deployTimes: [...(releases.releases || []).map(r => Date.parse(r.releaseTime)), ...(builds.builds || []).map(b => Date.parse(b.startTime))].filter(t => now - t < 30 * 86400000),
    limits, overrides: Array.isArray(log) ? log.filter(x => x && x.override).slice(-5) : [],
  };
}

async function slow(project, token, ctx) {
  const { now, today } = ctx;
  const since = today - 7 * 86400000;
  const [ordersWeek, signups, appCheck, budgets, usage, trust] = await Promise.all([
    part(async () => {
      const r = await query(project, token, { collectionId: 'orders', where: all([cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(since)), cmp('createdAt', 'LESS_THAN', num(today))]), orderBy: 'createdAt',
        fields: ['status', 'storeId', 'storeName', 'totalAmount', 'deliveryFee', 'platformFeeJmd', 'dasherPayoutJmd', 'createdAt', 'acceptedAt', 'paidAt', 'deliveredAt', 'deliveryMins', 'cancelReason', 'fulfilment', 'dasherId', 'studentId', 'receipt.code', 'paymentMethod', 'paymentStatus', 'refundAttemptFailed', 'refundAttemptReason'], limit: 3000 });
      return { rows: r.rows.map(({ movedAt, ...o }) => tidyOrder(o)), hitLimit: r.hitLimit };
    }),
    // Sign-ups: only when each account was made and what kind it is
    part(() => query(project, token, { collectionId: 'users', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(since)), orderBy: 'createdAt', fields: ['role', 'createdAt'], limit: 2000 })),
    // App Check: share of requests that carried valid proof, last 7 days, per service
    part(async () => {
      const qs = new URLSearchParams({ filter: 'metric.type="firebaseappcheck.googleapis.com/services/verification_count"', 'interval.startTime': new Date(now - 7 * 86400000).toISOString(), 'interval.endTime': new Date(now).toISOString(),
        'aggregation.alignmentPeriod': '604800s', 'aggregation.perSeriesAligner': 'ALIGN_SUM', 'aggregation.crossSeriesReducer': 'REDUCE_SUM' });
      qs.append('aggregation.groupByFields', 'metric.label.security'); qs.append('aggregation.groupByFields', 'resource.label.service_id');
      const [series, services] = await Promise.all([google(token, project, `https://monitoring.googleapis.com/v3/projects/${project}/timeSeries?${qs}`), google(token, project, `https://firebaseappcheck.googleapis.com/v1/projects/${project}/services`)]);
      const by = {};
      for (const t of series.timeSeries || []) {
        const s = t.resource?.labels?.service_id || 'other', n = (t.points || []).reduce((a, p) => a + Number(p.value?.int64Value || 0), 0);
        by[s] = by[s] || { valid: 0, total: 0 }; by[s].total += n; if (t.metric?.labels?.security === 'VALID') by[s].valid += n;
      }
      const enforced = Object.fromEntries((services.services || []).map(s => [s.name.split('/').pop(), s.enforcementMode === 'ENFORCED']));
      return { by, enforced };
    }),
    // Budgets live on the billing account; Google keeps this API off until someone switches it on
    part(async () => {
      const info = await google(token, project, `https://cloudbilling.googleapis.com/v1/projects/${project}/billingInfo`);
      const acct = (info.billingAccountName || '').split('/').pop();
      if (!acct) return { rows: [] };
      const j = await google(token, project, `https://billingbudgets.googleapis.com/v1/billingAccounts/${acct}/budgets`);
      return { rows: (j.budgets || []).map(b => ({ name: b.displayName, amount: Number(b.amount?.specifiedAmount?.units || 0), currency: b.amount?.specifiedAmount?.currencyCode || '' })) };
    }),
    part(() => usageMonth(project, token, ctx)),
    // Confirmed orders: cash eligibility per customer, cash not paid, admin
    // referral commission and payouts, and refunds held for a decision.
    part(async () => {
      const [wallets, issues, stats, payouts, held, stock] = await Promise.all([
        query(project, token, { collectionId: 'wallets', where: cmp('confirmedSpendJmd', 'GREATER_THAN', num(0)), orderBy: 'confirmedSpendJmd',
          fields: ['confirmedSpendJmd', 'cashEligibleAt', 'cashRevokedAt', 'cashRevokeReason', 'cashRefusals'], limit: 300 }),
        query(project, token, { collectionId: 'cashIssues', orderBy: 'createdAt', fields: ['orderId', 'studentId', 'storeName', 'amountJmd', 'mode', 'reporterRole', 'note', 'createdAt'], limit: 100 }),
        query(project, token, { collectionId: 'adminReferralStats', fields: ['code', 'signups', 'orderingUsers', 'confirmedOrders', 'spendJmd', 'earnedJmd', 'paidJmd', 'clawbackJmd', 'reversedJmd', 'lastPaidAt'], limit: 50 }),
        query(project, token, { collectionId: 'adminPayouts', orderBy: 'createdAt', fields: ['adminUid', 'amountJmd', 'grossJmd', 'clawbackJmd', 'count', 'note', 'createdAt'], limit: 50 }),
        query(project, token, { collectionId: 'orders', where: cmp('refundHeld', 'EQUAL', { booleanValue: true }), fields: ['storeName', 'totalAmount', 'cancelReason', 'cancelledAt', 'receipt.code', 'paymentMethod'], limit: 50 }),
        // Admin runners' coin stock and the cash they owe for coins sold (Runner: functions/src/adminRunners.ts)
        query(project, token, { collectionId: 'coinStock', fields: ['name', 'balanceJmd', 'allocatedJmd', 'returnedJmd', 'soldJmd', 'cashInJmd', 'cashOwedJmd', 'lastSaleAt', 'lastCashInAt'], limit: 100 }).catch(() => ({ rows: [] })),
      ]);
      const uids = [...new Set([...wallets.rows.map(w => w.id), ...issues.rows.map(i => i.studentId), ...stats.rows.map(a => a.id)].filter(Boolean))].slice(0, 350);
      const names = await batchGet(project, token, uids.map(u => `users/${u}`), ['name', 'role']);
      const nameOf = uid => String(names[uid]?.name || '').slice(0, 60) || 'Unknown';
      return {
        customers: wallets.rows.map(({ movedAt, parent, ...w }) => ({ ...w, uid: w.id, name: nameOf(w.id) })),
        issues: issues.rows.map(({ movedAt, parent, ...i }) => ({ ...i, name: nameOf(i.studentId) })),
        // Admins and admin runners (who earn the same commission)
        admins: stats.rows.map(({ movedAt, parent, ...a }) => ({ ...a, uid: a.id, name: nameOf(a.id), runner: names[a.id]?.role === 'dasher' })),
        coinStock: stock.rows.map(({ movedAt, parent, ...x }) => ({ ...x, uid: x.id })),
        payouts: payouts.rows.map(({ movedAt, parent, ...x }) => x),
        held: held.rows.map(({ movedAt, parent, receipt, ...o }) => ({ ...o, code: receipt?.code || o.id.slice(-6).toUpperCase() })),
      };
    }),
  ]);
  return { ordersWeek, signups, appCheck, budgets, trust, usage, at: now };
}

async function menus(project, token, ctx) {
  // Every menu item, across stores, without descriptions. Read a few times a day.
  const items = await part(async () => {
    const r = await query(project, token, { collectionId: 'menuItems', allDescendants: true, fields: ['storeId', 'name', 'price', 'image', 'imageThumb', 'isAvailable', 'waitUntil', 'soldOutAt'], limit: 4000 });
    return { rows: r.rows.map(({ image, imageThumb, movedAt, ...m }) => ({ ...m, storeId: m.storeId || m.parent, hasPhoto: !!image, hasThumb: !!imageThumb })), hitLimit: r.hitLimit };
  });
  return { items, at: ctx.now };
}

// Speed reports: one per website visit, anonymous (Runner's functions/src/perf.ts).
const SPEED_FIELDS = ['at', 'release', 'page', 'role', 'firstVisit', 'installed', 'intro', 'os', 'browser', 'memoryGb', 'net', 'saveData', 'lowPower',
  'ttfb', 'fcp', 'lcp', 'inp', 'cls', 'ready', 'load'];
async function speed(project, token, ctx) {
  const reports = await part(async () => {
    const r = await query(project, token, { collectionId: 'perfReports', where: cmp('at', 'GREATER_THAN_OR_EQUAL', num(ctx.now - 7 * 86400000)), orderBy: 'at', fields: SPEED_FIELDS, limit: 3000 });
    return { rows: r.rows.map(({ movedAt, parent, ...x }) => x), hitLimit: r.hitLimit };
  });
  return { reports, at: ctx.now };
}

// ── Putting it together ───────────────────────────────────────────────────
const cache = {}; // per project: { fast, medium, slow, menus, ...when }
let inFlight = null;
const reads = p => (p && p.ok && Array.isArray(p.rows) ? Math.max(1, p.rows.length) : 0);

async function snapshot(project, dir, token) {
  const c = cache[project] = cache[project] || {};
  const macNow = Date.now();
  // Google's clock, not this Mac's: Runner stamps everything with the server's time
  const stats = await part(() => getDoc(project, token, 'publicStats/app'));
  const now = (stats.ok && stats.serverNow) || macNow;
  const today = dayStart(now);
  const ctx = { now, today, dir, siteUrl: c.medium?.url?.ok && c.medium.url.url ? `${c.medium.url.url}/` : `https://${project}.web.app/` };
  let read = stats.ok ? 1 : 0;
  const due = (key, ms) => !c[key] || macNow - c[`${key}At`] >= ms || c[`${key}Day`] !== today;
  if (due('medium', MEDIUM_MS)) { c.medium = await medium(project, token, ctx, dir); c.mediumAt = macNow; c.mediumDay = today;
    read += ['stores', 'storeFloats', 'dashers', 'runners', 'storeLogins', 'admins', 'launchCodes', 'problems', 'freeDeliveries'].reduce((t, k) => t + reads(c.medium[k]), 0);
    if (c.medium.url.ok && c.medium.url.url) ctx.siteUrl = `${c.medium.url.url}/`; }
  if (due('slow', SLOW_MS)) { c.slow = await slow(project, token, ctx); c.slowAt = macNow; c.slowDay = today; read += reads(c.slow.ordersWeek) + reads(c.slow.signups); }
  if (due('menus', MENU_MS)) { c.menus = await menus(project, token, ctx); c.menusAt = macNow; c.menusDay = today; read += reads(c.menus.items); }
  if (due('speed', SPEED_MS)) { c.speed = await speed(project, token, ctx); c.speedAt = macNow; c.speedDay = today; read += reads(c.speed.reports); }
  const f = await fast(project, token, ctx);
  read += ['ordersActive', 'ordersToday', 'paymentsOpen', 'paymentsToday', 'walletToday', 'floatToday', 'transfers'].reduce((t, k) => t + reads(f[k]), 0);
  return {
    ok: true, project, dir, fetchedAt: now, clockOffMs: macNow - now, today, adminUrl: ctx.siteUrl.replace(/\/$/, ''), reads: read,
    ages: { medium: Math.round((macNow - c.mediumAt) / 1000), slow: Math.round((macNow - c.slowAt) / 1000), menus: Math.round((macNow - c.menusAt) / 1000), speed: Math.round((macNow - c.speedAt) / 1000) },
    parts: (({ at, ...p }) => p)({ stats, ...f, ...c.medium, ...c.slow, menuItems: c.menus.items, speedReports: c.speed.reports }),
  };
}

async function ops(project, dir, cliToken) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, fix: 'folder', error: 'No Firebase project was found in this venture\'s folder.' };
  try { await fs.access(path.join(dir || '', 'functions', 'src', 'shared.ts')); }
  catch { return { ok: false, fix: 'folder', error: `Runner's folder was not found at ${dir || '(no folder set)'}.` }; }
  const c = cache[project];
  if (c?.last && Date.now() - c.lastAt < FAST_MS) return { ...c.last, cached: true };
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      let token = await cliToken(false);
      if (!token) return { ok: false, fix: 'login', error: 'This Mac\'s Firebase sign-in has run out and Google would not renew it.' };
      let data;
      try { data = await snapshot(project, dir, token); }
      catch (e) { if (e.code !== 401) throw e; token = await cliToken(true); data = await snapshot(project, dir, token); }
      cache[project].last = data; cache[project].lastAt = Date.now();
      return data;
    } catch (e) {
      return e.code === 401 ? { ok: false, fix: 'login', error: 'Google did not accept this Mac\'s Firebase sign-in.' } : { ok: false, error: e.message || 'Could not read the live data' };
    } finally { inFlight = null; }
  })();
  return inFlight;
}

// ── Find one order by its code ────────────────────────────────────────────
// Read when someone types a code. An order gets its receipt when it is
// confirmed, so the screen finds newer unconfirmed orders in what it has
// already read and passes their full id. No customer name, phone or address.
const FIND_FIELDS = [...ORDER_FIELDS, 'confirmedAt', 'refundHeld', 'problem', 'reversal.reason', 'cashCollectedAt', 'cashRefusedAt', 'items'];
async function findOrder(project, cliToken, { code, id } = {}) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const clean = String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!(id && /^[A-Za-z0-9_-]{1,128}$/.test(id)) && clean.length !== 6) return { ok: false, error: 'An order code has 6 letters and numbers.' };
  const run = async token => {
    let row = null;
    if (id) { const got = await batchGet(project, token, [`orders/${id}`], FIND_FIELDS); if (got[id]) row = { id, ...got[id] }; }
    else row = (await query(project, token, { collectionId: 'orders', where: cmp('receipt.code', 'EQUAL', str(clean)), fields: FIND_FIELDS, limit: 2 })).rows[0] || null;
    if (!row) return { ok: true, order: null };
    const { items, movedAt, parent, reversal, ...o } = tidyOrder(row);
    return { ok: true, order: { ...o, reversalReason: reversal?.reason || '', items: (Array.isArray(items) ? items : []).slice(0, 30).map(x => ({ name: String(x?.menuItem?.name || x?.name || 'Item').slice(0, 80), quantity: Number(x?.quantity) || 1 })) } };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// ── The order desk ────────────────────────────────────────────────────────
// Every open order at every store, read every few seconds while the desk is
// on screen, so the owner can facilitate them (answer for the store, give one
// to a runner or take it, move it on, record payment at the door). To do
// that it reads the customer's first name, where it goes, their note and the
// items: shown on this Mac only, never stored or logged.
// Since 26 Nov 2026 also what's open on an order in progress (Runner functions/src/orderHelp.ts):
// a change of items (what isn't there, the customer's new list), a cancel request, an order given back.
const DESK_FIELDS = [...ORDER_FIELDS, 'confirmedAt', 'studentName', 'dasherName', 'deliveryAddress.label', 'studentNote', 'items', 'paidBy', 'cashCollectedAt', 'launchOfferNo',
  'change', 'cancelRequest', 'releasedAt', 'walkIn', 'lineFeeJmd', 'paidAtStatus', 'transferReceipt'];
// One order line for the desk: name, quantity, choices and the price the server set.
const deskLine = x => {
  const unit = Number(x?.unitPrice ?? x?.menuItem?.price) || 0;
  const quantity = Number(x?.quantity) || 1;
  return { name: String(x?.menuItem?.name || x?.name || 'Item').slice(0, 80), quantity, unit, total: unit * quantity, options: String(x?.optionSummary || '').slice(0, 160) };
};
async function desk(project, cliToken) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const run = async token => {
    const [orders, stores, runners, dashers, offer, transfers, bank, logins, tasks] = await Promise.all([
      query(project, token, { collectionId: 'orders', where: cmp('status', 'IN', oneOf(['pending', 'accepted', 'picking_up', 'on_the_way'])), fields: DESK_FIELDS, limit: 200 }),
      query(project, token, { collectionId: 'stores', fields: ['name', 'isOpen', 'phone', 'walkIn', 'lineFeeJmd', 'image'], limit: 300 }),
      query(project, token, { collectionId: 'users', where: cmp('role', 'EQUAL', str('dasher')), fields: ['name', 'phone', 'isActive', 'dasherStatus', 'adminRunner'], limit: 400 }),
      query(project, token, { collectionId: 'dashers', fields: ['isOnline', 'activeOrderId', 'cashOwedJmd'], limit: 400 }),
      getDoc(project, token, 'publicStats/launchOffer'),
      query(project, token, { collectionId: 'deliveryTransfers', where: cmp('status', 'EQUAL', str('to_check')), fields: ['amountJmd', 'createdAt'], limit: 100 }),
      // Launch readiness: is the account for transfers entered (only yes or no leaves this file), and which stores have a tablet login with alerts on
      getDoc(project, token, 'botSettings/whatsapp').catch(e => { if (e.code === 401) throw e; return { doc: null }; }),
      query(project, token, { collectionId: 'users', where: cmp('role', 'EQUAL', str('store')), fields: ['storeId', 'isActive', 'pushToken'], limit: 300 }),
      // Runner Asks still going (Runner functions/src/tasks.ts): title, place, price, who, status. No details or names beyond first names.
      query(project, token, { collectionId: 'tasks', where: cmp('status', 'IN', oneOf(['open', 'taken', 'done', 'disputed'])), fields: ['title', 'placeLabel', 'priceJmd', 'runnerPayJmd', 'status', 'posterName', 'runnerName', 'createdAt', 'neededBy', 'doneAt', 'disputeReason'], limit: 100 })
        .catch(e => { if (e.code === 401) throw e; return { rows: [] }; }),
    ]);
    const tablet = {};
    logins.rows.filter(u => u.isActive !== false && u.storeId).forEach(u => { const t = tablet[u.storeId] || (tablet[u.storeId] = { login: true, alerts: false }); if (u.pushToken) t.alerts = true; });
    const busy = Object.fromEntries(dashers.rows.map(d => [d.id, d]));
    // The chat on orders the console's own runner took (Runner shared.ts CONSOLE_RUNNER_UID)
    const chats = Object.fromEntries(await Promise.all(orders.rows.filter(o => o.dasherId === 'console_runner').map(async o => {
      const m = await query(project, token, { parent: `orders/${o.id}`, collectionId: 'messages', fields: ['from', 'text', 'createdAt'], limit: 40 });
      return [o.id, m.rows.map(x => ({ mine: x.from === 'console_runner', text: String(x.text || ''), at: Number(x.createdAt) || x.movedAt || 0 })).sort((a, b) => a.at - b.at)];
    })));
    return {
      ok: true, at: Date.now(),
      orders: orders.rows.map(row => {
        const { items, movedAt, parent, deliveryAddress, studentName, ...o } = tidyOrder(row);
        const { change, ...rest } = o;
        return { ...rest, chat: chats[o.id] || null, place: deliveryAddress?.label || '', customer: String(studentName || 'Customer').split(' ')[0],
          items: (Array.isArray(items) ? items : []).slice(0, 30).map(deskLine),
          change: change && change.state ? { state: change.state, missing: Array.isArray(change.missingNames) ? change.missingNames.map(String) : [], note: String(change.note || ''),
            declinedNote: String(change.declinedNote || ''), proposal: change.proposal ? { totalAmount: Number(change.proposal.totalAmount) || 0, items: (change.proposal.items || []).slice(0, 30).map(deskLine) } : null } : null };
      }).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)),
      stores: stores.rows.map(x => ({ id: x.id, name: x.name || x.id, open: x.isOpen !== false, phone: x.phone || '', tablet: !!tablet[x.id], alerts: !!tablet[x.id]?.alerts, walkIn: x.walkIn === true, lineFeeJmd: Number(x.lineFeeJmd) || 0,
        // The store's picture (https only), shown beside its orders
        image: /^https:\/\//.test(String(x.image || '')) ? String(x.image) : '' })).sort((a, b) => a.name.localeCompare(b.name)),
      tasks: tasks.rows.map(t => ({ id: t.id, title: String(t.title || ''), place: String(t.placeLabel || ''), priceJmd: Number(t.priceJmd) || 0, runnerPayJmd: Number(t.runnerPayJmd) || 0, status: t.status, poster: String(t.posterName || ''), runner: String(t.runnerName || ''), createdAt: Number(t.createdAt) || 0, neededBy: Number(t.neededBy) || 0, doneAt: Number(t.doneAt) || 0, problem: String(t.disputeReason || '') }))
        .sort((a, b) => (a.status === 'disputed' ? -1 : 0) - (b.status === 'disputed' ? -1 : 0) || a.createdAt - b.createdAt),
      bankSet: !!String(bank.doc?.bankDetails || '').trim(),
      runners: runners.rows.filter(u => u.isActive !== false).map(u => ({ id: u.id, name: u.name || 'Runner', phone: u.phone || '', verified: (u.dasherStatus || 'verified') === 'verified', adminRunner: u.adminRunner === true,
        online: !!busy[u.id]?.isOnline, busy: !!busy[u.id]?.activeOrderId })).sort((a, b) => a.name.localeCompare(b.name)),
      offer: { on: offer.doc?.on === true, given: Number(offer.doc?.given) || 0, max: Number(offer.doc?.max) || 50, startedAt: Number(offer.doc?.startedAt) || 0,
        round: typeof offer.doc?.round === 'string' ? offer.doc.round : '', storeIds: Array.isArray(offer.doc?.storeIds) ? offer.doc.storeIds.map(String) : [],
        nightFrom: Number.isInteger(offer.doc?.nightFrom) ? offer.doc.nightFrom : null, nightTo: Number.isInteger(offer.doc?.nightTo) ? offer.doc.nightTo : null },
      transfersToCheck: transfers.rows.length,
      // Runner team (the console's runner) switched online from the Orders page (Runner owner.ts teamOnline)
      teamOnline: !!busy.console_runner?.isOnline,
    };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// ── Finished orders, for the Orders page's history ──────────────────────
// Delivered, cancelled and declined orders from the last `hours` hours (the
// open ones come from desk above). Read only while a history view is on
// screen, once a minute; same customer details as the desk, never stored.
async function recentOrders(project, cliToken, { hours = 24 } = {}) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const from = Date.now() - Math.min(24 * 14, Math.max(1, Number(hours) || 24)) * 3600000;
  const run = async token => {
    const r = await query(project, token, { collectionId: 'orders', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(Math.round(from))), orderBy: 'createdAt', fields: [...DESK_FIELDS, 'cancelNote'], limit: 500 });
    return {
      ok: true, at: Date.now(), from, hitLimit: r.hitLimit,
      orders: r.rows.filter(o => !['pending', 'accepted', 'picking_up', 'on_the_way'].includes(o.status)).map(row => {
        const { items, movedAt, parent, deliveryAddress, studentName, change, ...o } = tidyOrder(row);
        return { ...o, place: deliveryAddress?.label || '', customer: String(studentName || 'Customer').split(' ')[0], chat: null, change: null, cancelNote: String(o.cancelNote || ''),
          items: (Array.isArray(items) ? items : []).slice(0, 30).map(deskLine) };
      }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// ── A bank transfer receipt the customer sent (Runner orderHelp.ts sendReceipt) ──
// Read only: the picture at the order's transferReceipt.path (only under
// chatImages/<that order>/), as a data URL for the desk to show. Nothing is saved.
const RECEIPT_MAX_BYTES = 8 * 1024 * 1024;
async function receiptImage(project, cliToken, { orderId } = {}) {
  if (!/^[a-z0-9-]+$/.test(project || '') || !/^[A-Za-z0-9_-]{1,128}$/.test(orderId || '')) return { ok: false, error: 'Unknown order' };
  const run = async token => {
    const { doc } = await getDoc(project, token, `orders/${orderId}`);
    const path = String(doc?.transferReceipt?.path || '');
    if (!new RegExp(`^chatImages/${orderId}/[A-Za-z0-9_-]{1,64}$`).test(path)) return { ok: false, error: 'No receipt on this order' };
    const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${project}.firebasestorage.app/o/${encodeURIComponent(path)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 401) throw unauthorized();
    if (!r.ok) return { ok: false, error: r.status === 404 ? 'The picture is gone' : `Could not load the picture (HTTP ${r.status})` };
    const type = String(r.headers.get('content-type') || '');
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(type)) return { ok: false, error: 'Not a picture' };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > RECEIPT_MAX_BYTES) return { ok: false, error: 'The picture is too big to show here' };
    return { ok: true, src: `data:${type};base64,${buf.toString('base64')}`, sentAt: Number(doc.transferReceipt.sentAt) || 0 };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// ── Runner finances ───────────────────────────────────────────────────────
// Every order from the last `days` days with its money split (what the
// customer paid, the food, the delivery fee, the runner's share, Runner's
// share, the line fee and any free delivery) and its stage now; each runner's
// and admin runner's earnings (delivery shares, admin commissions, coins sold
// for cash); and cash runners still hold. Open orders come in the desk's
// shape so the console can step in on any of them. Read when the Finances
// tab is open (and every 30 seconds while it is), never stored here.
const FIN_FIELDS = [...DESK_FIELDS, 'dasherPayoutJmd', 'platformFeeJmd', 'deliveryDiscountJmd', 'lineFeeJmd', 'referredByAdmin', 'dasherCreditedAt', 'paidBy', 'cancelNote'];
async function runnerFinance(project, cliToken, { days = 30 } = {}) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const from = Date.now() - Math.min(365, Math.max(1, Number(days) || 30)) * 86400000;
  const run = async token => {
    const [orders, runners, admins, commissions, stockTx, dashers] = await Promise.all([
      query(project, token, { collectionId: 'orders', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(Math.round(from))), orderBy: 'createdAt', fields: FIN_FIELDS, limit: 3000 }),
      query(project, token, { collectionId: 'users', where: cmp('role', 'EQUAL', str('dasher')), fields: ['name', 'isActive', 'dasherStatus', 'adminRunner'], limit: 500 }),
      query(project, token, { collectionId: 'users', where: cmp('role', 'EQUAL', str('admin')), fields: ['name'], limit: 50 }),
      query(project, token, { collectionId: 'adminCommissions', fields: ['adminUid', 'amountJmd', 'status', 'kind', 'orderId', 'earnedAt'], limit: 3000 }).catch(e => { if (e.code === 401) throw e; return { rows: [] }; }),
      query(project, token, { collectionId: 'coinStockTx', where: cmp('createdAt', 'GREATER_THAN_OR_EQUAL', num(Math.round(from))), orderBy: 'createdAt', fields: ['runnerUid', 'type', 'amountJmd', 'createdAt'], limit: 3000 }).catch(e => { if (e.code === 401) throw e; return { rows: [] }; }),
      query(project, token, { collectionId: 'dashers', fields: ['cashOwedJmd', 'totalEarnings', 'totalDeliveries', 'isOnline', 'activeOrderId', 'cancelledRuns', 'releasedRuns'], limit: 500 }),
    ]);
    const first = n => String(n || '').split(' ')[0];
    return {
      ok: true, at: Date.now(), from, hitLimit: orders.hitLimit,
      orders: orders.rows.map(row => {
        const { items, movedAt, parent, deliveryAddress, studentName, change, ...o } = tidyOrder(row);
        return { ...o, place: deliveryAddress?.label || '', customer: first(studentName) || 'Customer', chat: null,
          items: (Array.isArray(items) ? items : []).slice(0, 30).map(deskLine),
          change: change && change.state ? { state: change.state, missing: Array.isArray(change.missingNames) ? change.missingNames.map(String) : [], note: String(change.note || ''),
            declinedNote: String(change.declinedNote || ''), proposal: change.proposal ? { totalAmount: Number(change.proposal.totalAmount) || 0, items: (change.proposal.items || []).slice(0, 30).map(deskLine) } : null } : null };
      }),
      runners: runners.rows.map(u => ({ id: u.id, name: u.name || 'Runner', adminRunner: u.adminRunner === true, active: u.isActive !== false, verified: (u.dasherStatus || 'verified') === 'verified' })),
      admins: admins.rows.map(u => ({ id: u.id, name: u.name || 'Admin' })),
      commissions: commissions.rows.map(c => ({ adminUid: c.adminUid, amountJmd: Number(c.amountJmd) || 0, status: c.status, kind: c.kind, orderId: c.orderId, at: Number(c.earnedAt) || 0 })),
      coinSales: stockTx.rows.filter(t => t.type === 'sell').map(t => ({ runnerUid: t.runnerUid, amountJmd: Math.abs(Number(t.amountJmd) || 0), at: Number(t.createdAt) || 0 })),
      dashers: Object.fromEntries(dashers.rows.map(d => [d.id, { cashOwedJmd: Number(d.cashOwedJmd) || 0, totalEarnings: Number(d.totalEarnings) || 0, totalDeliveries: Number(d.totalDeliveries) || 0, online: !!d.isOnline, busy: !!d.activeOrderId, cancelledRuns: Number(d.cancelledRuns) || 0, releasedRuns: Number(d.releasedRuns) || 0 }])),
    };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// Superadmin coins: find an account by email or phone (exact), to give coins to.
async function findUser(project, cliToken, text) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const q = String(text || '').trim();
  if (q.length < 4) return { ok: false, error: 'Type their email or phone number.' };
  const F = ['name', 'email', 'phone', 'role', 'adminRunner', 'isActive', 'dasherStatus', 'dasherRejectReason'];
  const run = async token => {
    const tries = q.includes('@') ? [cmp('email', 'EQUAL', str(q.toLowerCase())), cmp('email', 'EQUAL', str(q))]
      : [cmp('phone', 'EQUAL', str(q)), cmp('phone', 'EQUAL', str(q.replace(/\D/g, ''))), cmp('phone', 'EQUAL', str(`+${q.replace(/\D/g, '')}`))];
    const found = new Map();
    for (const where of tries) (await query(project, token, { collectionId: 'users', where, fields: F, limit: 5 })).rows.forEach(r => found.set(r.id, r));
    const ids = [...found.keys()];
    const wallets = ids.length ? await batchGet(project, token, ids.map(id => `wallets/${id}`), ['balanceJmd', 'reservedJmd']) : {};
    const stock = ids.length ? await batchGet(project, token, ids.map(id => `coinStock/${id}`), ['balanceJmd']) : {};
    return { ok: true, users: ids.map(id => { const u = found.get(id); return { id, name: u.name || '', email: u.email || '', phone: u.phone || '', role: u.role || '', adminRunner: u.adminRunner === true,
      isActive: u.isActive !== false, dasherStatus: u.role === 'dasher' ? (u.dasherStatus || 'verified') : '', rejectReason: u.dasherRejectReason || '',
      coins: Number(wallets[id]?.balanceJmd) || 0, stock: Number(stock[id]?.balanceJmd) || 0 }; }) };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// ── Owner actions: the only writes ────────────────────────────────────────
// Runner's ownerAction endpoint (functions/src/owner.ts) accepts this Mac's
// Firebase login only if it can already write Runner's database; it then
// makes the change in a transaction and logs it in ownerActions.
// Every action Runner's ownerAction accepts (functions/src/owner.ts); anything else is refused here first.
const OWNER_ACTIONS = ['revokeCash', 'restoreCash', 'payAdminCommissions', 'reverseOrder', 'runnerCashIn', 'whatsappNumber', 'whatsappBank', 'botLessons',
  // The order desk, stores and superadmin coins (launch, 10 Nov 2026)
  'answerOrder', 'assignOrder', 'advanceOrder', 'doorPaid', 'cancelOrder', 'orderMessage', 'teamOnline', 'storeOpen', 'onlyStoresOpen', 'launchOffer', 'giveCoins', 'allocateCoins',
  // Runners: admin-runner power and the Verify runners decision (26 Nov 2026)
  'setAdminRunner', 'reviewRunner',
  // Already on Runner's side but missing here, so these buttons failed: walk-in stores and Runner Asks
  'storeWalkIn', 'removeTask', 'resolveTask',
  // Orders from the console, and everything the customer or runner can do to one in progress (26 Nov 2026)
  'orderForm', 'placeOrder', 'orderHelp', 'reassignOrder'];
async function ownerAction(project, cliToken, body = {}) {
  if (!/^[a-z0-9-]+$/.test(project || '') || !OWNER_ACTIONS.includes(body.action)) return { ok: false, error: 'Unknown action' };
  const send = async token => {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(`https://${SCHEDULER_REGION}-${project}.cloudfunctions.net/ownerAction`, {
        method: 'POST', signal: ctl.signal, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, j };
    } finally { clearTimeout(timer); }
  };
  try {
    let token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    let { status, j } = await send(token);
    if (status === 401 || status === 403) ({ status, j } = await send(await cliToken(true)));
    if (status >= 200 && status < 300 && j.ok) {
      const c = cache[project]; if (c) { c.slowAt = 0; c.lastAt = 0; }   // read fresh next time
      return { ok: true, ...j };
    }
    return { ok: false, error: j.error || `Runner answered ${status}` };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Runner did not answer in 20 seconds. Check before trying again: it may have gone through.' : (e.message || 'Could not reach Runner') };
  }
}

// ── Sign-ups ──────────────────────────────────────────────────────────────
// New accounts and how each arrived (Runner: services/signupSource.ts and
// users.referredBy). Reads each one's name, role, campus, the tag of the link
// or app they came from, where the account was made and email or Google; who
// invited them (first name, from the inviter's own profile); and from their
// wallet whether they used a launch card and have a confirmed order. No email,
// phone or WhatsApp number. The console asks every minute for anything newer
// than the last one it saw (usually nothing: one read), and for the whole list
// when the Sign-ups tab is open.
const SIGNUP_FIELDS = ['name', 'role', 'createdAt', 'university', 'referredBy', 'signupSource', 'signupVia', 'signupMethod', 'dasherStatus', 'isActive'];
async function signups(project, cliToken, { since = 0, days = 30, limit = 300 } = {}) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const run = async token => {
    const from = since > 0 ? since : Date.now() - Math.min(90, Math.max(1, days)) * 86400000;
    const r = await query(project, token, { collectionId: 'users', where: cmp('createdAt', since > 0 ? 'GREATER_THAN' : 'GREATER_THAN_OR_EQUAL', num(Math.round(from))), orderBy: 'createdAt', fields: SIGNUP_FIELDS, limit: Math.min(500, limit) });
    const rows = r.rows.filter(u => u.role === 'student' || u.role === 'dasher');
    // Who invited them: an invite code belongs to a student's wallet or an admin's referral stats
    const codes = [...new Set(rows.map(u => u.referredBy).filter(c => typeof c === 'string' && /^[A-Z0-9]{6}$/.test(c)))];
    const owners = {};
    for (let i = 0; i < codes.length; i += 30) {
      const chunk = codes.slice(i, i + 30);
      const [w, a] = await Promise.all([
        query(project, token, { collectionId: 'wallets', where: cmp('referralCode', 'IN', oneOf(chunk)), fields: ['referralCode'], limit: 30 }).catch(e => { if (e.code === 401) throw e; return { rows: [] }; }),
        query(project, token, { collectionId: 'adminReferralStats', where: cmp('code', 'IN', oneOf(chunk)), fields: ['code'], limit: 30 }).catch(e => { if (e.code === 401) throw e; return { rows: [] }; }),
      ]);
      w.rows.forEach(x => { owners[x.referralCode] = { uid: x.id, admin: false }; });
      a.rows.forEach(x => { owners[x.code] = { uid: x.id, admin: true }; });
    }
    const ownerUids = [...new Set(Object.values(owners).map(o => o.uid))];
    const [names, wallets] = await Promise.all([
      batchGet(project, token, ownerUids.map(u => `users/${u}`), ['name', 'role']),
      batchGet(project, token, rows.slice(0, 300).map(u => `wallets/${u.id}`), ['launchCode', 'confirmedSpendJmd', 'referralsJoined']),
    ]);
    const first = n => String(n || '').trim().split(/\s+/)[0].slice(0, 40);
    return { ok: true, at: Date.now(), hitLimit: r.hitLimit, rows: rows.map(u => {
      const o = owners[u.referredBy], w = wallets[u.id] || {};
      return { id: u.id, name: String(u.name || '').slice(0, 80), role: u.role, createdAt: Number(u.createdAt) || 0, university: String(u.university || '').slice(0, 80),
        source: typeof u.signupSource === 'string' ? u.signupSource : '', via: u.signupVia || '', method: u.signupMethod || '', inviteCode: u.referredBy || '',
        invitedBy: o ? first(names[o.uid]?.name) || 'someone' : '', invitedByAdmin: !!o?.admin, invitedByRole: o ? names[o.uid]?.role || '' : '',
        launchCard: !!w.launchCode, ordered: Number(w.confirmedSpendJmd) > 0, invited: Number(w.referralsJoined) || 0,
        pending: u.role === 'dasher' && u.dasherStatus === 'pending', active: u.isActive !== false };
    }) };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

// ── Order watch ───────────────────────────────────────────────────────────
// The console's always-on alert (src/OrderWatch.js): only the open orders and
// what each is waiting for. No customer details. Read every 15 seconds while
// the console is open; costs one read per open order (one when there are none).
async function orderPing(project, cliToken) {
  if (!/^[a-z0-9-]+$/.test(project || '')) return { ok: false, error: 'Unknown project' };
  const F = ['status', 'storeName', 'totalAmount', 'createdAt', 'verifiedAt', 'storeAskedAt', 'storeAnswerBy', 'storeConfirmedAt', 'dasherId', 'fulfilment', 'paymentStatus', 'receipt.code'];
  const run = async token => {
    const r = await query(project, token, { collectionId: 'orders', where: cmp('status', 'IN', oneOf(['pending', 'accepted', 'picking_up', 'on_the_way'])), fields: F, limit: 200 });
    return { ok: true, at: Date.now(), orders: r.rows.map(({ movedAt, parent, ...o }) => tidyOrder(o)) };
  };
  try {
    const token = await cliToken(false);
    if (!token) return { ok: false, error: 'This Mac\'s Firebase sign-in has run out.' };
    try { return await run(token); }
    catch (e) { if (e.code !== 401) throw e; return await run(await cliToken(true)); }
  } catch (e) { return { ok: false, error: e.message || 'Could not read Runner' }; }
}

module.exports = { ops, ownerAction, findOrder, desk, recentOrders, receiptImage, runnerFinance, findUser, signups, orderPing, snapshot, dayStart, sharedLists, FAST_MS };
