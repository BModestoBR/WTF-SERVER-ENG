// =============================================================
//  reinforce.js — Pontos de reforço (v1.14)
//  #/reforco          → lista das áreas em que o aluno mais erra
//  #/reforco/:area    → treino focado: primeiro as questões que ele errou
//                       (e ainda não acertou depois), completado com outras
//                       da mesma área. Em Leitura, leva ao texto com mais erros.
// =============================================================

import { esc, icon, mount, shuffle } from '../ui.js';
import { runQuiz, mistakesHtml } from './quiz.js';
import { saveMistakes } from '../core/mistakes.js';
import { weakAreas, areaInfo, questionBank, attemptCount } from '../core/weakness.js';

const SESSION_SIZE = 8;

/** Dicas curtas de estudo por área (o que fazer além do treino). */
const TIPS = {
  'skill.listening': 'Ouça primeiro sem ler. Depois use a velocidade 0.75x e repita a frase em voz alta.',
  'skill.writing': 'Preste atenção às terminações (-s, -ed, -ing) e às palavras pequenas: a, the, to, of.',
  'skill.phrases': 'Frases prontas se aprendem em bloco: repita a frase inteira, não palavra por palavra.',
  'skill.reading': 'Leia a pergunta antes do texto e procure a frase exata que responde a ela.',
  'skill.order': 'Ordem básica do inglês: quem faz + verbo + o resto. Ex.: She sends the report every Friday.',
  'skill.vocabulary': 'Revise as palavras em Flashcards e tente usar cada uma numa frase sua.',
};

/** Uma linha da lista de pontos de reforço (usada também na tela inicial). */
export function weakRow(w) {
  const pct = Math.round(w.rate * 100);
  const href = w.area === 'skill.reading' && w.ref ? w.ref : `#/reforco/${encodeURIComponent(w.area)}`;
  return `
    <a class="ea-row ea-weak-row" href="${esc(href)}">
      <span class="ea-row-icon" style="background:${w.color}1A;color:${w.color}">${icon(w.icon, 20)}</span>
      <span class="ea-row-text">
        <span class="ea-row-title" style="display:block">${esc(w.titlePt)}</span>
        <span class="ea-row-sub" style="display:block">${w.errors} ${w.errors === 1 ? "erro" : "erros"} · ${pct}% de erro</span>
      </span>
      <span class="ea-weak-go">Reforçar ${icon('chevron', 16)}</span>
    </a>`;
}

/** Lista completa: #/reforco */
export async function renderReinforceHome(root) {
  const [list, count] = await Promise.all([weakAreas({ limit: 8 }), attemptCount()]);
  mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/trilha">${icon('back', 22)}Início</a></div>
    <div style="display:flex;flex-direction:column;gap:4px">
      <h1 class="ea-h2" style="font-size:1.65rem">Pontos de reforço</h1>
      <p class="ea-sub">O app junta os seus erros da Trilha, da Gramática e da Leitura e mostra onde vale treinar agora. Erros recentes pesam mais; quando você acerta 3 seguidas, o assunto sai da lista.</p>
    </div>
    ${list.length
      ? `<section class="ea-section"><div class="ea-list">${list.map(weakRow).join('')}</div></section>`
      : `<div class="ea-empty">
           <span class="ea-medal gold" style="width:72px;height:72px">${icon('check', 34)}</span>
           <h2 class="ea-h2">${count < 10 ? 'Ainda não há dados suficientes' : 'Nada para reforçar agora'}</h2>
           <p class="ea-sub">${count < 10 ? 'Faça alguns exercícios na Trilha, na Gramática ou na Leitura. Os pontos de reforço aparecem aqui.' : 'Você está acertando nas áreas que treinou. Continue na Trilha.'}</p>
         </div>`}
    <div class="ea-bottom"><a class="ea-btn ea-btn-tinted ea-btn-block" href="#/flashcards/praticar/deck.mistakes">${icon('cards', 18)}Praticar o baralho "Meus erros"</a></div>`);
}

/** Treino de uma área: #/reforco/:area */
export async function renderReinforce(root, { params }) {
  const area = decodeURIComponent(params[0]);
  const [info, list, bank] = await Promise.all([areaInfo(area), weakAreas({ limit: 50 }), questionBank()]);
  const weak = list.find((w) => w.area === area);
  const pool = bank.get(area) ?? [];
  const byId = new Map(pool.map((x) => [x.q.id, x]));

  // 1º as que errou (até 5), depois outras da mesma área, sem repetir
  const missed = (weak?.wrongQids ?? []).map((id) => byId.get(id)).filter(Boolean).slice(0, 5);
  const used = new Set(missed.map((x) => x.q.id));
  const others = shuffle(pool.filter((x) => !used.has(x.q.id))).slice(0, SESSION_SIZE - missed.length);
  const items = [...missed, ...others];
  const tip = TIPS[area] ?? (info.grammarId ? 'Releia a explicação e os exemplos do tópico antes de treinar. Depois, crie uma frase sua com a regra.' : '');

  const intro = () => mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/reforco">${icon('back', 22)}Pontos de reforço</a></div>
    <div style="display:flex;flex-direction:column;gap:6px">
      <span class="ea-badge" style="align-self:flex-start">${esc(info.subPt)}</span>
      <h1 class="ea-h2" style="font-size:1.65rem">${esc(info.titlePt)}</h1>
      <p class="ea-sub">${weak
        ? `Você errou ${weak.errors} de ${weak.total} questões desta área nos últimos meses.`
        : 'Esta área não está mais entre os seus pontos fracos. Você pode treinar assim mesmo.'}</p>
    </div>
    ${tip ? `<div class="ea-note"><strong>Dica</strong><p>${esc(tip)}</p></div>` : ''}
    <div class="ea-bottom">
      ${items.length
        ? `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="start">Começar treino · ${items.length} questões</button>`
        : '<p class="ea-foot" style="text-align:center">Ainda não há questões liberadas desta área para treinar.</p>'}
      ${info.grammarId ? `<a class="ea-btn ea-btn-tinted ea-btn-block" href="#/gramatica/${esc(info.grammarId)}">${icon('grammar', 18)}Rever a explicação</a>` : ''}
    </div>`, { start });

  async function start() {
    const refOf = new Map(items.map((x) => [x.q.id, x.ref]));
    const results = await runQuiz(root, {
      questions: items.map((x) => x.q),
      exitHref: `#/reforco/${encodeURIComponent(area)}`,
      // cada resposta conta para a área desta questão (é o que tira o assunto da lista)
      context: (q) => ({ source: 'reforco', area, ref: refOf.get(q.id) }),
    });
    await saveMistakes(results);
    const correct = results.filter((r) => r.correct).length;
    const pct = Math.round((correct / results.length) * 100);
    mount(root, `
      <div class="ea-topbar"><a class="ea-back" href="#/reforco">${icon('back', 22)}Pontos de reforço</a></div>
      <div class="ea-empty" style="padding-top:8px">
        <span class="ea-medal ${pct >= 80 ? 'gold' : 'silver'}" style="width:88px;height:88px">${icon(pct >= 80 ? 'star' : 'target', 40)}</span>
        <h1 class="ea-h2" style="font-size:1.65rem">${pct >= 80 ? 'Ótimo reforço' : 'Continue treinando'}</h1>
        <p class="ea-sub">Você acertou ${correct} de ${results.length} (${pct}%) em ${esc(info.titlePt)}.</p>
      </div>
      ${mistakesHtml(results)}
      <div class="ea-bottom">
        <button class="ea-btn ea-btn-filled ea-btn-block" data-action="again">Treinar de novo</button>
        <a class="ea-btn ea-btn-plain" href="#/trilha">Voltar ao início</a>
      </div>`, { again: () => renderReinforce(root, { params }) });
  }

  intro();
}
