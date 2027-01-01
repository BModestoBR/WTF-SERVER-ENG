// =============================================================
//  lookup.js — O que mostrar quando o aluno toca numa palavra da Leitura
//  Ordem: dicionário (palavra exata) > glossário do texto (termo exato)
//  > palavras comuns (wordlist.json) > forma básica no dicionário
//  (studies → study) > expressão do glossário > phrasal verb.
// =============================================================

import { normalize } from './answers.js';

/** Formas básicas possíveis de uma palavra flexionada, da mais provável para a menos. */
export function baseForms(word) {
  const out = [];
  const add = (re, ...endings) => { if (re.test(word)) for (const end of endings) out.push(word.replace(re, end)); };
  add(/'s$/, '');
  add(/ies$/, 'y');
  add(/s$/, '');
  add(/es$/, '');
  add(/ied$/, 'y');
  add(/([^aeiou])\1ed$/, '$1');
  add(/ed$/, '', 'e');
  add(/([^aeiou])\1ing$/, '$1');
  add(/ing$/, '', 'e');
  return out;
}

/** Monta a busca para um texto. Devolve lookup(palavra) → { word } | { gloss: { term, pt, id } } | { name: true } | null */
export function makeLookup({ words, wordlist, glossary, textId }) {
  const dict = new Map();
  for (const w of words) if (!dict.has(normalize(w.word))) dict.set(normalize(w.word), w);
  const names = new Set(wordlist.names);
  const terms = glossary.map((g) => ({ key: normalize(g.term), term: g.term, pt: g.pt, id: `${textId}.${normalize(g.term)}` }));

  return (raw) => {
    const w = normalize(raw);
    if (!w) return null;
    if (dict.has(w)) return { word: dict.get(w) };
    const exact = terms.find((g) => g.key === w);
    if (exact) return { gloss: exact };
    if (names.has(w)) return { name: true };
    if (Object.hasOwn(wordlist.words, w)) return { gloss: { term: w === 'i' || w.startsWith("i'") ? raw : raw.toLowerCase(), pt: wordlist.words[w], id: `w.common.${w.replace(/[^a-z0-9]+/g, '-')}` } };
    const base = baseForms(w).find((form) => dict.has(form));
    if (base) return { word: dict.get(base) };
    const inside = terms.find((g) => g.key.split(' ').includes(w));
    if (inside) return { gloss: inside };
    const phrasal = words.find((x) => x.senses?.[0]?.partOfSpeech === 'phrasal verb' && normalize(x.word).split(' ')[0] === w);
    return phrasal ? { word: phrasal } : null;
  };
}
