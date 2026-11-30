// Skeleton loading: grey shapes in the layout's own places that shimmer while
// Runner is being read, so a screen fills in instead of jumping from a line of
// "Loading…" text to the full page. Styles: .sk in RunnerControl.css.
import React from 'react';

/** One bar. w: width (any CSS length), h: height in px. */
export const Bone = ({ w = '100%', h = 12, r, className = '', style }) => (
  <span className={`sk ${className}`} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true"/>
);

/** A few lines of text; the last is shorter, as real text is. */
export const Lines = ({ n = 3, h = 11, gap = 8 }) => (
  <span className="sk-lines" style={{ gap }} aria-hidden="true">
    {Array.from({ length: n }, (_, i) => <Bone key={i} h={h} w={i === n - 1 ? '58%' : `${92 - i * 6}%`}/>)}
  </span>
);

/** A section card: title, a line of help, then rows. */
export const SkSection = ({ rows = 3, tiles = 0 }) => (
  <section className="card rc-sec sk-sec" aria-hidden="true">
    <header><Bone w={11} h={11} r="50%"/><Bone w={150} h={18}/><Bone w={90} h={11} className="sk-push"/></header>
    {tiles > 0 && <div className="sk-tiles">{Array.from({ length: tiles }, (_, i) => <div key={i} className="sk-tile"><Bone w="45%" h={9}/><Bone w="70%" h={22}/><Bone w="85%" h={9}/></div>)}</div>}
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="sk-row"><Bone w={96} h={22}/><Lines n={2}/></div>
    ))}
  </section>
);

/** The control room while Runner is first read: verdict bar, tiles, sections. */
export const SkControlRoom = ({ title = 'Checking Runner…', sub = 'Reading orders, money, runners, stores and Google\'s status pages.' }) => (
  <div className="rc span-12 sk-room" role="status" aria-live="polite">
    <div className="rc-wait sk-verdict">
      <Bone w={54} h={54} r={4}/>
      <div className="sk-grow"><b>{title}</b><p>{sub}</p><div className="sk-bar"><i/></div></div>
    </div>
    <SkSection rows={0} tiles={4}/>
    <SkSection rows={3}/>
    <SkSection rows={2}/>
  </div>
);

/** An account card while a search runs. */
export const SkPerson = () => (
  <div className="acct sk-person" aria-hidden="true">
    <Bone w={46} h={46} r="50%"/>
    <div className="sk-grow"><Bone w="40%" h={15}/><Bone w="62%" h={10} style={{ marginTop: 8 }}/><span className="sk-chips"><Bone w={70} h={18} r={9}/><Bone w={90} h={18} r={9}/></span></div>
  </div>
);
