// =============================================================
//  mistakes.js — Erros viram flashcards no baralho "Meus erros"
//  Usado pela Trilha, Gramática, Leitura e Pontos de reforço.
// =============================================================

import { db, newFlashcard, CONTENT_KIND, CARD_MODE } from './db.js';

/** Erros viram flashcards (baralho "Meus erros"), sem apagar o histórico de quem já existe. */
export async function saveMistakes(results) {
  for (const r of results.filter((x) => !x.correct)) {
    const card = newFlashcard({
      contentId: r.q.id,
      kind: CONTENT_KIND.QUESTION,
      mode: CARD_MODE.EN_TO_PT,
      deckId: 'deck.mistakes',
      front: r.q.promptEn || r.q.audioText || r.q.promptPt,
      back: r.correctText,
      extra: { note: r.q.feedbackPt ?? '' },
    });
    if (!(await db.get('flashcards', card.id))) await db.put('flashcards', card);
  }
}
