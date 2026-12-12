// src/Signups.js
// Runner sign-ups, like Runner admin's new-user alerts: a Mac notification for
// every new account (who, and how they arrived) while the console is open on
// any page, and the Sign-ups tab: every account from the last 30 days, where
// each came from, who invited them, and whether they have ordered.
// Data: electron/ops.js signups() (no email, phone or WhatsApp number).
import React, { useEffect, useState } from 'react';
import { plural, jmDate, jmTime } from './runnerOps';
import { SkSection } from './Skeleton';
import { REOPEN } from './platformText';

const MIN = 60 * 1000;
const SEEN_KEY = 'jc_signups_seen';           // createdAt of the newest sign-up already announced
// Runner started saving how people arrive on 24 Nov 2026 (services/signupSource.ts).
const TRACKED_FROM = Date.parse('2026-11-24T00:00:00-05:00');

const TAGS = {
  'whatsapp-bot': 'WhatsApp assistant', 'launch-card': 'Launch card (QR)', 'topup-card': 'Top-up card (QR)', 'invite-link': 'Invite link',
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', snapchat: 'Snapchat', x: 'X (Twitter)', linkedin: 'LinkedIn', google: 'Google search', whatsapp: 'WhatsApp',
};
const VIA = { web: 'website', pwa: 'home-screen app', android: 'Android app', ios: 'iPhone app' };
const ROLE = { student: 'Student', dasher: 'Runner' };

/** The one-line answer to "where did they come from?" */
export function sourceOf(u) {
  if (u.invitedBy) return u.invitedByAdmin ? `${u.invitedBy}'s code (admin)` : `Invited by ${u.invitedBy}`;
  if (u.inviteCode) return `Invite code ${u.inviteCode}`;
  if (u.source) return TAGS[u.source] || `Link tag "${u.source}"`;
  return u.createdAt < TRACKED_FROM ? 'Not recorded (before 24 Nov)' : 'Typed the address or no tag';
}
/** The grouping key for "where they came from" totals. */
const bucketOf = u => (u.invitedBy || u.inviteCode ? (u.invitedByAdmin ? `${u.invitedBy}'s code (admin)` : 'Friends\' invite links') : sourceOf(u));
const detail = u => [u.source && (u.invitedBy || u.inviteCode) && u.source !== 'invite-link' ? (TAGS[u.source] || u.source) : '', VIA[u.via] || '', u.method === 'google' ? 'Google' : u.method === 'email' ? 'email' : ''].filter(Boolean).join(' · ');

function target() { try { return JSON.parse(localStorage.getItem('jc_runner_target')) || null; } catch { return null; } }
function seen() { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } }
function markSeen(t) { try { localStorage.setItem(SEEN_KEY, String(t)); } catch {} }

/** Mounted once by the app: announces each new Runner sign-up, every minute, on any page. */
export function SignupWatch({ api, notify }) {
  useEffect(() => {
    if (!api?.signups) return undefined;
    let stop = false, timer = null;
    const tick = async () => {
      const t = target();
      if (t?.project) {
        let since = seen();
        if (!since) { since = Date.now() - 10 * MIN; markSeen(since); }   // first run: only the last 10 minutes
        const r = await api.signups(t.project, { since }).catch(() => null);
        if (!stop && r?.ok && r.rows.length) {
          const fresh = r.rows.filter(u => u.createdAt > since).sort((a, b) => a.createdAt - b.createdAt);
          if (fresh.length) {
            markSeen(fresh[fresh.length - 1].createdAt);
            if (fresh.length > 3) notify?.(`${fresh.length} new Runner sign-ups`, fresh.map(u => `${u.name.split(' ')[0]} (${sourceOf(u)})`).join(', ').slice(0, 280));
            else fresh.forEach(u => notify?.(`New ${u.role === 'dasher' ? 'runner' : 'sign-up'}: ${u.name || 'someone'}`,
              [sourceOf(u), detail(u), u.university, jmTime(u.createdAt)].filter(Boolean).join(' · ')));
            window.dispatchEvent(new CustomEvent('jc-signups', { detail: fresh }));
          }
        }
      }
      if (!stop) timer = setTimeout(tick, MIN);
    };
    timer = setTimeout(tick, 5000);
    return () => { stop = true; clearTimeout(timer); };
  }, [api, notify]);
  return null;
}

/** The Sign-ups tab in the Runner control room. */
export default function Signups({ api, project }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const [days, setDays] = useState(30);
  const [role, setRole] = useState('all');

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const r = await api.signups(project, { days }).catch(e => ({ ok: false, error: e.message }));
      if (stop) return;
      if (r?.ok) { setList(r.rows); setErr(''); } else setErr(r?.error || 'Could not read sign-ups.');
    };
    load();
    const every = setInterval(load, MIN);
    const onNew = () => load();
    window.addEventListener('jc-signups', onNew);
    return () => { stop = true; clearInterval(every); window.removeEventListener('jc-signups', onNew); };
  }, [api, project, days]);

  if (!api?.signups) return <div className="card rc-sec"><p>Sign-ups need the desktop app. {REOPEN}.</p></div>;
  if (!list) return err ? <div className="card rc-sec"><p>{err}</p></div> : <div role="status" aria-label="Reading sign-ups"><SkSection rows={4}/></div>;

  const now = Date.now(), today = jmDate(now);
  const rows = list.filter(u => role === 'all' || u.role === role).sort((a, b) => b.createdAt - a.createdAt);
  const n = f => rows.filter(f).length;
  const groups = {};
  rows.forEach(u => { const k = bucketOf(u); const g = groups[k] || (groups[k] = { k, n: 0, ordered: 0 }); g.n += 1; if (u.ordered) g.ordered += 1; });
  const sorted = Object.values(groups).sort((a, b) => b.n - a.n);

  return (
    <section className="card rc-sec good">
      <header><h3>Sign-ups</h3><span className="rc-quiet">Checked every minute. A Mac notification comes for each new one while the console is open.</span></header>
      {err && <p className="rc-small">Last check failed: {err}</p>}
      <div className="rc-big">
        {[['Today', n(u => jmDate(u.createdAt) === today)], ['Last 7 days', n(u => now - u.createdAt < 7 * 86400000)], [`Last ${days} days`, rows.length], ['Have ordered', n(u => u.ordered)], ['Runners to verify', n(u => u.pending)]].map(([l, v]) => (
          <div key={l}><b>{v}</b><span>{l}</span></div>))}
      </div>
      <p className="rc-small" style={{ marginTop: '0.8rem' }}>
        Show <select value={days} onChange={e => setDays(Number(e.target.value))}>{[7, 30, 90].map(d => <option key={d} value={d}>the last {d} days</option>)}</select>{' '}
        <select value={role} onChange={e => setRole(e.target.value)}><option value="all">students and runners</option><option value="student">students</option><option value="dasher">runners</option></select>
      </p>

      <h4>Where they came from</h4>
      <table className="rc-table"><thead><tr><th>Source</th><th>Sign-ups</th><th>Have ordered</th></tr></thead>
        <tbody>{sorted.map(g => <tr key={g.k}><td>{g.k}</td><td>{g.n}</td><td>{g.ordered} <em>{g.n ? `${Math.round(100 * g.ordered / g.n)}%` : ''}</em></td></tr>)}</tbody></table>
      <p className="rc-small">To see which post or ad works, give each one its own link: uwi-runner.online/?from=tiktok-xmas, ?from=taylor-flyer and so on (lowercase letters, numbers and dashes). It shows here as "Link tag". Links from Instagram, Facebook and TikTok without a tag are guessed from the app they were opened in. Runner started recording this on 24 Nov 2026; older accounts show "Not recorded".</p>

      <h4>Every sign-up</h4>
      <table className="rc-table"><thead><tr><th>When</th><th>Name</th><th>Role</th><th>Came from</th><th>How</th><th>Campus</th><th>Ordered</th></tr></thead>
        <tbody>{rows.map(u => (
          <tr key={u.id}>
            <td>{jmDate(u.createdAt) === today ? `Today ${jmTime(u.createdAt)}` : `${jmDate(u.createdAt)} ${jmTime(u.createdAt)}`}</td>
            <td>{u.name || 'Unknown'}{!u.active && <em> (deactivated)</em>}</td>
            <td>{ROLE[u.role] || u.role}{u.pending && <em> · to verify</em>}</td>
            <td>{sourceOf(u)}{u.launchCard && <em> · used a launch card</em>}</td>
            <td><em>{detail(u) || '–'}</em></td>
            <td>{u.university || '–'}</td>
            <td>{u.ordered ? 'Yes' : '–'}{u.invited > 0 && <em> · invited {plural(u.invited, 'friend')}</em>}</td>
          </tr>))}
        </tbody></table>
      {rows.length === 0 && <p className="rc-small">No sign-ups in this period.</p>}
    </section>
  );
}
