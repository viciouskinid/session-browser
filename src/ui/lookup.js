'use strict';
// Where the right-click "Define" and "Synonyms" come from. Shared by the main process, the settings page and the tests.
// Each source says which address to ask (or none, for the offline one) and how to turn its answer into a plain list of words. Everything
// here is pure: the main process does the fetching, so every parser can be tested with a saved answer.
//   datamuse   api.datamuse.com            [{ word }]
//   freedict   api.dictionaryapi.dev       [{ meanings: [{ synonyms: [], definitions: [{ synonyms: [] }] }] }]
//   wiktionary en.wiktionary.org           { parse: { wikitext } }  -> the English "Synonyms" lists
//   offline    the "synonyms" package (synonyms) and src/data/definitions.json.gz (definitions), both WordNet based, read from disk. Nothing leaves the computer.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Lookup = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SOURCES = [
    { id: 'datamuse', name: 'Datamuse', host: 'api.datamuse.com', note: 'Fast. Short definitions and synonyms.' },
    { id: 'freedict', name: 'Free Dictionary API', host: 'api.dictionaryapi.dev', note: 'Definitions, with synonyms listed under each meaning.' },
    { id: 'wiktionary', name: 'Wiktionary', host: 'en.wiktionary.org', note: 'Definitions of the English entry, and the synonyms from its “Synonyms” lists. Slower, and not every word has a list.' },
    { id: 'offline', name: 'Built-in offline dictionary', host: null, note: 'About 83,000 words with definitions and 27,000 with synonyms, stored in the app (WordNet). Works without internet and sends nothing.' }
  ];
  const DEFAULT_ID = 'datamuse';
  const MAX = 12;
  const byId = id => SOURCES.find(s => s.id === id) || null;
  const valid = id => !!byId(id);

  // What may be offered as a synonym: letters, with spaces, apostrophes and hyphens inside (so "in a hurry" and "well-known" pass),
  // never the word itself, no repeats (any case), at most MAX.
  function clean(list, word, max = MAX) {
    const me = String(word || '').toLowerCase(), seen = new Set([me]), out = [];
    for (const x of Array.isArray(list) ? list : []) {
      const w = typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '';
      if (!/^[A-Za-z][A-Za-z '’-]{0,39}$/.test(w)) continue;
      const k = w.toLowerCase(); if (seen.has(k)) continue;
      seen.add(k); out.push(w); if (out.length >= max) break;
    }
    return out;
  }

  // The address to ask for a word, or null when the source needs none. The word is encoded here, so callers cannot forget to.
  function requestUrl(id, word) {
    const w = encodeURIComponent(String(word || '').toLowerCase());
    if (id === 'datamuse') return 'https://api.datamuse.com/words?max=12&rel_syn=' + w;
    if (id === 'freedict') return 'https://api.dictionaryapi.dev/api/v2/entries/en/' + w;
    if (id === 'wiktionary') return 'https://en.wiktionary.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&redirects=1&page=' + w;
    return null;
  }

  const fromDatamuse = (data, word) => clean((Array.isArray(data) ? data : []).map(x => x && x.word), word);

  // Free Dictionary API: synonyms sit on each meaning and on each definition. An unknown word is a 404 with an object, not a list: no words.
  function fromFreedict(data, word) {
    const out = [];
    for (const e of Array.isArray(data) ? data : []) for (const m of (e && e.meanings) || []) {
      out.push(...((m && m.synonyms) || []));
      for (const d of (m && m.definitions) || []) out.push(...((d && d.synonyms) || []));
    }
    return clean(out, word);
  }

  // Wiktionary: only the English part of the page, and only the sections headed "Synonyms" (any depth, any part of speech).
  // Words inside {{syn|en|a|b}}, {{l|en|a}}, {{link|en|a}} and [[a]] are taken; labels such as {{sense|…}} and named parameters (q1=…) are not.
  function fromWikitext(text, word) {
    const lines = String(text || '').split(/\r?\n/), found = [];
    let english = false, level = 0;                 // level: depth of the Synonyms heading being read, 0 when not in one
    for (const line of lines) {
      const h = /^(={2,6})\s*([^=].*?)\s*\1\s*$/.exec(line);
      if (h) {
        const depth = h[1].length;
        if (depth === 2) { english = h[2].toLowerCase() === 'english'; level = 0; continue; }
        if (level && depth <= level) level = 0;
        if (english && /^synonyms$/i.test(h[2])) level = depth;
        continue;
      }
      if (!english || !level) continue;
      for (const t of line.matchAll(/\{\{\s*(syn|synonyms|l|link|ll)\s*\|([^{}]*)\}\}/gi)) {
        const args = t[2].split('|').map(a => a.trim());
        if (!/^en$/i.test(args[0])) continue;
        const words = /^(syn|synonyms)$/i.test(t[1]) ? args.slice(1) : args.slice(1, 2);
        for (const a of words) if (a && !/[=<>]/.test(a)) found.push(a);
      }
      const plain = line.replace(/\{\{[^{}]*\}\}/g, ' ');
      for (const l of plain.matchAll(/\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]/g)) found.push(l[1]);
    }
    return clean(found, word);
  }
  const fromWiktionary = (data, word) => fromWikitext(data && data.parse && data.parse.wikitext, word);

  // The offline dictionary maps a word to { n, v, a, s, r } (noun, verb, adjective, satellite adjective, adverb) lists of words.
  function fromOffline(dict, word) {
    const e = dict && Object.prototype.hasOwnProperty.call(dict, String(word).toLowerCase()) ? dict[String(word).toLowerCase()] : null;
    if (!e || typeof e !== 'object') return [];
    return clean(['n', 'v', 'a', 's', 'r'].flatMap(k => Array.isArray(e[k]) ? e[k] : []), word);
  }

  // Turn what a source answered (already parsed from JSON) into the list of words.
  function parse(id, data, word) {
    if (id === 'datamuse') return fromDatamuse(data, word);
    if (id === 'freedict') return fromFreedict(data, word);
    if (id === 'wiktionary') return fromWiktionary(data, word);
    return [];
  }


  // ---------- Definitions ("Define" in the right-click menu). A definition is { pos: 'noun', text: '…' }.
  const POS_NAMES = { n: 'noun', v: 'verb', a: 'adjective', s: 'adjective', r: 'adverb', adj: 'adjective', adv: 'adverb' };
  const MAX_DEFS = 5, MAX_PER_POS = 3, MAX_TEXT = 170;
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  // A definition as plain text: tags removed, entities decoded, white space collapsed, long ones cut at a word.
  function plain(html) {
    let t = String(html == null ? '' : html).replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ' '; }
      return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : m;
    }).replace(/\s+/g, ' ').trim();
    if (t.length > MAX_TEXT) { t = t.slice(0, MAX_TEXT); const sp = t.lastIndexOf(' '); t = (sp > MAX_TEXT * 0.6 ? t.slice(0, sp) : t).replace(/[\s,;:(-]+$/, '') + '…'; }
    return t;
  }
  const posName = p => { const k = String(p || '').toLowerCase().trim(); return POS_NAMES[k] || (/^[a-z -]{2,20}$/.test(k) ? k : ''); };
  // Tidy a list of { pos, text }: plain text, no empties or repeats, at most MAX_PER_POS of one kind and MAX_DEFS in all.
  function cleanDefs(list) {
    const out = [], seen = new Set(), per = {};
    for (const d of Array.isArray(list) ? list : []) {
      const text = plain(d && d.text), pos = posName(d && d.pos);
      if (!text || seen.has(text.toLowerCase()) || (per[pos] || 0) >= MAX_PER_POS) continue;
      seen.add(text.toLowerCase()); per[pos] = (per[pos] || 0) + 1; out.push({ pos, text });
      if (out.length >= MAX_DEFS) break;
    }
    return out;
  }
  // The address that returns the definitions, or null for the offline dictionary.
  function definitionUrl(id, word) {
    const w = encodeURIComponent(String(word || '').toLowerCase());
    if (id === 'datamuse') return 'https://api.datamuse.com/words?max=1&md=d&sp=' + w;
    if (id === 'freedict') return 'https://api.dictionaryapi.dev/api/v2/entries/en/' + w;
    if (id === 'wiktionary') return 'https://en.wiktionary.org/api/rest_v1/page/definition/' + w;
    return null;
  }
  function defsFromDatamuse(data, word) {   // [{ word, defs: ["n\ttext", …] }]; "sp" can also return near spellings, so the exact word is taken
    const me = String(word).toLowerCase(), hit = (Array.isArray(data) ? data : []).find(x => x && String(x.word).toLowerCase() === me);
    return ((hit && hit.defs) || []).map(d => { const i = String(d).indexOf('\t'); return i < 0 ? { pos: '', text: d } : { pos: String(d).slice(0, i), text: String(d).slice(i + 1) }; });
  }
  function defsFromFreedict(data) {
    const out = [];
    for (const e of Array.isArray(data) ? data : []) for (const m of (e && e.meanings) || []) for (const d of (m && m.definitions) || []) out.push({ pos: m.partOfSpeech, text: d && d.definition });
    return out;
  }
  function defsFromWiktionary(data) {       // { en: [{ partOfSpeech, definitions: [{ definition: "<html>" }] }] }, English entries only
    const out = [];
    for (const e of (data && Array.isArray(data.en) ? data.en : [])) for (const d of (e && e.definitions) || []) out.push({ pos: e.partOfSpeech, text: d && d.definition });
    return out;
  }
  function parseDefinitions(id, data, word) {
    const raw = id === 'datamuse' ? defsFromDatamuse(data, word) : id === 'freedict' ? defsFromFreedict(data) : id === 'wiktionary' ? defsFromWiktionary(data) : [];
    return cleanDefs(raw);
  }
  // Other forms of a word to try when it is not listed as it is (plurals, -ed, -ing, -er, -est, -ly), most likely first.
  function baseForms(word) {
    const w = String(word).toLowerCase(), c = [w], add = x => { if (x && x.length > 1 && !c.includes(x)) c.push(x); };
    if (/ies$/.test(w)) add(w.slice(0, -3) + 'y');
    if (/(s|x|z|ch|sh)es$/.test(w)) add(w.slice(0, -2));
    if (/[^s]s$/.test(w)) add(w.slice(0, -1));
    if (/ied$/.test(w)) add(w.slice(0, -3) + 'y');
    if (/ed$/.test(w)) { add(w.slice(0, -2)); add(w.slice(0, -1)); if (/(.)\1ed$/.test(w)) add(w.slice(0, -3)); }
    if (/ing$/.test(w)) { add(w.slice(0, -3)); add(w.slice(0, -3) + 'e'); if (/(.)\1ing$/.test(w)) add(w.slice(0, -4)); }
    if (/ier$|iest$/.test(w)) add(w.replace(/ier$|iest$/, 'y'));
    if (/er$/.test(w)) { add(w.slice(0, -2)); add(w.slice(0, -1)); if (/(.)\1er$/.test(w)) add(w.slice(0, -3)); }
    if (/est$/.test(w)) { add(w.slice(0, -3)); add(w.slice(0, -2)); if (/(.)\1est$/.test(w)) add(w.slice(0, -4)); }
    if (/ly$/.test(w)) add(w.slice(0, -2));
    return c;
  }
  // Offline: map is { word: [[pos letter, text], …] }. Returns { word, defs } for the word or its base form, or null.
  function offlineDefinitions(map, word) {
    if (!map) return null;
    for (const f of baseForms(word)) {
      if (!Object.prototype.hasOwnProperty.call(map, f) || !Array.isArray(map[f])) continue;
      const defs = cleanDefs(map[f].map(x => ({ pos: x && x[0], text: x && x[1] })));
      if (defs.length) return { word: f, defs };
    }
    return null;
  }
  // The text shown in the popup: the parts of speech as headings, each with numbered definitions.
  function formatDefinitions(defs) {
    const groups = [];
    for (const d of defs) { let g = groups.find(x => x.pos === d.pos); if (!g) groups.push(g = { pos: d.pos, items: [] }); g.items.push(d.text); }
    return groups.map(g => (g.pos ? g.pos + '\n' : '') + g.items.map((t, i) => `${i + 1}. ${t}`).join('\n')).join('\n\n');
  }

  return { SOURCES, DEFAULT_ID, MAX, byId, valid, clean, requestUrl, parse, fromOffline, fromWikitext, plain, cleanDefs, definitionUrl, parseDefinitions, baseForms, offlineDefinitions, formatDefinitions };
});
