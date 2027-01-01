// =============================================================
//  mistakes.js — Erros viram flashcards no baralho "Meus erros"
//  Usado pela Trilha, Gramática, Leitura e Pontos de reforço.
// =============================================================

import { db, newFlashcard, newReviewLog, CONTENT_KIND, CARD_MODE, CARD_STATE } from './db.js';
import { schedule } from './fsrs.js';

/** Erros viram flashcards (baralho "Meus erros"). Errou de novo: o cartão volta para hoje. */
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
    const existing = await db.get('flashcards', card.id);
    if (!existing) {
      await db.put('flashcards', card);
    } else if (existing.state === CARD_STATE.REVIEW) {
      // Já estava em revisão espaçada: conta como esquecimento e vence agora
      const { card: lapsed, elapsedDays } = schedule(existing, 1);
      await db.put('flashcards', { ...lapsed, due: Date.now() });
      await db.put('reviewLogs', newReviewLog({ cardId: card.id, rating: 1, elapsedDays, scheduledDays: 0 }));
    }
  }
}
