// electron/finder.js
// Lead Finder, desktop side. The window can't read other sites (the browser
// blocks it), so the app's main process does: it opens a business's own
// website and reports what a sales call needs to know. Is it there at all?
// Can customers order or book online? Does it work on a phone? Which number,
// email and social pages does it list?
//
// Only the business's own public homepage is read, once, with a short
// timeout. Nothing is logged in to, and nothing is sent anywhere.
const { ipcMain } = require('electron');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 JCommerceConsole/1.0';
const SOCIAL = [['facebook', /facebook\.com|fb\.com|fb\.me/i], ['instagram', /instagram\.com/i], ['tiktok', /tiktok\.com/i], ['linktree', /linktr\.ee/i]];
const BUILDERS = [['Wix', /wix\.com|wixstatic|_wixCssImports/i], ['Squarespace', /squarespace/i], ['Shopify', /cdn\.shopify|myshopify/i], ['WordPress', /wp-content|wp-includes/i],
  ['GoDaddy', /godaddy|secureserver\.net|img1\.wsimg/i], ['Weebly', /weebly/i], ['Ecwid', /ecwid/i], ['Webflow', /webflow/i]];
const ORDERING = /add to cart|add-to-cart|checkout|order online|order now|place (an |your )?order|shopping cart|woocommerce|ecwid|shopify|square(up)?\.com\/store|ubereats|doordash/i;
const BOOKING = /book now|book online|book an appointment|make an appointment|reserve (a )?table|reservation|booking|calendly|fresha|booksy|setmore|square appointments|acuityscheduling/i;

const norm = u => { const s = String(u || '').trim(); if (!s) return ''; return /^https?:\/\//i.test(s) ? s : `https://${s}`; };
const uniq = a => [...new Set(a)];
const jmPhone = s => { const d = String(s).replace(/\D/g, ''); return d.length === 10 && d.startsWith('876') ? `1${d}` : d.length === 11 && d.startsWith('1876') ? d : d.length === 7 ? `1876${d}` : ''; };

async function inspect(url) {
  const start = norm(url);
  if (!start) return { ok: false, error: 'No website' };
  const social = SOCIAL.find(([, re]) => re.test(start));
  if (social) return { ok: true, social: social[0], only: 'social', url: start, flags: [`Only a ${social[0]} page, no website`] };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(start, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: ctrl.signal });
    const type = r.headers.get('content-type') || '';
    if (!/html/i.test(type)) return { ok: false, status: r.status, error: 'Not a web page' };
    // Read at most 1.5 MB of the page
    const reader = r.body.getReader(); const chunks = []; let size = 0;
    while (size < 1.5e6) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); size += value.length; }
    try { reader.cancel(); } catch {}
    const html = Buffer.concat(chunks.map(c => Buffer.from(c))).toString('utf8');
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const finalUrl = r.url || start;
    const title = (html.match(/<title[^>]*>([^<]{0,160})/i) || [])[1]?.trim() || '';
    const viewport = /<meta[^>]+name=["']viewport/i.test(html);
    const https = finalUrl.startsWith('https://');
    const ordering = ORDERING.test(html);
    const booking = BOOKING.test(html);
    const whatsapp = /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\//i.test(html);
    const builder = (BUILDERS.find(([, re]) => re.test(html)) || [])[0] || '';
    const socials = {};
    for (const [k, re] of SOCIAL) { const m = html.match(new RegExp(`https?://[^"'\\s>]*${re.source.split('|')[0]}[^"'\\s<>]*`, 'i')); if (m) socials[k] = m[0]; }
    const phones = uniq((text.match(/(?:\+?1[\s.-]?)?\(?876\)?[\s.-]?\d{3}[\s.-]?\d{4}/g) || []).map(jmPhone).filter(Boolean)).slice(0, 4);
    const emails = uniq((html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).filter(e => !/\.(png|jpe?g|gif|webp|svg)$/i.test(e) && !/sentry|wixpress|example\.com|domain\.com/i.test(e))).slice(0, 3);
    const years = (text.match(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d\d)/gi) || []).map(s => Number(s.match(/20\d\d/)[0]));
    const year = years.length ? Math.max(...years) : null;
    const flags = [];
    if (!https) flags.push('Not secure (no https)');
    if (!viewport) flags.push('Not built for phones');
    if (!ordering && !booking) flags.push('No online ordering or booking');
    if (year && year < new Date().getFullYear() - 2) flags.push(`Last updated around ${year}`);
    if (!whatsapp) flags.push('No WhatsApp button');
    return { ok: true, status: r.status, url: finalUrl, title, https, viewport, ordering, booking, whatsapp, builder, socials, phones, emails, year, flags };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'Website did not answer (9 s)' : 'Website is down or unreachable', flags: ['Website is down or unreachable'] };
  } finally { clearTimeout(t); }
}

function register() {
  ipcMain.handle('finder:inspect', (_e, url) => inspect(url));
}

module.exports = { register, inspect };
