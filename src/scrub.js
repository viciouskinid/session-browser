'use strict';
// v78: takes the website's own address out of an export. api.example.co.uk and www.example.co.uk become api.site.example and www.site.example,
// and the bare name (4 letters or more) becomes "site" where it stands on its own or starts a camelCase word.
const STAND_IN = 'site.example';
const SHARED = new Set(['github.io', 'gitlab.io', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'onrender.com', 'cloudfront.net', 'azurewebsites.net', 'appspot.com', 'amazonaws.com']);
const isIp = h => /^\d+(\.\d+){3}$/.test(h) || h.includes(':');
function baseDomain(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, ''), p = h.split('.');
  if (isIp(h) || p.length < 3) return h;
  const two = p.slice(-2).join('.'), country = p[p.length - 1].length === 2 && /^(com|co|net|org|gov|edu|ac|id|asn|or|ne)$/.test(p[p.length - 2]);
  return p.slice(country || SHARED.has(two) ? -3 : -2).join('.');
}
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function scrub(text, pageUrl) {
  let host = ''; try { host = new URL(pageUrl).hostname.replace(/^\[|\]$/g, ''); } catch {}
  if (!host) return String(text);
  const base = baseDomain(host);
  let out = String(text).replace(new RegExp(escape(base), 'gi'), STAND_IN);
  const name = base.split('.')[0];
  if (!isIp(base) && name.length >= 4 && name !== 'site') {
    const cap = name[0].toUpperCase() + name.slice(1);
    out = out.replace(new RegExp(`(?<![a-z])${escape(name)}(?![a-z])`, 'g'), 'site')
      .replace(new RegExp(`${escape(cap)}(?![a-z])`, 'g'), 'Site')
      .replace(new RegExp(`(?<![A-Z])${escape(name.toUpperCase())}(?![A-Z])`, 'g'), 'SITE');
  }
  return out;
}
module.exports = { scrub, baseDomain, STAND_IN };
