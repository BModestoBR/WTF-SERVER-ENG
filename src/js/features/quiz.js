// =============================================================
//  quiz.js — Motor de questões compartilhado
//  Usado pela Trilha, Gramática, Leitura e Teste de Nível.
//  Tipos: multipleChoice (com texto ou áudio opcional), fillBlank,
//  reorder (montar a frase) e dictation (ouvir e escrever).
//  Feedback imediato explicando o erro, em português.
// =============================================================

import { checkTyped, checkOrder } from '../core/answers.js';
import { loadIsWord } from '../core/vocabulary.js';
import { play, stop } from '../core/audio.js';
import { setRate, getRate } from '../core/tts.js';
import { esc, icon, mount, openSheet, shuffle } from '../ui.js';
import { recordAttempt } from '../core/weakness.js';

/** Embaralha opções e blocos (a cada tentativa). */
export function prepareQuestion(q) {
  const prepared = { ...q };
  if (q.type === 'multipleChoice') prepared.order = q.shuffle === false ? q.options.map((_, i) => i) : shuffle(q.options.map((_, i) => i));
  if (q.type === 'reorder') {
    const tokens = q.answer.split(' ');
    let order = shuffle(tokens.map((_, i) => i));
    if (tokens.length > 2 && order.every((v, i) => v === i)) order = order.reverse();
    prepared.tokens = tokens;
    prepared.pool = order;
  }
  return prepared;
}

/**
 * Roda uma sequência de questões numa tela.
 * Opções:
 * - questions: lista fixa, OU pick(results) → próxima questão (ou null para terminar)
 * - total: total previsto (para a barra de progresso quando usa pick)
 * - exitHref: para onde o "X" leva
 * - context: de onde vem o exercício ({ source, kind, grammar, ref }) ou função (q) => contexto.
 *   Com context, cada resposta é registrada para os Pontos de reforço (o teste de nível não registra).
 * - label: texto curto acima da pergunta quando a questão não tem promptPt
 * - showFeedbackText: false esconde a explicação (Teste de Nível)
 * Devolve uma Promise com [{ q, correct, correctText, given }] ao terminar (given = resposta do aluno).
 */
export function runQuiz(root, { questions = null, pick = null, total = null, exitHref = '#/trilha', showFeedbackText = true, finishLabel = 'Ver resultado', context = null }) {
  return new Promise((resolve) => {
    const results = [];
    // Lista de palavras para a correção; sem ela, o quiz funciona igual, só menos rigoroso
    let isWord = () => false;
    loadIsWord().then((fn) => { isWord = fn; }).catch(() => {});
    const fixed = questions ? questions.map(prepareQuestion) : null;
    const count = () => total ?? fixed.length;
    const nextQuestion = () => {
      if (fixed) return fixed[results.length] ?? null;
      const q = pick(results);
      return q ? prepareQuestion(q) : null;
    };

    const s = { q: nextQuestion(), answered: false, chosen: null, typed: '', picked: [], check: null };

    const reset = () => Object.assign(s, { answered: false, chosen: null, typed: '', picked: [], check: null });

    const correctText = (q) => {
      if (q.type === 'multipleChoice') return q.options[q.correctIndex];
      if (q.type === 'reorder') return q.answer;
      return s.check?.expected ?? q.answers[0];
    };

    const optionClass = (i) => {
      if (!s.answered) return s.chosen === i ? 'is-selected' : '';
      if (i === s.q.correctIndex) return 'is-correct';
      if (i === s.chosen) return 'is-wrong';
      return '';
    };

    const listenBlock = (text) => `
      <div class="ea-audio" style="justify-content:center;gap:12px;padding:8px 0">
        <button class="ea-audio-btn" data-action="listen" aria-label="Ouvir" style="width:64px;height:64px">${icon('speaker', 30)}</button>
        <button class="ea-speed" data-action="rate" aria-label="Velocidade">${getRate() === 1 ? '1x' : '0.75x'}</button>
      </div>`;

    const body = (q) => {
      const passage = q.passage ? `<div class="ea-card ea-passage" lang="en"><p class="ea-text" style="line-height:1.55">${esc(q.passage)}</p></div>` : '';
      if (q.type === 'multipleChoice') {
        return `${passage}${q.listen ? listenBlock() : ''}<div class="ea-options">
          ${q.order.map((i) => {
            const cls = optionClass(i);
            const mark = cls === 'is-correct' ? icon('check', 20) : cls === 'is-wrong' ? icon('xmark', 20) : '';
            return `<button class="ea-option ${cls}" data-action="choose" data-index="${i}"${s.answered ? ' disabled' : ''}>${esc(q.options[i])}${mark}</button>`;
          }).join('')}
        </div>`;
      }
      if (q.type === 'fillBlank' || q.type === 'dictation') {
        const cls = s.answered ? (s.check.correct ? 'is-correct' : 'is-wrong') : '';
        return `${passage}${q.type === 'dictation' ? listenBlock() : ''}
          <form data-submit="check">
            <label class="ea-foot" for="answer" style="display:block;margin-bottom:6px">${q.type === 'dictation' ? 'Escreva o que ouviu' : `Sua resposta${q.hintPt ? ` (dica: ${esc(q.hintPt)})` : ''}`}</label>
            <input id="answer" class="ea-input ${cls}" data-input="typed" value="${esc(s.typed)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"${s.answered ? ' disabled' : ''}>
          </form>`;
      }
      if (q.type === 'reorder') {
        const used = new Set(s.picked);
        return `${passage}
          <div class="ea-words answer" aria-label="Sua frase">
            ${s.picked.map((t, pos) => `<button class="ea-word" data-action="unpick" data-pos="${pos}"${s.answered ? ' disabled' : ''}>${esc(q.tokens[t])}</button>`).join('') || '<span class="ea-foot" style="padding:12px 6px">Toque nas palavras abaixo, na ordem certa.</span>'}
          </div>
          <div class="ea-words" aria-label="Palavras disponíveis">
            ${q.pool.map((t) => `<button class="ea-word" data-action="pick" data-token="${t}"${used.has(t) || s.answered ? ' disabled' : ''}>${esc(q.tokens[t])}</button>`).join('')}
          </div>`;
      }
      return '';
    };

    const html = () => {
      const q = s.q;
      const done = results.length;
      const canCheck = q.type === 'multipleChoice' ? s.chosen !== null
        : q.type === 'reorder' ? s.picked.length === q.tokens.length
        : s.typed.trim().length > 0;
      let feedback = '';
      if (s.answered) {
        const ok = s.check.correct;
        const title = ok ? (s.check.typo ? 'Certo, mas atenção à grafia' : 'Isso!') : 'Quase!';
        const fix = !ok || s.check.typo ? `<p>Resposta certa: <b>${esc(correctText(q))}</b></p>` : '';
        const why = showFeedbackText && q.feedbackPt ? `<p>${esc(q.feedbackPt)}</p>` : '';
        feedback = `<div class="ea-feedback ${ok ? 'ok' : 'err'}" role="status"><strong>${title}</strong>${fix}${why}</div>`;
      }
      return `
        <div class="ea-progress-top">
          <button class="ea-back ea-quiz-exit" data-action="exit" aria-label="Sair do exercício">${icon('xmark', 22)}</button>
          <div class="ea-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${count()}" aria-valuenow="${done}"><span style="width:${Math.min(100, (done / count()) * 100)}%"></span></div>
          <span class="ea-foot">${Math.min(done + 1, count())}/${count()}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">
          <p class="ea-overline">${esc(q.promptPt ?? '')}</p>
          ${q.promptEn ? `<h1 class="ea-prompt" lang="en">${esc(q.promptEn)}</h1>` : ''}
        </div>
        ${body(q)}
        <div class="ea-bottom">
          ${feedback}
          ${s.answered
            ? `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="next">Continuar</button>`
            : `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="check"${canCheck ? '' : ' disabled'}>Verificar</button>`}
        </div>`;
    };

    const render = () => mount(root, html(), handlers);
    const autoPlay = () => {
      const q = s.q;
      if (q && (q.type === 'dictation' || q.listen)) play(q.audioText);
    };

    /**
     * Sair do exercício (botão X).
     * Corrige o bug da v1.13: em Gramática e Leitura o exercício roda no mesmo endereço
     * da tela de origem, então um link comum para exitHref não mudava nada e o X "travava".
     * Agora: se o endereço já é o de saída, força a tela a ser redesenhada.
     */
    const leave = () => {
      stop();
      if (location.hash === exitHref) window.dispatchEvent(new HashChangeEvent('hashchange'));
      else location.hash = exitHref;
    };

    const handlers = {
      exit: () => {
        if (!results.length) return leave();
        // Já respondeu alguma questão: confirma antes de descartar a tentativa
        openSheet(`
          <h2 class="ea-h2">Sair do exercício?</h2>
          <p class="ea-sub">Você respondeu ${results.length} de ${count()}. ${context ? 'Esta tentativa fica sem nota, mas as respostas já dadas contam nos Pontos de reforço.' : 'O resultado desta tentativa não será salvo.'}</p>
          <div style="display:flex;flex-direction:column;gap:10px;margin-top:16px">
            <button class="ea-btn ea-btn-filled ea-btn-block" data-close>Continuar o exercício</button>
            <button class="ea-btn ea-btn-tinted ea-btn-block" data-sheet="leave">Sair</button>
          </div>`, { leave: (_el, close) => { close(); leave(); } });
      },
      listen: () => play(s.q.audioText),
      rate: () => { setRate(getRate() === 1 ? 0.75 : 1); render(); },
      choose: (el) => { if (!s.answered) { s.chosen = Number(el.dataset.index); render(); } },
      typed: (el) => {
        s.typed = el.value;
        const button = root.querySelector('[data-action="check"]');
        if (button) button.disabled = el.value.trim().length === 0;
      },
      pick: (el) => { s.picked.push(Number(el.dataset.token)); render(); },
      unpick: (el) => { s.picked.splice(Number(el.dataset.pos), 1); render(); },
      check: () => {
        if (s.answered) return;
        const q = s.q;
        if (q.type === 'multipleChoice') {
          if (s.chosen === null) return;
          s.check = { correct: s.chosen === q.correctIndex };
        } else if (q.type === 'reorder') {
          if (s.picked.length !== q.tokens.length) return;
          s.check = { correct: checkOrder(s.picked.map((i) => q.tokens[i]), q.answer) };
        } else {
          const input = root.querySelector('#answer');
          if (input) s.typed = input.value;
          if (!s.typed.trim()) return;
          s.check = checkTyped(s.typed, q.answers, isWord);
        }
        s.answered = true;
        const given = q.type === 'multipleChoice' ? q.options[s.chosen] : q.type === 'reorder' ? s.picked.map((i) => q.tokens[i]).join(' ') : s.typed.trim();
        results.push({ q, correct: s.check.correct, correctText: correctText(q), given });
        if (context) recordAttempt(q, s.check.correct, typeof context === 'function' ? context(q) : context);
        render();
      },
      next: () => {
        const q = nextQuestion();
        if (!q) {
          resolve(results);
          return;
        }
        s.q = q;
        reset();
        render();
        autoPlay();
      },
    };

    if (!s.q) {
      resolve(results);
      return;
    }
    render();
    autoPlay();
  });
}

/** Lista "Revise o que errou" para telas de resultado. */
export function mistakesHtml(results) {
  const wrong = results.filter((r) => !r.correct);
  if (!wrong.length) return '';
  return `
    <section class="ea-section">
      <p class="ea-section-title">Revise o que errou</p>
      <div class="ea-list">
        ${wrong.map((r) => `<div class="ea-row" style="align-items:flex-start"><div class="ea-row-text">
          <span class="ea-row-title" style="display:block" lang="en">${esc(r.q.promptEn || r.q.audioText || r.q.promptPt)}</span>
          <span class="ea-row-sub" style="display:block">Certo: <b style="color:var(--success)">${esc(r.correctText)}</b></span>
        </div></div>`).join('')}
      </div>
    </section>`;
}
