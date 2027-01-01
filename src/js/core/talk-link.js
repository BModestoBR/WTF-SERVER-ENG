// =============================================================
//  talk-link.js — Link da conversa com o John (v1.28)
//  A conversa é uma página do Claude (precisa de internet e da conta do
//  aluno; não há chave nem servidor neste app). O nível e as palavras em
//  estudo vão no próprio link: #b1-deadline-schedule
// =============================================================

import { CARD_STATE } from './db.js';

const TALK_URL = 'https://claude.ai/artifact/1UPJrfTpQ8emeyUBsnt2nX';
const MAX_WORDS = 12;

/** Palavras que mais precisam de treino: as esquecidas mais vezes, depois as vistas por último. */
export function pickStudyWords(cards, words) {
  const byId = new Map(words.map((w) => [w.id, w.word.toLowerCase()]));
  const seen = cards
    .filter((c) => c.state !== CARD_STATE.NEW && /^[a-z]+$/.test(byId.get(c.contentId) ?? ''))
    .sort((a, b) => b.lapses - a.lapses || (b.lastReview ?? 0) - (a.lastReview ?? 0));
  return [...new Set(seen.map((c) => byId.get(c.contentId)))].slice(0, MAX_WORDS);
}

export function talkUrl(level, studyWords = []) {
  return `${TALK_URL}#${[(level ?? 'A1').toLowerCase(), ...studyWords].join('-')}`;
}
