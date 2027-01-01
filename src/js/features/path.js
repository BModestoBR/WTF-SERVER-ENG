// =============================================================
//  path.js — Trilha de Aprendizagem
//  Mapa de fases → estudo das palavras → teste da fase.
//  Nota mínima 80% para desbloquear a próxima fase.
//  As questões usam o motor compartilhado (quiz.js).
// =============================================================

import { db, getProfile, newPhaseProgress, newFlashcard, CONTENT_KIND, CARD_MODE, lastBackupAt } from '../core/db.js';
import { getUnits, getWords, getPhase, loadJSON } from '../core/content.js';
import { esc, icon, mount, audioButton, progressRing, num, openSheet, toast } from '../ui.js';
import { runQuiz, mistakesHtml } from './quiz.js';
import { weakAreas } from '../core/weakness.js';
import { weakRow } from './reinforce.js';
import { saveMistakes } from '../core/mistakes.js';
import { syncTrailDecks } from './flashcards.js';

const PASS_SCORE = 0.8;
const REVIEW_AFTER_DAYS = 3;
const DAY = 86400000;

const CEFR_ORDER = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

/** Primeira unidade do nível de partida (Teste de Nível). Sem teste, começa do início. */
export function startUnitIndex(units, startingLevel) {
  if (!startingLevel) return 0;
  const rank = CEFR_ORDER.indexOf(startingLevel);
  const index = units.findIndex((u) => CEFR_ORDER.indexOf(u.cefr) >= rank);
  return index < 0 ? Math.max(0, units.length - 1) : index;
}

/**
 * Lê o progresso de todas as fases.
 * - A primeira fase do nível de partida nasce desbloqueada.
 * - Unidades abaixo do seu nível ficam todas abertas, como revisão opcional.
 * - Fase cuja anterior já foi aprovada fica aberta (vale para as fases novas
 *   que entraram no meio de unidades que você já tinha feito).
 */
async function loadProgress(units, startingLevel) {
  const all = await db.getAll('phaseProgress');
  const map = new Map(all.map((p) => [p.phaseId, p]));
  const start = startUnitIndex(units, startingLevel);
  const toOpen = [...units.slice(0, start).flatMap((u) => u.phases), units[start]?.phases[0]].filter(Boolean);
  const ordered = units.flatMap((u) => u.phases);
  ordered.forEach((phase, i) => {
    if (i > 0 && map.get(ordered[i - 1].id)?.passed) toOpen.push(phase);
  });
  for (const phase of toOpen) {
    const current = map.get(phase.id);
    if (current?.unlocked) continue;
    const p = current ? { ...current, unlocked: true } : newPhaseProgress({ phaseId: phase.id, unlocked: true });
    await db.put('phaseProgress', p);
    map.set(phase.id, p);
  }
  return { map, start };
}

// Fases mistas (frases, escuta, gramática, revisão): conteúdo de apoio
const KIND_ICON = { phrases: 'chat', listening: 'speaker', grammar: 'grammar', review: 'cards' };
const KIND_LABEL = { phrases: 'Frases', listening: 'Escuta', grammar: 'Gramática', review: 'Revisão' };

async function phaseSupport() {
  const [themes, topics] = await Promise.all([loadJSON('content/phrases/themes.json'), loadJSON('content/grammar/topics.json')]);
  const phrases = new Map(themes.flatMap((t) => t.phrases.map((p) => [p.id, p])));
  return { phrases, topics: new Map(topics.map((t) => [t.id, t])) };
}

/** HTML do conteúdo da fase (prévia e tela de estudo). `full`: com exemplos e detalhes. */
function phaseContentHtml(phase, allWords, support, full = false) {
  const wordRow = (w) => `<div class="ea-row" style="align-items:flex-start">
      <div class="ea-row-text">
        <span class="ea-row-title" lang="en" style="display:block;font-weight:600">${esc(w.word)}</span>
        ${full ? `<span class="ea-ipa" style="display:block;font-size:.88rem">${esc(w.ipa)} · ${esc(w.simplifiedPt)}</span>` : ''}
        <span class="ea-row-sub" style="display:block">${esc(w.senses[0].meaningPt)}</span>
        ${full ? `<span class="ea-text" lang="en" style="display:block;margin-top:6px;font-size:.94rem">${esc(w.senses[0].examples[0].en)}</span>
        <span class="ea-foot" style="display:block">${esc(w.senses[0].examples[0].pt)}</span>` : ''}
      </div>
      ${audioButton(w.word, { label: `Ouvir ${w.word}`, small: true })}
    </div>`;
  const byId = (ids) => ids.map((id) => allWords.find((w) => w.id === id)).filter(Boolean);
  if (!phase.kind) return { title: 'Palavras desta fase', html: byId(phase.words).map(wordRow).join('') };
  if (phase.kind === 'review') return { title: 'Palavras que você vai revisar', html: byId(phase.reviewWords ?? []).map(wordRow).join('') };
  if (phase.kind === 'grammar') {
    const t = support.topics.get(phase.grammar);
    if (!t) return { title: '', html: '' };
    return {
      title: t.titleEn,
      html: `<div class="ea-row" style="flex-direction:column;align-items:flex-start;gap:6px">
          ${(t.formula ?? []).map((f) => `<span class="ea-foot" style="font-size:.86rem"><b>${esc(f.labelPt ?? ({ affirmative: 'Afirmativa', negative: 'Negativa', interrogative: 'Pergunta' }[f.form] ?? f.form))}:</b> ${esc(f.pattern ?? '')}</span>`).join('')}
        </div>
        ${(t.examples ?? []).map((ex) => `<div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" lang="en" style="display:block">${esc(ex.en)}</span><span class="ea-row-sub" style="display:block">${esc(ex.pt)}</span></span>${audioButton(ex.en, { label: 'Ouvir', small: true })}</div>`).join('')}
        ${full ? `<a class="ea-row" href="#/gramatica/${esc(t.id)}"><span class="ea-row-text"><span class="ea-row-title">Ver o tópico completo</span></span><span class="ea-chev">${icon('chevron', 16)}</span></a>` : ''}`,
    };
  }
  // Frases e Escuta
  const ps = (phase.phrases ?? []).map((id) => support.phrases.get(id)).filter(Boolean);
  const listening = phase.kind === 'listening';
  return {
    title: listening ? 'Frases que você vai ouvir' : 'Frases desta fase',
    html: ps.map((p) => `<div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" lang="en" style="display:block">${esc(p.en)}</span><span class="ea-row-sub" style="display:block">${esc(p.translationPt)}</span>${full && p.notePt ? `<span class="ea-foot" style="display:block">${esc(p.notePt)}</span>` : ''}</span>${audioButton(p.en, { label: 'Ouvir', small: true })}</div>`).join(''),
  };
}

/** done | review | current | skipped | locked */
function statusOf(progress, now = Date.now()) {
  if (!progress?.unlocked) return 'locked';
  if (progress.passed) {
    if (progress.needsReview || (progress.reviewDueAt && progress.reviewDueAt <= now)) return 'review';
    return 'done';
  }
  if (progress.skipped) return 'skipped';
  return progress.needsReview ? 'review' : 'current';
}

const NODE_ICON = { done: 'check', review: 'flame', current: 'star', skipped: 'chevron', locked: 'lock' };
const NODE_SIZE = { done: 28, review: 26, current: 30, skipped: 24, locked: 24 };
const STATUS_TEXT = { done: 'concluída', review: 'revisão recomendada', current: 'fase atual', skipped: 'pulada (aberta para fazer depois)', locked: 'bloqueada' };
const OFFSETS = [0, 72, 24, -64, -24, 56];

/** Trilha desenhada atrás dos nós: curva tracejada passando pelos deslocamentos. */
function trailSvg(count, from = 0) {
  if (count < 2) return '';
  const stepH = 124;
  const cx = 160;
  let d = `M ${cx + OFFSETS[from % OFFSETS.length]} 40`;
  for (let i = 1; i < count; i++) {
    const x0 = cx + OFFSETS[(from + i - 1) % OFFSETS.length];
    const x1 = cx + OFFSETS[(from + i) % OFFSETS.length];
    const y0 = 40 + (i - 1) * stepH;
    const y1 = 40 + i * stepH;
    d += ` C ${x0} ${y0 + stepH / 2}, ${x1} ${y1 - stepH / 2}, ${x1} ${y1}`;
  }
  return `<svg class="ea-trail" viewBox="0 0 320 ${40 + (count - 1) * stepH + 40}" preserveAspectRatio="xMidYMin meet" aria-hidden="true"><path d="${d}"/></svg>`;
}

// -------------------------------------------------------------
// Tela: mapa da Trilha
// -------------------------------------------------------------

let eggTaps = 0;

export async function renderPath(root) {
  const [units, profile, placements] = await Promise.all([getUnits(), getProfile(), db.count('placementResults')]);
  const { map: progress, start } = await loadProgress(units, profile.startingLevel);
  // Progresso do seu nível em diante (as unidades abaixo dele são opcionais)
  const myPhases = units.slice(start).flatMap((u) => u.phases);
  const passedCount = myPhases.filter((p) => progress.get(p.id)?.passed).length;
  const wordsLearned = units.flatMap((u) => u.phases).filter((p) => progress.get(p.id)?.passed).reduce((n, p) => n + (p.words?.length ?? 0), 0);

  let nextPhase = null;
  // Unidades já resolvidas (abaixo do nível do teste ou 100% concluídas) antes da unidade atual
  const isPast = (unit, unitIndex) => unitIndex < start || unit.phases.every((p) => ['done', 'skipped'].includes(statusOf(progress.get(p.id))));
  let pastCount = 0;
  while (pastCount < units.length - 1 && isPast(units[pastCount], pastCount)) pastCount++;
  const unitParts = units.map((unit, unitIndex) => {
    const optional = unitIndex < start; // abaixo do seu nível: revisão opcional
    const nodeList = unit.phases.map((phase, i) => {
      const status = statusOf(progress.get(phase.id));
      if (!optional && !nextPhase && (status === 'current' || status === 'review')) nextPhase = phase;
      const offset = OFFSETS[i % OFFSETS.length];
      const label = `<span class="ea-node-label">${esc(phase.titlePt)}</span>`;
      const aria = `${esc(phase.titlePt)}: ${STATUS_TEXT[status]}. Toque para ver o que a fase aborda.`;
      const nodeIcon = phase.kind && status !== 'done' ? KIND_ICON[phase.kind] : NODE_ICON[status];
      const node = `<span class="ea-node ${status}${phase.kind ? ` kind-${phase.kind}` : ''}">${icon(nodeIcon, NODE_SIZE[status])}</span>`;
      return `<button class="ea-path-step${phase === nextPhase ? ' is-current' : ''}" data-action="preview" data-phase="${esc(phase.id)}" aria-label="${aria}" style="transform: translateX(${offset}px)">${node}${label}</button>`;
    });
    const nodes = nodeList.join('');
    const done = unit.phases.filter((p) => statusOf(progress.get(p.id)) === 'done').length;
    const locked = unit.phases.every((p) => statusOf(progress.get(p.id)) === 'locked');
    if (locked) {
      // Unidade futura, ainda bloqueada: compacta; as fases aparecem só se o usuário expandir
      return `
      <details class="ea-unit-fold" data-locked="1">
        <summary>
          <span class="ea-unit-fold-icon">${icon('lock', 16)}</span>
          <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(unit.titlePt)}</span>
            <span class="ea-row-sub" style="display:block">${esc(unit.cefr)} · Unidade ${esc(unit.order)} · ${unit.phases.length} fases</span></span>
          <span class="ea-unit-fold-chev">${icon('chevron', 16)}</span>
        </summary>
        <section class="ea-section ea-unit" data-cefr="${esc(unit.cefr)}" style="margin-top:10px">
          <div class="ea-path-map">${trailSvg(unit.phases.length)}${nodes}</div>
        </section>
      </details>`;
    }
    // Unidade em andamento: as fases ainda bloqueadas do fim ficam recolhidas
    let firstLocked = unit.phases.length;
    while (firstLocked > 0 && statusOf(progress.get(unit.phases[firstLocked - 1].id)) === 'locked') firstLocked--;
    const hidden = optional ? 0 : unit.phases.length - firstLocked;
    const mapHtml = hidden > 0 && firstLocked > 0
      ? `<div class="ea-path-map">${trailSvg(firstLocked)}${nodeList.slice(0, firstLocked).join('')}</div>
        <details class="ea-phase-fold">
          <summary class="ea-btn ea-btn-tinted ea-btn-block">${icon('lock', 16)}<span class="ea-fold-open">Mostrar mais ${hidden} fases</span><span class="ea-fold-close">Recolher as próximas fases</span></summary>
          <div class="ea-path-map">${trailSvg(hidden, firstLocked)}${nodeList.slice(firstLocked).join('')}</div>
        </details>`
      : `<div class="ea-path-map">${trailSvg(unit.phases.length)}${nodes}</div>`;
    return `
      <section class="ea-section ea-unit" data-cefr="${esc(unit.cefr)}">
        <div class="ea-unit-head">
          <div style="display:flex;flex-direction:column;gap:4px">
            <span class="ea-badge" style="align-self:flex-start">${esc(unit.cefr)} · Unidade ${esc(unit.order)}</span>
            <h2 class="ea-h2">${esc(unit.titlePt)}</h2>
            <p class="ea-sub">${done} de ${unit.phases.length} fases · ${optional ? 'abaixo do seu nível, opcional' : 'nota mínima 80%'}</p>
          </div>
        </div>
        ${mapHtml}
      </section>`;
  });
  // v1.20.1: o que ficou para trás (ex.: dispensado pelo teste de nível) fica recolhido;
  // a trilha abre direto na unidade em que o aluno precisa começar.
  const pastPhases = units.slice(0, pastCount).reduce((n, u) => n + u.phases.length, 0);
  const unitsHtml = (pastCount ? `
    <details class="ea-past">
      <summary class="ea-btn ea-btn-tinted ea-btn-block">${icon('check', 18)}<span class="ea-fold-open">${pastCount === 1 ? '1 unidade anterior' : `${pastCount} unidades anteriores`} · ${pastPhases} fases</span><span class="ea-fold-close">Recolher unidades anteriores</span></summary>
      <p class="ea-foot" style="margin:10px 4px">${placements ? 'Dispensadas pelo seu teste de nível ou já concluídas.' : 'Já concluídas.'} Ficam disponíveis para revisar quando quiser.</p>
      ${unitParts.slice(0, pastCount).join('').replace(/class="ea-unit-fold"/g, 'class="ea-unit-fold ea-past-unit"')}
    </details>` : '') + unitParts.slice(pastCount).join('');

  // Cartão "Continuar" (destaque do painel, inspirado no "Continue learning")
  const nextUnit = nextPhase ? units.find((u) => u.phases.some((p) => p.id === nextPhase.id)) : null;
  const cta = nextPhase
    ? `<a class="ea-continue" href="#/fase/${esc(nextPhase.id)}">
        <span class="ea-hud">Missão atual · ${esc(nextUnit.cefr)} · ${esc(nextUnit.titlePt)}</span>
        <h2>${esc(nextPhase.titlePt)}</h2>
        <span class="ea-sub">${esc(nextPhase.descriptionPt ?? 'Próxima fase da sua trilha.')}</span>
        <span class="ea-continue-btn">Continuar missão ${icon('chevron', 16)}</span>
      </a>`
    : `<p class="ea-sub" style="text-align:center">Você concluiu todas as fases disponíveis. Novas unidades chegam com o conteúdo completo.</p>`;

  // v1.18: saudação genérica, pelo horário (sem nome)
  const hour = new Date().getHours();
  const greet = hour < 5 ? 'Boa noite' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  // Primeiro acesso: sem teste feito e nenhuma fase tentada → mostra o "Como funciona"
  const firstVisit = !placements && ![...progress.values()].some((p) => p.attempts > 0 || p.passed);

  // As palavras das fases aprovadas viram cartões antes de montar o plano de hoje
  await syncTrailDecks();
  // Plano de hoje: os próximos passos, sempre visíveis (o app diz o que fazer)
  const [cards, topics, texts, content] = await Promise.all([
    db.getAll('flashcards'), loadJSON('content/grammar/topics.json'), loadJSON('content/reading/texts.json'), db.getAll('contentProgress'),
  ]);
  const dueCount = cards.filter((c) => c.due <= Date.now()).length;
  // Pontos de reforço: as 3 áreas em que o aluno mais erra (some quando não há)
  const weak = await weakAreas({ limit: 3 });
  const level = profile.startingLevel ?? 'A1';
  const doneIds = new Set(content.filter((c) => c.completed).map((c) => c.contentId));
  const rank = (c) => CEFR_ORDER.indexOf(c);
  const pickNext = (list) => list.filter((x) => !doneIds.has(x.id)).sort((a, b) => Math.abs(rank(a.cefr) - rank(level)) - Math.abs(rank(b.cefr) - rank(level)) || rank(a.cefr) - rank(b.cefr) || (a.order ?? 0) - (b.order ?? 0))[0];
  const nextTopic = pickNext(topics);
  const nextText = pickNext(texts);
  const planRow = (href, iconName, color, title, sub) => `<a class="ea-row" href="${href}">
      <span class="ea-row-icon" style="background:${color}">${icon(iconName, 18)}</span>
      <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(title)}</span><span class="ea-row-sub" style="display:block">${esc(sub)}</span></span>
      <span class="ea-chev">${icon('chevron', 16)}</span></a>`;
  // Lembrete de backup: só quando já há progresso a perder (3+ fases) e o último backup
  // tem mais de 14 dias (ou nunca foi feito)
  const lastBackup = await lastBackupAt();
  const passedTotal = [...progress.values()].filter((p) => p?.passed).length;
  const backupDue = passedTotal >= 3 && (!lastBackup || Date.now() - Date.parse(lastBackup) > 14 * 86400000);
  // Fala: some do plano quando já houve treino hoje
  const today = new Date().setHours(0, 0, 0, 0);
  const spokeToday = content.some((c) => c.kind === CONTENT_KIND.SPEAKING && c.completedAt >= today);
  const plan = [
    backupDue ? planRow('#/perfil', 'shield', '#1F9D6B', 'Salvar backup do progresso', lastBackup ? 'Seu último backup tem mais de 2 semanas' : 'Leva 10 segundos e protege tudo o que você já fez') : '',
    dueCount ? planRow('#/flashcards/revisar', 'cards', '#B07A00', `Revisar ${dueCount} ${dueCount === 1 ? 'cartão' : 'cartões'}`, 'Repetição espaçada: poucos minutos, grande efeito na memória') : '',
    spokeToday ? '' : planRow('#/falar/hoje', 'mic', '#1F9D6B', 'Falar: 8 frases em voz alta', 'Ouça, grave a sua voz e compare'),
    nextTopic ? planRow(`#/gramatica/${esc(nextTopic.id)}`, 'grammar', '#6B3FC4', `Gramática: ${nextTopic.titlePt}`, `${nextTopic.cefr} · explicação curta e exercícios`) : '',
    nextText ? planRow(`#/leitura/${esc(nextText.id)}`, 'book', '#C94A2E', `Leitura: ${nextText.titleEn}`, `${nextText.cefr} · ${nextText.readingMinutes ?? 3} min, com áudio`) : '',
  ].filter(Boolean).join('');

  mount(root, `
    <div class="ea-hero" data-art="path">
      <div class="ea-dash-head">
        <div class="ea-dash-hello">
          <span class="ea-hud">${greet}, Player 1</span>
          <h1 class="ea-large-title">${firstVisit ? 'Bem-vindo!' : 'Vamos praticar?'}</h1>
        </div>
        <button class="ea-crest" data-action="egg" style="background-image:url(brasao-192.png)" aria-label="Brasão English Accelerator"></button>
      </div>
    </div>
    <div class="ea-dash-stats">
      <div class="ea-dstat">
        ${progressRing(passedCount, myPhases.length)}
        <div><div class="ea-dstat-num">${passedCount}/${myPhases.length}</div><div class="ea-dstat-label">Fases concluídas</div></div>
      </div>
      <div class="ea-dstat">
        <span class="ea-dstat-icon" style="background:var(--accent-soft);color:var(--accent)">${icon('book', 24)}</span>
        <div><div class="ea-dstat-num">${num(wordsLearned)}</div><div class="ea-dstat-label">Palavras da trilha</div></div>
      </div>
    </div>
    ${firstVisit ? `
      <div class="ea-card ea-welcome">
        <span class="ea-overline">Comece por aqui</span>
        <h2 class="ea-h2" style="margin:0">Como funciona o app</h2>
        <ol class="ea-steps">
          <li><b>Descubra seu nível.</b> Um teste de 15 minutos define onde você começa na Trilha.</li>
          <li><b>Siga a Trilha.</b> Cada fase ensina 4 palavras com áudio e termina com um teste rápido.</li>
          <li><b>Revise todo dia.</b> As palavras que você aprende viram cartões em "Revisar".</li>
        </ol>
        <a class="ea-btn ea-btn-filled ea-btn-block" href="#/teste-nivel">Fazer o teste de nível</a>
        <a class="ea-btn ea-btn-plain ea-btn-block" href="#/fase/${esc(units[0].phases[0].id)}">Prefiro começar do básico</a>
      </div>` : placements ? '' : `
      <a class="ea-card ea-card-link" href="#/teste-nivel">
        <div class="ea-card-row"><span class="ea-text" style="font-weight:700">Descubra seu nível</span>${icon('chevron', 18)}</div>
        <p class="ea-meta">Faça o Teste de Nível (cerca de 15 min) para saber seu ponto de partida.</p>
      </a>`}
    ${firstVisit ? '' : cta}
    ${weak.length ? `<section class="ea-section ea-weak">
      <div class="ea-section-head"><p class="ea-section-title">Pontos de reforço</p><a class="ea-link" href="#/reforco">Ver todos</a></div>
      <p class="ea-foot" style="margin:-4px 4px 6px">Onde você mais errou nas últimas semanas. Um treino curto resolve.</p>
      <div class="ea-list">${weak.map(weakRow).join('')}</div>
    </section>` : ''}
    ${plan ? `<section class="ea-section"><p class="ea-section-title">Também para hoje</p><div class="ea-list">${plan}</div></section>` : ''}
    <h2 class="ea-h2" style="margin:8px 4px 0">Sua trilha</h2>
    <p class="ea-foot" style="margin:-8px 4px 0">Toque em qualquer fase para ver o que ela aborda. Dá para pular adiante, se quiser.</p>
    ${unitsHtml.replace(/(<details class="ea-unit-fold"[\s\S]*<\/details>)/, (future) => {
      const count = (future.match(/class="ea-unit-fold"/g) ?? []).length;
      return `<details class="ea-future">
        <summary class="ea-btn ea-btn-tinted ea-btn-block">${icon('map', 18)}Ver as próximas unidades (${count} bloqueadas)</summary>
        <p class="ea-foot" style="margin:10px 4px">Elas abrem conforme você avança. Toque numa unidade para ver as fases e, se quiser, pular até uma delas.</p>
        <div class="ea-future-list">${future}</div>
      </details>`;
    })}
  `, {
    preview: (el) => showPreview(el.dataset.phase),
    // Easter egg: 7 toques no brasão
    egg: () => {
      eggTaps = (eggTaps + 1) % 7;
      if (eggTaps === 0) toast('Easter egg encontrado! +1 de nerdice. Agora volte para a missão.');
    },
  });

  /** Prévia da fase: o que ela aborda, sem iniciar. Fase bloqueada: opção de pular até ela. */
  async function showPreview(phaseId) {
    const ordered = units.flatMap((u) => u.phases.map((p) => ({ unit: u, phase: p })));
    const index = ordered.findIndex((x) => x.phase.id === phaseId);
    const { unit, phase } = ordered[index];
    const status = statusOf(progress.get(phase.id));
    const [allWords, support] = await Promise.all([getWords(), phaseSupport()]);
    const content = phaseContentHtml(phase, allWords, support);
    // Fases que ficam para trás no pulo (abertas, marcadas como "puladas") + a própria fase escolhida
    const jumped = ordered.slice(0, index).filter((x) => ['locked', 'current'].includes(statusOf(progress.get(x.phase.id))));
    const toUnlock = [...jumped, ordered[index]];

    const body = (confirming) => `
      <span class="ea-badge" style="align-self:flex-start">${esc(unit.cefr)} · Unidade ${esc(unit.order)} · ${esc(unit.titlePt)}</span>
      <h2 class="ea-h2" style="margin:2px 0 0">${esc(phase.titlePt)}</h2>
      <p class="ea-sub" style="margin:0">${STATUS_TEXT[status][0].toUpperCase() + STATUS_TEXT[status].slice(1)} · ${phase.test.questions.length} questões · nota mínima 80%</p>
      ${confirming ? `
        <div class="ea-note" style="width:100%"><strong>Avançar ${jumped.length} ${jumped.length === 1 ? 'fase' : 'fases'}?</strong>
          <p>Você deseja avançar ${jumped.length} ${jumped.length === 1 ? 'fase' : 'fases'} até a fase "${esc(phase.titlePt)}" (${esc(unit.cefr)} · ${esc(unit.titlePt)})? As fases puladas continuam abertas para você fazer quando quiser.</p></div>
        <button class="ea-btn ea-btn-filled ea-btn-block" data-sheet="skip">Sim, avançar até esta fase</button>
        <button class="ea-btn ea-btn-plain ea-btn-block" data-sheet="back">Cancelar</button>` : `
        ${phase.kind ? `<p class="ea-sub" style="margin:0">${esc(phase.descriptionPt ?? '')}</p>` : ''}
        <p class="ea-section-title" style="margin:6px 0 0;align-self:flex-start">O que você vai ver${phase.kind ? ` · ${KIND_LABEL[phase.kind]}` : ''}</p>
        <div class="ea-list ea-preview-list">${content.html}</div>
        ${status === 'locked'
          ? `<button class="ea-btn ea-btn-filled ea-btn-block" data-sheet="ask">${icon('chevron', 18)}Pular para esta fase</button>`
          : `<a class="ea-btn ea-btn-filled ea-btn-block" href="#/fase/${esc(phase.id)}">${status === 'done' ? 'Refazer a fase' : 'Começar a fase'}</a>`}
        <button class="ea-btn ea-btn-plain ea-btn-block" data-close>Fechar</button>`}`;

    const handlers = {
      ask: () => { closeSheet(); closeSheet = openSheet(body(true), handlers); },
      back: () => { closeSheet(); closeSheet = openSheet(body(false), handlers); },
      skip: async (el, close) => {
        for (const x of toUnlock) {
          const current = progress.get(x.phase.id) ?? newPhaseProgress({ phaseId: x.phase.id });
          await db.put('phaseProgress', { ...current, unlocked: true, skipped: x.phase.id !== phase.id });
          progress.set(x.phase.id, { ...current, unlocked: true, skipped: x.phase.id !== phase.id });
        }
        close();
        toast(`Pronto! A fase "${phase.titlePt}" está aberta.`);
        renderPath(root);
      },
    };
    let closeSheet = openSheet(body(false), handlers);
  }
}

// -------------------------------------------------------------
// Tela: uma fase (estudo → teste → resultado)
// -------------------------------------------------------------

export async function renderPhase(root, { params, navigate }) {
  const info = await getPhase(params[0]);
  if (!info) return navigate('#/trilha');
  const { phase, unit, next } = info;
  const progress = (await db.get('phaseProgress', phase.id)) ?? newPhaseProgress({ phaseId: phase.id });
  if (!progress.unlocked) return navigate('#/trilha');
  const [allWords, support] = await Promise.all([getWords(), phaseSupport()]);
  const words = (phase.words ?? []).map((id) => allWords.find((w) => w.id === id)).filter(Boolean);
  const content = phaseContentHtml(phase, allWords, support, true);

  const study = () => mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/trilha">${icon('back', 22)}Trilha</a></div>
    <div style="display:flex;flex-direction:column;gap:4px">
      <span class="ea-badge" style="align-self:flex-start">${esc(unit.cefr)} · Unidade ${esc(unit.order)}</span>
      <h1 class="ea-h2" style="font-size:1.65rem">${esc(phase.titlePt)}</h1>
      <p class="ea-sub">${esc(phase.descriptionPt ?? '')}</p>
    </div>
    ${phase.tipPt ? `<div class="ea-note"><strong>Dica</strong><p>${esc(phase.tipPt)}</p></div>` : ''}
    ${content.html ? `<section class="ea-section"><p class="ea-section-title">${esc(content.title)}</p>
    <div class="ea-list">${content.html}</div></section>` : ''}
    <div class="ea-bottom">
      <button class="ea-btn ea-btn-filled ea-btn-block" data-action="start">Começar teste · ${phase.test.questions.length} questões</button>
      <p class="ea-foot" style="text-align:center">Nota mínima para passar: 80%</p>
    </div>`, { start: quiz });

  async function quiz() {
    const results = await runQuiz(root, { questions: phase.test.questions, exitHref: '#/trilha', context: { source: 'path', kind: phase.kind, grammar: phase.grammar, ref: `#/fase/${phase.id}` } });
    await finish(results);
  }

  async function finish(results) {
    const total = results.length;
    const correct = results.filter((r) => r.correct).length;
    const score = correct / total;
    const passed = score >= PASS_SCORE;
    const now = Date.now();

    const p = { ...progress, unlocked: true, attempts: progress.attempts + 1, lastAttemptAt: now, bestScore: Math.max(progress.bestScore, score) };
    if (passed) {
      p.passed = true;
      p.needsReview = false;
      p.reviewDueAt = score < 0.9 ? now + REVIEW_AFTER_DAYS * DAY : null;
    } else {
      p.needsReview = true;
    }
    await db.put('phaseProgress', p);
    Object.assign(progress, p);

    if (passed && next) {
      const nextProgress = (await db.get('phaseProgress', next.id)) ?? newPhaseProgress({ phaseId: next.id });
      if (!nextProgress.unlocked) await db.put('phaseProgress', { ...nextProgress, unlocked: true });
    }
    await saveMistakes(results);

    const percent = Math.round(score * 100);

    mount(root, `
      <div class="ea-topbar"><a class="ea-back" href="#/trilha">${icon('back', 22)}Trilha</a></div>
      <div class="ea-empty" style="padding-top:8px">
        <span class="ea-medal ${passed ? (percent === 100 ? 'gold' : 'silver') : 'locked'}" style="width:88px;height:88px">${icon(passed ? 'star' : 'flame', 40)}</span>
        <h1 class="ea-h2" style="font-size:1.65rem">${passed ? 'Fase aprovada' : 'Ainda não foi desta vez'}</h1>
        <p class="ea-sub">Você acertou ${correct} de ${total} (${percent}%).${passed ? (next ? ' A próxima fase foi desbloqueada.' : '') : ' A nota mínima é 80%.'}</p>
      </div>
      ${mistakesHtml(results)}
      ${results.some((r) => !r.correct) ? '<p class="ea-foot">Essas questões foram para o baralho "Meus erros" nos Flashcards.</p>' : ''}
      <div class="ea-bottom">
        ${passed
          ? `<a class="ea-btn ea-btn-filled ea-btn-block" href="${next ? `#/fase/${esc(next.id)}` : '#/trilha'}">${next ? 'Próxima fase' : 'Voltar para a Trilha'}</a>
             <button class="ea-btn ea-btn-plain" data-action="retry">Refazer o teste</button>`
          : `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="restudy">Revisar e tentar de novo</button>
             <a class="ea-btn ea-btn-plain" href="#/trilha">Voltar para a Trilha</a>`}
      </div>`, { retry: quiz, restudy: study });

  }

  study();
}

