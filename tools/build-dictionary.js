'use strict';
// Builds src/data/definitions.json.gz, the data behind the "Built-in offline dictionary" (definitions). Run by hand, only when the data
// should change:   node tools/build-dictionary.js <folder holding WordNet's dict/ files>   (for example the npm package wordnet-db: node_modules/wordnet-db/dict)
// Source: Princeton WordNet 3.0 (licence in src/data/WORDNET-LICENSE.txt). Output: { "word": [[pos, "definition"], ...] }, gzipped.
// Only single words are kept (letters, apostrophe, hyphen), each with its most common senses first (the order WordNet's index uses), the examples
// that follow a definition dropped, and at most MAX_PER_WORD senses per word.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const dir = path.resolve(process.argv[2] || 'node_modules/wordnet-db/dict');
const MAX_PER_WORD = 6, POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' };
const out = Object.create(null);   // no prototype: a word such as "constructor" must be a plain key
for (const [file, pos] of Object.entries(POS)) {
  const glossOf = new Map();                                            // synset offset -> definition
  for (const line of fs.readFileSync(path.join(dir, 'data.' + file), 'latin1').split('\n')) {
    if (!/^\d{8} /.test(line)) continue;
    const bar = line.indexOf(' | '); if (bar < 0) continue;
    let g = line.slice(bar + 3).trim();
    const ex = g.search(/;\s*"/); if (ex >= 0) g = g.slice(0, ex);        // examples start with ; "…"
    glossOf.set(line.slice(0, 8), g.trim());
  }
  for (const line of fs.readFileSync(path.join(dir, 'index.' + file), 'latin1').split('\n')) {
    if (!line || line[0] === ' ') continue;                              // licence header
    const f = line.trim().split(/\s+/), lemma = f[0];
    if (!/^[a-z][a-z'-]*$/.test(lemma)) continue;                        // single words only
    const n = Number(f[2]), p = Number(f[3]), offsets = f.slice(4 + p + 2, 4 + p + 2 + n);   // synset_cnt, p_cnt, symbols…, sense_cnt, tagsense_cnt, offsets…
    const list = out[lemma] || (out[lemma] = []);
    for (const o of offsets) { const g = glossOf.get(o); if (g && list.length < MAX_PER_WORD) list.push([pos, g]); }
  }
}
for (const k of Object.keys(out)) if (!out[k].length) delete out[k];
const json = JSON.stringify(out), gz = zlib.gzipSync(json, { level: 9 });
fs.mkdirSync(path.join(__dirname, '..', 'src', 'data'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'src', 'data', 'definitions.json.gz'), gz);
console.log(`${Object.keys(out).length} words, ${(json.length / 1048576).toFixed(1)} MB as JSON, ${(gz.length / 1048576).toFixed(2)} MB gzipped`);
