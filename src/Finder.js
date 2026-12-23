// ─── LEAD FINDER: businesses worth a call, found and checked ────────────────
// Where leads come from, all free unless noted:
//   1. OpenStreetMap (Overpass API): named businesses by town and kind, with the
//      phone, website and address people have mapped. No key, no cost.
//   2. Google Places (optional): better coverage and phone numbers. Needs your
//      own API key (Google bills past its free monthly allowance). The key stays
//      in this computer's storage.
//   3. Paste a list: lines copied from a directory, a spreadsheet or your notes.
//      Every line with a Jamaican number becomes a lead.
// Each find gets a fit score: no website, a Facebook-only page, no online
// ordering or a site that fails on phones all make a better call. "Check
// websites" (desktop app) reads each business's own homepage for those facts.
// Found businesses go to Sales → Calls as New leads, ready to dial.
import React, { useMemo, useState } from 'react';
import './Finder.css';

export const TOWNS = [
  ['All of Jamaica', 18.1096, -77.2975, 50000, 'island'],
  ['Kingston', 18.0179, -76.8099, 4000], ['Half Way Tree', 18.0123, -76.7975, 2000], ['New Kingston', 18.0085, -76.7837, 1600],
  ['Liguanea & Papine', 18.0190, -76.7600, 2200], ['Constant Spring', 18.0480, -76.7930, 2200], ['Downtown Kingston', 17.9690, -76.7920, 1800],
  ['Portmore', 17.9500, -76.8800, 5000], ['Spanish Town', 17.9911, -76.9574, 4000], ['Old Harbour', 17.9414, -77.1089, 3000],
  ['May Pen', 17.9645, -77.2434, 4000], ['Mandeville', 18.0417, -77.5071, 4000], ['Christiana', 18.1700, -77.4900, 2500],
  ['Junction', 17.9300, -77.6000, 2500], ['Santa Cruz', 18.0539, -77.7008, 3000], ['Black River', 18.0264, -77.8487, 2500],
  ['Savanna-la-Mar', 18.2190, -78.1330, 3000], ['Negril', 18.2683, -78.3473, 6000], ['Montego Bay', 18.4762, -77.8939, 6000],
  ['Falmouth', 18.4936, -77.6559, 3000], ['St. Ann\'s Bay', 18.4358, -77.2010, 2500], ['Ocho Rios', 18.4078, -77.1031, 4000],
  ['Linstead', 18.1368, -77.0317, 2500], ['Port Maria', 18.3700, -76.8900, 2500], ['Port Antonio', 18.1760, -76.4500, 3000],
  ['Morant Bay', 17.8815, -76.4093, 2500],
];

// Kinds of business, as OpenStreetMap tags them. ids match the outreach niches.
export const KINDS = [
  { id: 'restaurants', label: 'Restaurants', plural: 'restaurants', tags: [['amenity', 'restaurant|fast_food|bar|food_court|pub']], base: 20 },
  { id: 'cafes', label: 'Cafés & bakeries', plural: 'cafés and bakeries', tags: [['amenity', 'cafe|ice_cream'], ['shop', 'bakery|pastry|confectionery|deli']], base: 20 },
  { id: 'salons', label: 'Salons & barbers', plural: 'salons and barbers', tags: [['shop', 'hairdresser|beauty|cosmetics|massage|tattoo'], ['leisure', 'spa|fitness_centre']], base: 20 },
  { id: 'clinics', label: 'Clinics & dentists', plural: 'clinics', tags: [['amenity', 'clinic|dentist|doctors|veterinary'], ['healthcare', 'clinic|dentist|doctor|optometrist|physiotherapist']], base: 18 },
  { id: 'pharmacies', label: 'Pharmacies', plural: 'pharmacies', tags: [['amenity', 'pharmacy'], ['shop', 'chemist|medical_supply']], base: 18 },
  { id: 'hardware', label: 'Hardware stores', plural: 'hardware stores', tags: [['shop', 'hardware|doityourself|trade|paint|building_materials|electrical']], base: 22 },
  { id: 'supermarkets', label: 'Supermarkets & shops', plural: 'supermarkets', tags: [['shop', 'supermarket|convenience|greengrocer|butcher|wholesale|variety_store']], base: 18 },
  { id: 'retail', label: 'Clothing & retail', plural: 'stores', tags: [['shop', 'clothes|shoes|boutique|fashion|jewelry|gift|electronics|mobile_phone|furniture|houseware|books|toys|sports']], base: 15 },
  { id: 'auto', label: 'Auto & car care', plural: 'auto shops', tags: [['shop', 'car|car_repair|car_parts|tyres'], ['amenity', 'car_wash|car_rental']], base: 18 },
  { id: 'hotels', label: 'Hotels & guesthouses', plural: 'guesthouses and hotels', tags: [['tourism', 'hotel|guest_house|motel|apartment|hostel']], base: 18 },
  { id: 'schools', label: 'Private schools', plural: 'private schools', tags: [['amenity', 'school|kindergarten|college|driving_school|language_school']], base: 12 },
  { id: 'services', label: 'Offices & services', plural: 'businesses', tags: [['office', 'company|estate_agent|insurance|lawyer|accountant|travel_agent|employment_agency'], ['shop', 'laundry|dry_cleaning|travel_agency|copyshop|florist|pet']], base: 12 },
];
const kindOf = id => KINDS.find(k => k.id === id) || { id: 'other', label: 'Other', plural: 'businesses', base: 10 };

export const jmPhone = s => {
  const d = String(s || '').replace(/\D/g, '');
  if (d.length === 7) return `1876${d}`;
  if (d.length === 10 && d.startsWith('876')) return `1${d}`;
  if (d.length === 11 && d.startsWith('1876')) return d;
  if (d.length === 11 && d.startsWith('1658')) return d; // the newer 658 area code
  if (d.length === 10 && d.startsWith('658')) return `1${d}`;
  return '';
};
export const showPhone = p => { const d = jmPhone(p); return d ? `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}` : String(p || ''); };
const nameKey = s => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '').replace(/(limited|ltd|company|co|inc)$/, '');
const SOCIAL = /facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|linktr\.ee/i;

// Fit score, 0-100: how much a J-Commerce system would change things for them,
// and whether we can reach them by phone
export function fitScore(f) {
  let s = kindOf(f.niche).base;
  const site = String(f.websiteUrl || '');
  if (f.phone) s += 20;
  if (!site) s += 30; else if (SOCIAL.test(site)) s += 24;
  const r = f.research;
  if (r?.ok && !r.only) {
    if (!r.ordering && !r.booking) s += 14;
    if (!r.viewport) s += 8;
    if (!r.https) s += 4;
    if (r.year && r.year < new Date().getFullYear() - 2) s += 4;
  } else if (r && !r.ok && site) s += 18; // a site that's down
  if (Number(f.googleRating) >= 4.2 && Number(f.reviews) >= 20) s += 6; // busy, worth the call
  return Math.min(100, s);
}
export const flagsOf = f => {
  const site = String(f.websiteUrl || '');
  const out = [];
  if (!site) out.push('No website');
  else if (SOCIAL.test(site)) out.push(`Only ${(site.match(SOCIAL) || [''])[0].split('.')[0]}`);
  (f.research?.flags || []).forEach(x => { if (!out.some(o => x.toLowerCase().startsWith(o.toLowerCase().slice(0, 8)))) out.push(x); });
  if (f.googleRating) out.push(`${f.googleRating}★${f.reviews ? ` · ${f.reviews} reviews` : ''}`);
  return out;
};

// The town a business is nearest to, for finds that have no address on the map
const nearestTown = (lat, lon) => {
  if (lat == null || lon == null) return '';
  let best = '', d = Infinity;
  TOWNS.forEach(t => { if (t[4] === 'island') return; const x = (t[1] - lat) ** 2 + ((t[2] - lon) * Math.cos(lat * Math.PI / 180)) ** 2; if (x < d) { d = x; best = t[0]; } });
  return Math.sqrt(d) * 111 < 25 ? best : '';
};

// ─── Sources ─────────────────────────────────────────────────────────────────
async function searchOSM(town, kinds) {
  const [, lat, lon, r, scope] = town;
  const where = scope === 'island' ? '(area.jm)' : `(around:${r},${lat},${lon})`;
  const parts = kinds.flatMap(k => k.tags.map(([key, v]) => `nwr["name"]["${key}"~"^(${v})$"]${where};`));
  const q = `[out:json][timeout:90];${scope === 'island' ? 'area["ISO3166-1"="JM"]->.jm;' : ''}(${parts.join('')});out tags center ${scope === 'island' ? 3000 : 600};`;
  const hosts = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  let lastErr;
  for (const h of hosts) {
    try {
      const res = await fetch(h, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!res.ok) throw new Error(`OpenStreetMap answered ${res.status}`);
      const j = await res.json();
      return (j.elements || []).map(e => {
        const t = e.tags || {};
        const kind = kinds.find(k => k.tags.some(([key, v]) => t[key] && new RegExp(`^(${v})$`).test(t[key]))) || kinds[0];
        const typeTag = kind.tags.map(([key]) => t[key]).find(Boolean) || '';
        return {
          key: `osm:${e.type}/${e.id}`, osmId: `${e.type}/${e.id}`, source: 'OpenStreetMap',
          businessName: t.name, niche: kind.id, businessType: typeTag.replace(/_/g, ' '),
          phone: jmPhone(t.phone || t['contact:phone'] || t['contact:mobile'] || t.mobile || ''),
          websiteUrl: t.website || t['contact:website'] || t['contact:facebook'] || t['contact:instagram'] || '',
          email: t.email || t['contact:email'] || '',
          address: [t['addr:housenumber'], t['addr:street'], t['addr:city']].filter(Boolean).join(' '),
          location: t['addr:city'] || (scope === 'island' ? nearestTown(e.lat ?? e.center?.lat, e.lon ?? e.center?.lon) : town[0]), hours: t.opening_hours || '',
          lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon,
        };
      });
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('OpenStreetMap is not answering');
}

async function searchPlaces(key, town, kind, text) {
  const body = { textQuery: text || `${kind.plural} in ${town[4] === 'island' ? 'Jamaica' : town[0] + ', Jamaica'}`, regionCode: 'JM', pageSize: 20, locationBias: { circle: { center: { latitude: town[1], longitude: town[2] }, radius: Math.max(2000, town[3]) } } };
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.formattedAddress,places.rating,places.userRatingCount,places.primaryTypeDisplayName,places.businessStatus' },
  });
  const j = await res.json();
  if (j.error) throw new Error(`Google Places: ${j.error.message}`);
  return (j.places || []).filter(p => p.businessStatus !== 'CLOSED_PERMANENTLY').map(p => ({
    key: `gp:${p.id}`, placeId: p.id, source: 'Google Places', businessName: p.displayName?.text || '', niche: kind.id,
    businessType: p.primaryTypeDisplayName?.text || kind.label, phone: jmPhone(p.internationalPhoneNumber || p.nationalPhoneNumber),
    websiteUrl: p.websiteUri || '', address: p.formattedAddress || '', location: town[4] === 'island' ? (p.formattedAddress || '').split(',').slice(-2, -1)[0]?.trim() || '' : town[0], googleRating: p.rating || '', reviews: p.userRatingCount || 0,
  }));
}

// "Juici Patties Mandeville 876-962-1234" or CSV lines: name, phone, …
export function parseList(text, town, niche) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    const m = line.match(/(?:\+?1[\s.-]?)?\(?(?:876|658)\)?[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{3}[\s.-]\d{4}\b/);
    if (!m) continue;
    const phone = jmPhone(m[0]);
    if (!phone) continue;
    const cells = line.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.replace(/^"|"$/g, '').trim());
    const site = (line.match(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+\.(?:com|online|net|org|jm|com\.jm|biz|store|shop)(?:\/\S*)?/i) || [''])[0];
    const name = (cells.length > 1 ? cells[0] : line.replace(m[0], '').replace(site, '')).replace(/[-–|:·•,]+\s*$/, '').replace(/^\s*[-–|:·•,]+/, '').trim();
    if (!name) continue;
    out.push({ key: `paste:${phone}`, source: 'Imported list', businessName: name, niche, businessType: kindOf(niche).label, phone, websiteUrl: site, location: town[4] === 'island' ? '' : town[0], address: '' });
  }
  return out;
}

const PLACES_KEY = 'jc_places_key';

export default function Finder({ leads = [], todayStr, onAddLeads, onLogSearch, inspect }) {
  const [town, setTown] = useState('Mandeville');
  const [picked, setPicked] = useState(['restaurants', 'salons', 'hardware']);
  const [source, setSource] = useState('osm');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [found, setFound] = useState([]);
  const [sel, setSel] = useState(new Set());
  const [onlyPhone, setOnlyPhone] = useState(true);
  const [hideKnown, setHideKnown] = useState(true);
  const [sort, setSort] = useState('score');
  const [paste, setPaste] = useState('');
  const [pasteKind, setPasteKind] = useState('restaurants');
  const [placesKey, setPlacesKey] = useState(() => { try { return localStorage.getItem(PLACES_KEY) || ''; } catch { return ''; } });
  const [keyDraft, setKeyDraft] = useState('');
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState(null);

  const known = useMemo(() => {
    const phones = new Set(), names = new Set();
    leads.forEach(l => { const p = jmPhone(l.phone); if (p) phones.add(p); names.add(nameKey(l.businessName) + '|' + String(l.location || '').toLowerCase()); names.add(nameKey(l.businessName)); });
    return { phones, names };
  }, [leads]);
  const isKnown = f => (f.phone && known.phones.has(f.phone)) || known.names.has(nameKey(f.businessName) + '|' + String(f.location || '').toLowerCase());

  const townRow = TOWNS.find(t => t[0] === town) || TOWNS[0];
  const kinds = KINDS.filter(k => picked.includes(k.id));
  const merge = list => setFound(cur => {
    const by = new Map(cur.map(f => [f.key, f]));
    const names = new Map(cur.map(f => [nameKey(f.businessName), f.key]));
    list.forEach(f => {
      if (!f.businessName) return;
      const same = names.get(nameKey(f.businessName));
      if (same && by.get(same)) { const o = by.get(same); by.set(same, { ...o, phone: o.phone || f.phone, websiteUrl: o.websiteUrl || f.websiteUrl, googleRating: o.googleRating || f.googleRating, reviews: o.reviews || f.reviews }); return; }
      by.set(f.key, f); names.set(nameKey(f.businessName), f.key);
    });
    return [...by.values()];
  });

  const run = async () => {
    setError(''); setAdded(null);
    if (source !== 'paste' && !kinds.length) return setError('Pick at least one kind of business.');
    try {
      let list = [];
      if (source === 'osm') { setBusy('Searching OpenStreetMap…'); list = await searchOSM(townRow, kinds); }
      if (source === 'places') {
        if (!placesKey) return setError('Add your Google Places API key first (below).');
        for (const k of (query ? [kinds[0] || KINDS[0]] : kinds)) { setBusy(`Searching Google for ${k.plural} in ${town}…`); list = list.concat(await searchPlaces(placesKey, townRow, k, query ? `${query} in ${town === 'All of Jamaica' ? 'Jamaica' : town + ', Jamaica'}` : '')); }
      }
      if (source === 'paste') { list = parseList(paste, townRow, pasteKind); if (!list.length) return setError('No lines with a Jamaican phone number were found.'); }
      merge(list);
      onLogSearch?.({ date: todayStr, source, town, kinds: source === 'paste' ? [pasteKind] : picked, found: list.length, withPhone: list.filter(f => f.phone).length });
    } catch (e) { setError(e.message || 'Search failed'); } finally { setBusy(''); }
  };

  const shown = useMemo(() => {
    const rows = found.map(f => ({ ...f, score: fitScore(f), known: isKnown(f) }))
      .filter(f => (!onlyPhone || f.phone) && (!hideKnown || !f.known));
    return rows.sort((a, b) => sort === 'name' ? a.businessName.localeCompare(b.businessName) : b.score - a.score);
  }, [found, onlyPhone, hideKnown, sort, known]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = k => setSel(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const allOn = shown.length > 0 && shown.every(f => sel.has(f.key));
  const selectAll = () => setSel(allOn ? new Set() : new Set(shown.map(f => f.key)));

  const check = async (only) => {
    if (!inspect) return setError('Checking websites needs the desktop app.');
    const targets = shown.filter(f => f.websiteUrl && !f.research && (!only || sel.has(f.key))).slice(0, 40);
    for (let i = 0; i < targets.length; i++) {
      setBusy(`Checking websites… ${i + 1} of ${targets.length}`);
      const r = await inspect(targets[i].websiteUrl).catch(() => ({ ok: false, error: 'Check failed' }));
      setFound(cur => cur.map(f => f.key === targets[i].key ? { ...f, research: r, phone: f.phone || r.phones?.[0] || '', email: f.email || r.emails?.[0] || '' } : f));
    }
    setBusy('');
  };

  const addSelected = async () => {
    const pick = shown.filter(f => sel.has(f.key) && !f.known);
    if (!pick.length) return;
    await onAddLeads(pick.map(f => {
      const score = fitScore(f);
      return {
        businessName: f.businessName, businessType: f.businessType || kindOf(f.niche).label, niche: f.niche, location: f.location || town, address: f.address || '',
        phone: f.phone || '', websiteUrl: f.websiteUrl || '', email: f.email || '', source: f.source, osmId: f.osmId || '', placeId: f.placeId || '',
        googleRating: f.googleRating || '', reviews: f.reviews || 0, hours: f.hours || '',
        status: 'New', priority: score >= 70 ? 'high' : score >= 45 ? 'medium' : 'low', weaknessScore: score, value: '', contactName: '',
        research: f.research ? { ...f.research, checkedOn: todayStr } : null, flags: flagsOf(f),
        callStatus: f.phone ? 'To call' : 'Find number', calls: [], callCount: 0, nextCallDate: todayStr,
        activity: [{ date: todayStr, text: `Found with the Lead Finder (${f.source})` }],
      };
    }));
    setAdded(pick.length); setSel(new Set());
  };

  const saveKey = () => { try { localStorage.setItem(PLACES_KEY, keyDraft.trim()); } catch {} setPlacesKey(keyDraft.trim()); setKeyDraft(''); };
  const forgetKey = () => { try { localStorage.removeItem(PLACES_KEY); } catch {} setPlacesKey(''); };
  const selCount = shown.filter(f => sel.has(f.key)).length;

  return (
    <div className="section finder">
      <div className="card fd-search">
        <div className="fd-head">
          <div>
            <h2 className="fd-title">Find businesses to call</h2>
            <p className="fd-sub">Pick a town and the kinds of business. Found businesses go to Calls, best fit first.</p>
          </div>
          <div className="seg fd-src" role="tablist">
            {[['osm', 'OpenStreetMap', 'free'], ['places', 'Google Places', placesKey ? 'key set' : 'needs key'], ['paste', 'Paste a list', 'any source']].map(([id, l, n]) => (
              <button key={id} role="tab" aria-selected={source === id} className={source === id ? 'on' : ''} onClick={() => setSource(id)}>{l}<small>{n}</small></button>
            ))}
          </div>
        </div>

        <div className="fd-row">
          <label className="fd-field"><span>Town</span>
            <select className="input" value={town} onChange={e => setTown(e.target.value)}>{TOWNS.map(t => <option key={t[0]}>{t[0]}</option>)}</select>
          </label>
          {source === 'places' && <label className="fd-field fd-grow"><span>Or search for anything (optional)</span>
            <input className="input" value={query} onChange={e => setQuery(e.target.value)} placeholder="e.g. jerk centre, wholesale, tyre shop"/></label>}
          {source === 'paste' && <label className="fd-field"><span>These are</span>
            <select className="input" value={pasteKind} onChange={e => setPasteKind(e.target.value)}>{KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>}
        </div>

        {source !== 'paste' && <div className="fd-kinds">
          {KINDS.map(k => <button key={k.id} className={`chip ${picked.includes(k.id) ? 'on' : ''}`} aria-pressed={picked.includes(k.id)}
            onClick={() => setPicked(p => p.includes(k.id) ? p.filter(x => x !== k.id) : [...p, k.id])}>{k.label}</button>)}
        </div>}

        {source === 'paste' && <textarea className="input fd-paste" rows={6} value={paste} onChange={e => setPaste(e.target.value)}
          placeholder={'One business a line, with its number. For example:\nSweet Spice Restaurant  876-962-1234\nIsland Cuts Barbershop, (876) 555-0182, Main Street'}/>}

        {source === 'places' && <div className="fd-key">
          {placesKey ? <p>Google Places key saved on this computer. <button className="link-btn" onClick={forgetKey}>Remove it</button></p> : <>
            <p>Google gives a free monthly allowance, then bills the card on your Google Cloud account. Create a key for the <b>Places API (New)</b> in Google Cloud, restrict it to that API, and paste it here. It is kept only on this computer.</p>
            <div className="fd-row"><input className="input fd-grow" value={keyDraft} onChange={e => setKeyDraft(e.target.value)} placeholder="AIza…"/><button className="btn" disabled={!keyDraft.trim()} onClick={saveKey}>Save key</button></div>
          </>}
        </div>}

        <div className="fd-go">
          <button className="btn btn-primary" disabled={!!busy} onClick={run}>{busy || (source === 'paste' ? 'Read the list' : town === 'All of Jamaica' ? 'Search all of Jamaica' : `Search ${town}`)}</button>
          {found.length > 0 && !busy && <button className="link-btn" onClick={() => { setFound([]); setSel(new Set()); }}>Clear results</button>}
          {error && <span className="fd-err" role="alert">{error}</span>}
        </div>
      </div>

      {(found.length > 0 || added) && <div className="card fd-results">
        <div className="fd-bar">
          <label className="fd-check"><input type="checkbox" checked={allOn} onChange={selectAll}/> <span>{shown.length} shown</span></label>
          <label className="fd-check"><input type="checkbox" checked={onlyPhone} onChange={e => setOnlyPhone(e.target.checked)}/> <span>Only with a phone number</span></label>
          <label className="fd-check"><input type="checkbox" checked={hideKnown} onChange={e => setHideKnown(e.target.checked)}/> <span>Hide ones already in Sales</span></label>
          <select className="input fd-sort" value={sort} onChange={e => setSort(e.target.value)}><option value="score">Best fit first</option><option value="name">A to Z</option></select>
          <span className="fd-spacer"/>
          <button className="btn" disabled={!!busy || !inspect} title={inspect ? '' : 'Needs the desktop app'} onClick={() => check(selCount > 0)}>{selCount ? 'Check selected websites' : 'Check websites'}</button>
          <button className="btn btn-primary" disabled={!selCount} onClick={addSelected}>Add {selCount || ''} to Calls</button>
        </div>
        {added ? <p className="fd-added">{added} {added === 1 ? 'business is' : 'businesses are'} in Sales → Calls now.</p> : null}
        {!found.length ? null : !shown.length ? <p className="fd-empty">Nothing matches. Untick "Only with a phone number" to see businesses whose number still needs finding.</p> :
          <div className="fd-table" role="table">
            {shown.map(f => (
              <div key={f.key} role="row" className={`fd-item ${sel.has(f.key) ? 'sel' : ''} ${f.known ? 'known' : ''}`}>
                <input type="checkbox" aria-label={`Select ${f.businessName}`} checked={sel.has(f.key)} disabled={f.known} onChange={() => toggle(f.key)}/>
                <div className={`fd-score s${f.score >= 70 ? 'hi' : f.score >= 45 ? 'mid' : 'lo'}`} title="Fit score: higher means a better call">{f.score}</div>
                <div className="fd-main">
                  <b>{f.businessName}</b>
                  <span>{f.businessType || kindOf(f.niche).label} · {f.address || f.location}{f.known ? ' · already in Sales' : ''}</span>
                  <div className="fd-flags">{flagsOf(f).map(x => <i key={x}>{x}</i>)}</div>
                </div>
                <div className="fd-contact">
                  {f.phone ? <b className="mono">{showPhone(f.phone)}</b> : <a href={`https://www.google.com/search?q=${encodeURIComponent(`${f.businessName} ${f.location} Jamaica phone`)}`} target="_blank" rel="noreferrer">Find the number</a>}
                  {f.websiteUrl && <a href={/^https?:/.test(f.websiteUrl) ? f.websiteUrl : `https://${f.websiteUrl}`} target="_blank" rel="noreferrer">{String(f.websiteUrl).replace(/^https?:\/\/(www\.)?/, '').slice(0, 34)}</a>}
                </div>
              </div>
            ))}
          </div>}
        <p className="fd-note">Business details © OpenStreetMap contributors (ODbL) or Google, as marked. Check a number before you rely on it.</p>
      </div>}
    </div>
  );
}
