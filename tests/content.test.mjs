import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { makeLookup, baseForms } from '../src/js/core/lookup.js';
const J = (f) => JSON.parse(fs.readFileSync(new URL(`../src/content/${f}`, import.meta.url)));
const words = J('dictionary/words.json'), wordlist = J('reading/wordlist.json'), texts = J('reading/texts.json');
const lookupFor = (t) => makeLookup({ words, wordlist, glossary: t.glossary, textId: t.id });

test('toda palavra tocável da Leitura tem tradução ou é nome próprio', () => {
  const missing = new Set();
  let n = 0;
  for (const t of texts) {
    const lookup = lookupFor(t);
    for (const s of t.sentences) for (const part of s.en.split(/\s+/)) {
      const m = part.match(/^([^\p{L}']*)(\p{L}[\p{L}'-]*)(.*)$/u); // mesma regra de reading.js
      if (!m) continue;
      n += 1;
      if (!lookup(m[2])) missing.add(m[2]);
    }
  }
  assert.ok(n > 9000);
  assert.deepEqual([...missing], []);
});
test('a palavra tocada abre a forma básica certa', () => {
  const lookup = makeLookup({ words, wordlist, glossary: [], textId: 'x' });
  for (const [a, b] of [['rates', 'rate'], ['studies', 'study'], ['making', 'make'], ['goes', 'go'], ['planned', 'plan'], ['boxes', 'box']]) assert.equal(lookup(a)?.word?.word, b, a);
  assert.match(lookup('the').gloss.pt, /^o; a/);
  assert.equal(lookup('São').name, true);
  assert.ok(baseForms('tried').includes('try'));
});
test('pacotes de áudio conferem com o manifesto', () => {
  for (const p of J('manifest.json').audioPacks) {
    const bin = fs.readFileSync(new URL(`../${p.pack}`, import.meta.url));
    const { entries } = JSON.parse(fs.readFileSync(new URL(`../${p.index}`, import.meta.url)));
    assert.equal(bin.length, p.bytes, p.id);
    assert.equal(createHash('sha256').update(bin).digest('hex'), p.sha256, p.id);
    for (const [key, [offset, length]] of Object.entries(entries)) assert.ok(length > 0 && offset + length <= bin.length, `${p.id} ${key}`);
  }
});
