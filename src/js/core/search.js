// =============================================================
//  search.js — Busca instantânea do Dicionário (offline)
//  Monta um índice em memória: palavra em inglês e significados
//  em português, sem acentos.
//  Prioridade (v1.15): inglês exato > significado exato em português
//  > inglês começa com > palavra inteira no significado > começa com > contém.
//  Ex.: "casa" traz house/home antes de "anniversary" (aniversário de casamento).
// =============================================================

import { normalize } from './answers.js';

let index = null;

/** Monta o índice uma vez a partir da lista de palavras. */
export function buildIndex(words) {
  index = words.map((word) => ({
    word,
    en: normalize(word.word),
    pt: normalize(word.senses.map((sense) => sense.meaningPt).join(' ; ')),
  }));
  for (const item of index) {
    // Cada significado separado (sem o que está entre parênteses) e cada palavra solta
    item.ptSegments = item.pt.split(/[;,]/).map((part) => part.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
    item.ptWords = item.pt.split(/[^a-z0-9-]+/).filter(Boolean);
  }
  return index;
}

/** Busca por inglês ou português. Devolve até `limit` palavras. */
export function search(query, limit = 20) {
  if (!index) return [];
  const q = normalize(query);
  if (!q) return [];
  const scored = [];
  for (const item of index) {
    let score = -1;
    if (item.en === q) score = 100;
    else if (item.ptSegments.includes(q)) score = 90;                    // "casa" = house
    else if (item.en.startsWith(q)) score = 80 - item.en.length / 100;
    else if (item.ptSegments.some((seg) => seg.startsWith(`${q} `))) score = 70; // "casa própria"
    else if (item.en.includes(q)) score = 60;
    else if (item.ptWords.includes(q)) score = 50;                        // palavra inteira no meio
    else if (item.ptWords.some((w) => w.startsWith(q))) score = 40;
    else if (item.pt.includes(q)) score = 20;
    // Desempate: palavras mais curtas (mais básicas) primeiro
    if (score >= 0) scored.push({ score: score - item.en.length / 1000, word: item.word });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.word);
}
