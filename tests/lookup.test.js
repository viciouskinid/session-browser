'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/ui/lookup.js');

test('there are four dictionaries, offline last, and the default is Datamuse (what the app used before the choice existed)', () => {
  assert.deepEqual(L.SOURCES.map(s => s.id), ['datamuse', 'freedict', 'wiktionary', 'offline']);
  assert.equal(L.DEFAULT_ID, 'datamuse');
  assert.ok(L.valid('wiktionary') && !L.valid('google') && !L.valid(undefined));
  assert.equal(L.byId('offline').host, null);
});

test('addresses: the word is lower-cased and encoded, the offline one has none', () => {
  assert.equal(L.requestUrl('datamuse', 'Quick'), 'https://api.datamuse.com/words?max=12&rel_syn=quick');
  assert.equal(L.requestUrl('freedict', "It's"), "https://api.dictionaryapi.dev/api/v2/entries/en/it's");
  assert.match(L.requestUrl('wiktionary', 'a b&c'), /^https:\/\/en\.wiktionary\.org\/w\/api\.php\?.*&page=a%20b%26c$/);
  assert.equal(L.requestUrl('offline', 'quick'), null);
  for (const s of L.SOURCES) if (s.host) assert.equal(new URL(L.requestUrl(s.id, 'x')).host, s.host);
});

test('clean keeps plain words, drops the word itself, repeats and junk, and stops at 12', () => {
  assert.deepEqual(L.clean(['Fast', 'fast', 'QUICK', 'quick', 'in a hurry', 'well-known', '<b>x</b>', '', 5, null, 'a'.repeat(60)], 'quick'), ['Fast', 'in a hurry', 'well-known']);
  assert.equal(L.clean(Array.from({ length: 40 }, (_, i) => 'w' + String.fromCharCode(97 + i % 26) + String.fromCharCode(97 + (i / 26 | 0))), 'x').length, 12);
  assert.deepEqual(L.clean('nope', 'x'), []);
});

test('Datamuse answer', () => {
  assert.deepEqual(L.parse('datamuse', [{ word: 'fast', score: 1 }, { word: 'quick' }, { word: 'speedy' }], 'quick'), ['fast', 'speedy']);
  assert.deepEqual(L.parse('datamuse', { error: 1 }, 'quick'), []);
});

test('Free Dictionary API answer: synonyms of the meanings and of the definitions; an unknown word (an object) gives none', () => {
  const data = [{ word: 'quick', meanings: [
    { partOfSpeech: 'adjective', synonyms: ['fast', 'rapid'], definitions: [{ definition: 'x', synonyms: ['speedy', 'fast'] }, { definition: 'y' }] },
    { partOfSpeech: 'noun', definitions: [{ definition: 'z', synonyms: ['quick'] }] }] }, { word: 'quick', meanings: [{ synonyms: ['nippy'] }] }];
  assert.deepEqual(L.parse('freedict', data, 'quick'), ['fast', 'rapid', 'speedy', 'nippy']);
  assert.deepEqual(L.parse('freedict', { title: 'No Definitions Found' }, 'zzz'), []);
  assert.deepEqual(L.parse('freedict', [{ meanings: null }, null], 'x'), []);
});

const WIKI = `{{also|Quick}}
==Dutch==
===Noun===
====Synonyms====
* {{l|nl|snel}}
==English==
===Adjective===
{{en-adj}}
# fast
====Synonyms====
* {{sense|fast}} {{l|en|fast}}, {{l|en|rapid}}, [[speedy]], [[in a hurry|hurried]]
* {{syn|en|swift|nippy|q1=informal|t2=fleet}}
====Antonyms====
* {{l|en|slow}}
====Derived terms====
* {{l|en|quickly}}
===Noun===
====Synonyms====
* {{l|en|quick|sense=x}}, {{l|en|core}}
===Verb===
=====Synonyms=====
* {{link|en|hasten}}
====Translations====
* {{l|fr|rapide}}
==French==
====Synonyms====
* {{l|fr|vite}}
`;
test('Wiktionary: only the English "Synonyms" lists, not other languages, antonyms, derived terms or translations', () => {
  assert.deepEqual(L.parse('wiktionary', { parse: { wikitext: WIKI } }, 'quick'), ['fast', 'rapid', 'speedy', 'in a hurry', 'swift', 'nippy', 'core', 'hasten']);
  assert.deepEqual(L.parse('wiktionary', { error: { code: 'missingtitle' } }, 'zzz'), []);
  assert.deepEqual(L.fromWikitext('==English==\n===Noun===\n# a thing\n', 'x'), []);
});

test('offline dictionary: every kind of word is joined, the word itself is left out, an unknown word or a prototype name gives none', () => {
  const dict = { quick: { s: ['quick', 'warm', 'ready'], r: ['quick', 'fast'] }, big: { a: ['large'] } };
  assert.deepEqual(L.fromOffline(dict, 'Quick'), ['warm', 'ready', 'fast']);
  assert.deepEqual(L.fromOffline(dict, 'nothing'), []);
  assert.deepEqual(L.fromOffline(dict, 'constructor'), []);
  assert.deepEqual(L.fromOffline(null, 'quick'), []);
});

test('the real offline dictionary package answers (skipped until npm install has run)', t => {
  let dict; try { dict = require('synonyms/dictionary.js'); } catch { return t.skip('the synonyms package is not installed'); }
  const q = L.fromOffline(dict, 'quick'); assert.ok(q.length > 0 && q.length <= 12 && !q.includes('quick'), q.join());
  assert.ok(L.fromOffline(dict, 'happy').length > 0);
});

test('definition addresses: one word, encoded; none for the offline dictionary', () => {
  assert.equal(L.definitionUrl('datamuse', 'Quick'), 'https://api.datamuse.com/words?max=1&md=d&sp=quick');
  assert.equal(L.definitionUrl('freedict', 'quick'), 'https://api.dictionaryapi.dev/api/v2/entries/en/quick');
  assert.equal(L.definitionUrl('wiktionary', 'a b'), 'https://en.wiktionary.org/api/rest_v1/page/definition/a%20b');
  assert.equal(L.definitionUrl('offline', 'quick'), null);
});

test('plain: tags removed, entities decoded, white space collapsed, long text cut at a word', () => {
  assert.equal(L.plain('A <a href="/wiki/x" title="x">fast</a> &amp; <i>brief</i>&nbsp;thing &#39;ok&#39; &#x41; &unknown;'), "A fast & brief thing 'ok' A &unknown;");
  assert.equal(L.plain(null), '');
  const long = L.plain('word '.repeat(80)); assert.ok(long.length <= 172 && long.endsWith('…') && !/ …$/.test(long), long.length);
});

test('Datamuse definitions: the exact word only, split into part of speech and text; its "u" (unknown) code gives no heading', () => {
  const data = [{ word: 'quickly', defs: ['adv\tfast'] }, { word: 'quick', defs: ['n\tthe sensitive flesh', 'adj\tmoving fast', 'u\tsomething odd'] }];
  assert.deepEqual(L.parseDefinitions('datamuse', data, 'Quick'), [{ pos: 'noun', text: 'the sensitive flesh' }, { pos: 'adjective', text: 'moving fast' }, { pos: '', text: 'something odd' }]);
  assert.deepEqual(L.parseDefinitions('datamuse', [{ word: 'quickly', defs: ['adv\tfast'] }], 'quick'), []);
  assert.deepEqual(L.parseDefinitions('datamuse', [{ word: 'zzz' }], 'zzz'), []);
});

test('Free Dictionary API definitions; an unknown word gives none', () => {
  const data = [{ word: 'quick', meanings: [{ partOfSpeech: 'adjective', definitions: [{ definition: 'Fast.', example: 'x' }, { definition: 'Brief.' }] }, { partOfSpeech: 'noun', definitions: [{ definition: 'The flesh.' }] }] }];
  assert.deepEqual(L.parseDefinitions('freedict', data, 'quick'), [{ pos: 'adjective', text: 'Fast.' }, { pos: 'adjective', text: 'Brief.' }, { pos: 'noun', text: 'The flesh.' }]);
  assert.deepEqual(L.parseDefinitions('freedict', { title: 'No Definitions Found' }, 'zzz'), []);
});

test('Wiktionary definitions: English entries only, HTML turned into text', () => {
  const data = { en: [{ partOfSpeech: 'Adjective', language: 'English', definitions: [{ definition: 'Done <a rel="mw:WikiLink" href="/wiki/fast">fast</a> &amp; briefly.', examples: ['x'] }] }], fr: [{ partOfSpeech: 'Adjectif', definitions: [{ definition: 'vite' }] }] };
  assert.deepEqual(L.parseDefinitions('wiktionary', data, 'quick'), [{ pos: 'adjective', text: 'Done fast & briefly.' }]);
  assert.deepEqual(L.parseDefinitions('wiktionary', { title: 'Not found.' }, 'zzz'), []);
});

test('definitions are limited to 3 per part of speech and 5 in all, without repeats', () => {
  const many = Array.from({ length: 9 }, (_, i) => ({ pos: 'n', text: 'sense ' + i })).concat([{ pos: 'v', text: 'sense 0' }, { pos: 'v', text: 'verb sense' }, { pos: 'v', text: 'verb 2' }]);
  const d = L.cleanDefs(many);
  assert.deepEqual(d.map(x => x.text), ['sense 0', 'sense 1', 'sense 2', 'verb sense', 'verb 2']);
});

test('the popup text groups definitions under their part of speech, numbered', () => {
  assert.equal(L.formatDefinitions([{ pos: 'noun', text: 'a' }, { pos: 'verb', text: 'b' }, { pos: 'noun', text: 'c' }]), 'noun\n1. a\n2. c\n\nverb\n1. b');
  assert.equal(L.formatDefinitions([{ pos: '', text: 'a' }]), '1. a');
});

test('offline definitions follow a word to its base form, and never answer for prototype names', () => {
  const m = { run: [['v', 'move fast'], ['n', 'a trip']], box: [['n', 'a container']], study: [['n', 'effort to learn']], make: [['v', 'create']] };
  assert.equal(L.offlineDefinitions(m, 'run').word, 'run');
  for (const [w, base] of [['running', 'run'], ['boxes', 'box'], ['studies', 'study'], ['making', 'make']]) assert.equal(L.offlineDefinitions(m, w).word, base, w);
  assert.equal(L.offlineDefinitions(m, 'zzz'), null); assert.equal(L.offlineDefinitions(m, 'constructor'), null); assert.equal(L.offlineDefinitions(null, 'run'), null);
});

test('the real offline definitions file has common words, in their most common sense first', () => {
  const fs = require('fs'), path = require('path'), zlib = require('zlib');
  const file = path.join(__dirname, '..', 'src', 'data', 'definitions.json.gz'), m = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
  assert.ok(Object.keys(m).length > 60000);
  for (const w of ['quick', 'happy', 'run', 'serendipity', 'constructor']) assert.ok(L.offlineDefinitions(m, w), w);
  assert.equal(L.offlineDefinitions(m, 'happier').word, 'happy');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'data', 'WORDNET-LICENSE.txt')));
});
