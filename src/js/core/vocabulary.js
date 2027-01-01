// =============================================================
//  vocabulary.js — Palavras em inglês que aparecem no conteúdo
//  Serve para a correção separar "errou uma letra" de
//  "escreveu outra palavra" (job/jab, make/made).
// =============================================================

import { getWords, getUnits, loadJSON } from './content.js';
import { normalize } from './answers.js';

let promise = null;

async function collect() {
  const [words, units, topics, texts, themes] = await Promise.all([
    getWords(), getUnits(), loadJSON('content/grammar/topics.json'), loadJSON('content/reading/texts.json'), loadJSON('content/phrases/themes.json'),
  ]);
  const known = new Set();
  const add = (text) => { for (const word of normalize(text).replace(/'/g, '').split(' ')) known.add(word); };
  for (const w of words) {
    add(w.word);
    for (const sense of w.senses) for (const example of sense.examples) add(example.en);
  }
  // Só textos corretos: as opções erradas dos exercícios ficam de fora
  const questions = [...units.flatMap((u) => u.phases.flatMap((p) => p.test.questions)), ...topics.flatMap((t) => t.exercises), ...texts.flatMap((t) => t.questions)];
  for (const q of questions) for (const text of [q.audioText, q.answer, ...(q.answers ?? [])]) if (text) add(text);
  for (const t of texts) for (const s of t.sentences) add(s.en);
  for (const t of themes) for (const p of t.phrases) add(p.en);
  return known;
}

/** Devolve a função isWord(palavra). Monta a lista uma vez e guarda em memória. */
export async function loadIsWord() {
  promise ??= collect().catch((error) => { promise = null; throw error; });
  const known = await promise;
  return (word) => known.has(word);
}
