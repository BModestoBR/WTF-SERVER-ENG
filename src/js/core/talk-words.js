// talk-words.js — Palavras em estudo que o John tenta puxar na conversa (v1.29)

import { CARD_STATE } from './db.js';

const MAX_WORDS = 12;

/** Palavras que mais precisam de treino: as esquecidas mais vezes, depois as vistas por último. */
export function pickStudyWords(cards, words) {
  const byId = new Map(words.map((w) => [w.id, w.word.toLowerCase()]));
  const seen = cards
    .filter((c) => c.state !== CARD_STATE.NEW && /^[a-z]+$/.test(byId.get(c.contentId) ?? ''))
    .sort((a, b) => b.lapses - a.lapses || (b.lastReview ?? 0) - (a.lastReview ?? 0));
  return [...new Set(seen.map((c) => byId.get(c.contentId)))].slice(0, MAX_WORDS);
}
