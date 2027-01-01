// =============================================================
//  placement.js — Teste de Nível (4 habilidades, ~15–20 minutos)
//  0) Autoavaliação rápida: define por onde o teste começa.
//  1) Vocabulário adaptativo (palavras do próprio dicionário).
//  2) Gramática adaptativa: 2 acertos seguidos sobem um nível,
//     1 erro desce um. Começa perto do nível já estimado.
//  3) Leitura e 4) Compreensão auditiva, também adaptativas.
//  Nível de cada habilidade = maior nível com acerto consistente.
//  Nível geral = média ponderada (a escuta pesa mais, porque o foco
//  do app é a conversação), limitado a 1 nível acima da mais fraca.
// =============================================================

import { db, getProfile, newPlacementResult, CEFR, cefrFromRank } from '../core/db.js';
import { loadJSON, getWords, getUnits } from '../core/content.js';
import { esc, icon, mount, shuffle, audioButton, toast } from '../ui.js';
import { newFlashcard, CONTENT_KIND, CARD_MODE } from '../core/db.js';
import { runQuiz } from './quiz.js';
import { startUnitIndex } from './path.js';

const getBank = () => loadJSON('content/placement/placement.json');
const SKILL_PT = { vocabulary: 'Vocabulário', grammar: 'Gramática', reading: 'Leitura', listening: 'Compreensão auditiva' };
const MAX_GRAMMAR = 12; // padrão do seletor (usado pelos testes)
const SIZES = { vocabulary: 10, grammar: 14, reading: 6, listening: 6 };

// Versão do teste: muda sempre que o banco de questões, as partes ou a régua de nível mudarem.
// Resultados com a mesma versão são diretamente comparáveis.
//   1 → até a v1.17 do app (resultados antigos não tinham este campo)
//   2 → v1.18: mesmo formato adaptativo; passa a registrar versão, duração e nº de questões
export const TEST_VERSION = 3; // v1.22: questões avançadas de gramática passam a ser orais; gabarito salvo
const SKILL_ORDER = ['vocabulary', 'grammar', 'reading', 'listening'];
const SKILL_SHORT = { vocabulary: 'Vocabulário', grammar: 'Gramática', reading: 'Leitura', listening: 'Auditiva' };
const SKILL_COLOR = { vocabulary: '#1F9D6B', grammar: '#6B3FC4', reading: '#C94A2E', listening: '#B07A00' };
const RETEST_DAYS = 30;
const WEIGHTS = { vocabulary: 0.25, grammar: 0.2, reading: 0.2, listening: 0.35 };

/**
 * Escolha adaptativa da próxima questão. Exportada para os testes.
 * `start`: nível inicial (1–6). Dois acertos seguidos sobem, um erro desce.
 */
export function adaptivePicker(items, maxQuestions = MAX_GRAMMAR, { start = 3 } = {}) {
  let level = start;
  let streak = 0;
  const used = new Set();
  return (results) => {
    const last = results[results.length - 1];
    if (last) {
      if (last.correct) {
        streak += 1;
        if (streak >= 2) { level = Math.min(6, level + 1); streak = 0; }
      } else {
        level = Math.max(1, level - 1);
        streak = 0;
      }
    }
    if (results.length >= maxQuestions) return null;
    const free = items.filter((q) => !used.has(q.id));
    if (!free.length) return null;
    // A questão mais próxima do nível atual (empate: ordem aleatória)
    free.sort((a, b) => Math.abs(a.difficulty - level) - Math.abs(b.difficulty - level) || a._r - b._r);
    used.add(free[0].id);
    return free[0];
  };
}

/** Questões de vocabulário geradas do dicionário: "o que significa X?", 3 opções do mesmo nível. */
export function vocabularyItems(words, perLevel = 6) {
  const items = [];
  CEFR.forEach((cefr, i) => {
    const pool = shuffle(words.filter((w) => w.cefr === cefr && !w.word.includes(' ')));
    pool.slice(0, perLevel).forEach((w) => {
      const pos = w.senses[0].partOfSpeech;
      const meaning = w.senses[0].meaningPt;
      const others = shuffle(pool.filter((o) => o.id !== w.id && o.senses[0].partOfSpeech === pos && o.senses[0].meaningPt !== meaning));
      if (others.length < 2) return;
      items.push({
        id: `pl.v.${w.id}`, difficulty: i + 1, type: 'multipleChoice',
        promptPt: 'Qual é o significado?', promptEn: `"${w.word}"`, audioText: w.word, listen: true,
        options: [meaning, others[0].senses[0].meaningPt, others[1].senses[0].meaningPt], correctIndex: 0,
      });
    });
  });
  return items;
}

/** Nível geral: média ponderada, no máximo 1 nível acima da habilidade mais fraca. */
export function overallFrom(ranks) {
  const total = Object.entries(WEIGHTS).reduce((sum, [k, w]) => sum + w * (ranks[k] ?? 1), 0);
  const weakest = Math.min(...Object.keys(WEIGHTS).map((k) => ranks[k] ?? 1));
  return Math.max(1, Math.min(6, Math.floor(total + 0.25), weakest + 1));
}

/** Nível por habilidade: maior nível com taxa mínima de acerto e pelo menos `minItems` respostas. */
export function levelFromResults(results, { minRate = 0.7, minItems = 2 } = {}) {
  const stats = [];
  for (let lv = 1; lv <= 6; lv++) {
    const atLevel = results.filter((r) => r.q.difficulty === lv);
    const rate = atLevel.length ? atLevel.filter((r) => r.correct).length / atLevel.length : 0;
    stats.push({ lv, count: atLevel.length, rate });
  }
  // Regra principal: maior nível com respostas suficientes e taxa mínima
  const solid = stats.filter((s) => s.count >= minItems && s.rate >= minRate);
  if (solid.length) return solid[solid.length - 1].lv;
  // Poucos dados: aceita o maior nível com taxa mínima, mesmo com 1 resposta
  const any = stats.filter((s) => s.count > 0 && s.rate >= minRate);
  return any.length ? any[any.length - 1].lv : 1;
}

/** Gráfico radar de 3 eixos em SVG. */
export function radarSvg(ranks) {
  const cx = 150, cy = 140, R = 95;
  const axes = [['vocabulary', -90], ['grammar', 0], ['reading', 90], ['listening', 180]];
  const pt = (r, deg) => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
  const ring = (k) => axes.map(([, d]) => pt((R * k) / 6, d).map((v) => v.toFixed(1)).join(',')).join(' ');
  const shape = axes.map(([s, d]) => pt((R * ranks[s]) / 6, d).map((v) => v.toFixed(1)).join(',')).join(' ');
  const label = (s, d, dx, dy, anchor) => {
    const [x, y] = pt(R + 18, d);
    return `<text x="${(x + dx).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${anchor}" class="ea-radar-label">${SKILL_PT[s].replace('Compreensão auditiva', 'Auditiva')} · ${CEFR[ranks[s] - 1]}</text>`;
  };
  return `<svg class="ea-radar" viewBox="-70 0 440 280" role="img" aria-label="${axes.map(([s]) => `${SKILL_PT[s]} ${CEFR[ranks[s] - 1]}`).join(', ')}">
    ${[1, 2, 3, 4, 5, 6].map((k) => `<polygon points="${ring(k)}" class="ea-radar-grid"/>`).join('')}
    ${axes.map(([, d]) => { const [x, y] = pt(R, d); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="ea-radar-grid"/>`; }).join('')}
    <polygon points="${shape}" class="ea-radar-shape"/>
    ${label('vocabulary', -90, 0, 4, 'middle')}${label('grammar', 0, -10, 4, 'start')}${label('reading', 90, 0, 10, 'middle')}${label('listening', 180, 10, 4, 'end')}
  </svg>`;
}

export async function renderPlacement(root, { navigate }) {
  const [bank, words, units] = await Promise.all([getBank(), getWords(), getUnits()]);
  const history = (await db.getAll('placementResults')).sort((a, b) => b.date - a.date);
  const rnd = (list) => list.map((q) => ({ ...q, _r: Math.random() }));

  const part = (iconName, color, title, sub) => `<div class="ea-row"><span class="ea-row-icon" style="background:${color}">${icon(iconName, 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">${title}</span><span class="ea-row-sub" style="display:block">${sub}</span></span></div>`;

  const intro = () => mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/nivel">${icon('back', 22)}Nível</a></div>
    <div class="ea-hero" data-art="test"><h1 class="ea-large-title">Teste de Nível</h1></div>
    <div class="ea-card">
      <p class="ea-text" style="line-height:1.5">São 4 partes, cerca de 15 a 20 minutos. As questões se ajustam às suas respostas: ficam mais difíceis quando você acerta e mais fáceis quando erra. Responda sem consultar nada.</p>
      <div class="ea-list" style="margin-top:8px;border:0">
        ${part('dict', 'var(--accent)', 'Vocabulário', `${SIZES.vocabulary} palavras, do básico ao avançado`)}
        ${part('book', '#6B3FC4', 'Gramática', `${SIZES.grammar} questões da gramática usada na fala`)}
        ${part('text', '#C94A2E', 'Leitura', `${SIZES.reading} textos curtos com perguntas`)}
        ${part('speaker', '#137A52', 'Compreensão auditiva', `${SIZES.listening} áudios e ditados (use fone ou volume alto)`)}
      </div>
    </div>
    <div class="ea-bottom"><button class="ea-btn ea-btn-filled ea-btn-block" data-action="start">${history.length ? 'Refazer o teste' : 'Começar'}</button></div>
  `, { start: selfAssess });

  // 0) Autoavaliação: só define por onde as questões começam
  const selfAssess = () => mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/nivel" aria-label="Sair">${icon('xmark', 22)}</a></div>
    <h1 class="ea-h2">Como você descreve o seu inglês hoje?</h1>
    <p class="ea-sub" style="margin-top:-6px">Isso só define por onde o teste começa. O resultado vem das suas respostas.</p>
    <div class="ea-options">
      <button class="ea-option ea-option-stack" data-action="go" data-start="1"><b>Estou começando</b><span class="ea-sub">Sei poucas palavras e frases.</span></button>
      <button class="ea-option ea-option-stack" data-action="go" data-start="2"><b>Básico</b><span class="ea-sub">Me viro em situações simples, como pedir comida.</span></button>
      <button class="ea-option ea-option-stack" data-action="go" data-start="3"><b>Intermediário</b><span class="ea-sub">Converso sobre trabalho, mas travo às vezes.</span></button>
      <button class="ea-option ea-option-stack" data-action="go" data-start="5"><b>Avançado</b><span class="ea-sub">Participo de reuniões com segurança.</span></button>
    </div>`, { go: (el) => run(Number(el.dataset.start)) });

  const between = (title, text) => new Promise((resolve) => mount(root, `
    <div class="ea-empty" style="padding-top:18vh"><span class="ea-medal silver" style="width:72px;height:72px">${icon('check', 32)}</span>
      <h1 class="ea-h2">${esc(title)}</h1><p class="ea-sub">${esc(text)}</p></div>
    <div class="ea-bottom"><button class="ea-btn ea-btn-filled ea-btn-block" data-action="go">Continuar</button></div>`, { go: resolve }));

  async function run(start) {
    const startedAt = Date.now();
    const quiz = (items, size, from) => runQuiz(root, { pick: adaptivePicker(rnd(items), size, { start: from }), total: size, exitHref: '#/nivel', showFeedbackText: false });

    const vocabulary = await quiz(vocabularyItems(words), SIZES.vocabulary, start);
    const vRank = levelFromResults(vocabulary, { minRate: 0.67 });
    await between('Parte 1 de 4 concluída', 'Agora, gramática: as estruturas que você usa para falar.');
    const grammar = await quiz(bank.grammar, SIZES.grammar, vRank);
    const gRank = levelFromResults(grammar, { minRate: 0.67 });
    const estimate = Math.round((vRank + gRank) / 2);
    await between('Parte 2 de 4 concluída', 'Agora, leitura: textos curtos com perguntas de interpretação.');
    const reading = await quiz(bank.reading, SIZES.reading, estimate);
    await between('Parte 3 de 4 concluída', 'Última parte: ouça os áudios. Pode repetir quantas vezes quiser e usar 0.75x.');
    const listening = await quiz(bank.listening, SIZES.listening, estimate);

    const ranks = {
      vocabulary: vRank,
      grammar: gRank,
      reading: levelFromResults(reading, { minRate: 0.67, minItems: 1 }),
      listening: levelFromResults(listening, { minRate: 0.67, minItems: 1 }),
    };
    const pct = (r) => Math.round((r.filter((x) => x.correct).length / Math.max(1, r.length)) * 100);
    const scores = { vocabulary: pct(vocabulary), grammar: pct(grammar), reading: pct(reading), listening: pct(listening) };
    const overall = cefrFromRank(overallFrom(ranks));
    const sorted = Object.entries(ranks).sort((a, b) => b[1] - a[1] || scores[b[0]] - scores[a[0]]);
    const strengthsPt = [`${SKILL_PT[sorted[0][0]]} (${CEFR[sorted[0][1] - 1]})`];
    const improvementsPt = [`${SKILL_PT[sorted.at(-1)[0]]} (${CEFR[sorted.at(-1)[1] - 1]})`];
    const levels = Object.fromEntries(Object.entries(ranks).map(([k, v]) => [k, CEFR[v - 1]]));

    const previous = history[0] ?? null; // teste anterior, para mostrar a evolução
    const review = toReview({ vocabulary, grammar, reading, listening });
    const savedId = await db.put('placementResults', newPlacementResult({ scores, levels, overall, strengthsPt, improvementsPt, testVersion: TEST_VERSION, items: { ...SIZES }, durationSec: Math.round((Date.now() - startedAt) / 1000), selfStart: start, review }));
    const topics = await loadJSON('content/grammar/topics.json');
    const advice = buildAdvice(review, scores, topics);
    const profile = await getProfile();
    await db.put('meta', { ...profile, startingLevel: overall, hasCompletedOnboarding: true });
    const startUnit = units[startUnitIndex(units, overall)];

    const DESC = {
      A1: 'Iniciante: você reconhece palavras e frases bem simples.',
      A2: 'Básico: você se vira em situações rotineiras e diretas.',
      B1: 'Intermediário: você se vira no trabalho e já dá e pede opiniões.',
      B2: 'Intermediário superior: você participa de reuniões com segurança.',
      C1: 'Avançado: você se expressa com fluência e precisão.',
      C2: 'Proficiente: você domina o idioma em quase qualquer contexto.',
    };

    mount(root, `
      <div class="ea-topbar"><a class="ea-back" href="#/nivel">${icon('back', 22)}Nível</a><span class="ea-foot">${new Date().toLocaleDateString('pt-BR')} · teste v${TEST_VERSION}</span></div>
      <div class="ea-empty" style="padding:8px 0 0">
        <span class="ea-sub">Seu nível geral</span>
        <span class="ea-level-big">${esc(overall)}</span>
        <span class="ea-sub">${esc(DESC[overall])}</span>
      </div>
      <div class="ea-card" style="align-items:center">${radarSvg(ranks)}</div>
      <div class="ea-list">
        ${Object.entries(ranks).map(([k, v]) => `<div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" style="display:block">${SKILL_PT[k]}</span><span class="ea-row-sub" style="display:block">${scores[k]}% de acerto</span></span><span class="ea-badge">${CEFR[v - 1]}</span></div>`).join('')}
      </div>
      <div class="ea-list">
        <div class="ea-row"><span class="ea-row-icon" style="background:var(--success)">${icon('check', 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">Ponto forte</span><span class="ea-row-sub" style="display:block">${esc(strengthsPt[0])}</span></span></div>
        <div class="ea-row"><span class="ea-row-icon" style="background:#C94A2E">${icon('target', 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">A desenvolver</span><span class="ea-row-sub" style="display:block">${esc(improvementsPt[0])}</span></span></div>
        ${startUnit ? `<div class="ea-row"><span class="ea-row-icon" style="background:var(--accent)">${icon('map', 18)}</span><span class="ea-row-text"><span class="ea-row-title" style="display:block">Você começa na Trilha em</span><span class="ea-row-sub" style="display:block">${esc(startUnit.cefr)} · ${esc(startUnit.titlePt)}. As unidades anteriores ficam abertas para revisão.</span></span></div>` : ''}
      </div>
      ${previous ? `<section class="ea-section"><p class="ea-section-title">Desde o teste de ${new Date(previous.date).toLocaleDateString('pt-BR')}</p><div class="ea-list">
        ${['overall', ...SKILL_ORDER].map((k) => { const a = k === 'overall' ? previous.overall : previous.levels?.[k]; const b = k === 'overall' ? overall : levels[k]; return a ? `<div class="ea-row"><span class="ea-row-text"><span class="ea-row-title">${k === 'overall' ? 'Geral' : SKILL_SHORT[k]}</span></span><span class="ea-row-detail">${esc(a)} → <strong>${esc(b)}</strong> ${deltaTag(CEFR.indexOf(b) - CEFR.indexOf(a))}</span></div>` : ''; }).join('')}
      </div>${(previous.testVersion ?? 1) !== TEST_VERSION ? '<p class="ea-foot" style="margin:8px 0 0 16px">O teste anterior usou outra versão; a comparação é aproximada.</p>' : ''}</section>` : ''}
      ${adviceHtml(advice, { limit: 3 })}
      <a class="ea-btn ea-btn-tinted ea-btn-block" href="#/nivel/teste/${savedId}">${icon('list', 18)}Ver gabarito completo e todos os erros</a>
      <p class="ea-foot" style="text-align:center;margin:0">O nível geral pesa mais a compreensão auditiva, porque o foco do app é a conversação.</p>
      <div class="ea-bottom"><a class="ea-btn ea-btn-filled ea-btn-block" href="#/trilha">Continuar na Trilha</a><a class="ea-btn ea-btn-plain" href="#/nivel">Ver minha evolução</a></div>
    `, {
      cards: async (el) => {
        el.disabled = true;
        const n = await saveTestCards(review);
        toast(n ? `${n} cartões no baralho "Erros do teste de nível".` : 'Esses erros já estão no Revisar.');
      },
    });
  }

  intro();
}


// =============================================================
//  Tela "Nível" (#/nivel) — v1.18
//  Histórico versionado dos testes, gráfico de evolução por habilidade,
//  comparação com o primeiro e o último teste e sugestão de quando refazer.
//  Os resultados ficam na tabela placementResults, que entra no backup.
// =============================================================

/** Etiqueta de variação de nível: +1, −1, igual. */
function deltaTag(d) {
  if (!d) return '<span class="ea-delta">=</span>';
  return `<span class="ea-delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</span>`;
}

/** Gráfico de linhas: eixo vertical A1–C2, um ponto por teste (até os 8 mais recentes). */
function evolutionSvg(tests) {
  const list = tests.slice(-8);
  const W = 340, H = 210, L = 34, R = 14, T = 12, B = 30;
  const x = (i) => (list.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (list.length - 1));
  const y = (lv) => T + ((6 - (CEFR.indexOf(lv) + 1)) * (H - T - B)) / 5;
  const grid = CEFR.map((lv) => `<line x1="${L}" x2="${W - R}" y1="${y(lv)}" y2="${y(lv)}" class="ea-evo-grid"/><text x="${L - 8}" y="${y(lv) + 4}" text-anchor="end" class="ea-evo-axis">${lv}</text>`).join('');
  const line = (get, color, width, dash = '') => {
    const pts = list.map((t, i) => (get(t) ? [x(i), y(get(t))] : null)).filter(Boolean);
    if (!pts.length) return '';
    const path = pts.length > 1 ? `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${dash}/>` : '';
    return path + pts.map(([px, py]) => `<circle cx="${px}" cy="${py}" r="${width + 1.5}" fill="#fff" stroke="${color}" stroke-width="${width}"/>`).join('');
  };
  const dates = list.map((t, i) => `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="ea-evo-axis">${new Date(t.date).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Evolução do nível nos testes">${grid}${dates}
    ${SKILL_ORDER.map((k) => line((t) => t.levels?.[k], SKILL_COLOR[k], 2, 'stroke-dasharray="1 0" opacity=".85"')).join('')}
    ${line((t) => t.overall, 'var(--accent)', 4)}</svg>`;
}

export async function renderLevelHome(root) {
  const tests = (await db.getAll('placementResults')).sort((a, b) => a.date - b.date); // mais antigo → mais novo
  const last = tests.at(-1) ?? null;
  const first = tests[0] ?? null;
  const fmt = (d) => new Date(d).toLocaleDateString('pt-BR');
  const version = (t) => t.testVersion ?? 1;
  const nextAt = last ? last.date + RETEST_DAYS * 86400000 : null;
  const canCompare = (a, b) => version(a) === version(b);

  const historyRow = (t, i) => {
    const prev = tests[i - 1];
    const d = prev ? CEFR.indexOf(t.overall) - CEFR.indexOf(prev.overall) : null;
    return `<details class="ea-test-row">
      <summary><span class="ea-row-text"><span class="ea-row-title" style="display:block">${fmt(t.date)} <span class="ea-version">v${version(t)}</span></span>
        <span class="ea-row-sub" style="display:block">${SKILL_ORDER.filter((k) => t.levels?.[k]).map((k) => `${SKILL_SHORT[k]} ${esc(t.levels[k])}`).join(' · ')}</span></span>
        ${d !== null ? deltaTag(d) : ''}<span class="ea-badge">${esc(t.overall)}</span></summary>
      <div class="ea-test-detail">
        ${SKILL_ORDER.filter((k) => t.levels?.[k]).map((k) => `<div class="ea-test-skill"><span>${SKILL_SHORT[k]}</span><span class="ea-bar"><span style="width:${t.scores?.[k] ?? 0}%;background:${SKILL_COLOR[k]}"></span></span><span class="ea-meta">${t.scores?.[k] ?? '—'}% · ${esc(t.levels[k])}</span></div>`).join('')}
        ${t.review?.length ? `<a class="ea-btn ea-btn-tinted ea-btn-block" href="#/nivel/teste/${t.id}">${icon('list', 18)}Gabarito e erros deste teste</a>` : ''}
        <p class="ea-foot">${t.durationSec ? `Duração: ${Math.round(t.durationSec / 60)} min · ` : ''}${t.items ? `${Object.values(t.items).reduce((a, b) => a + b, 0)} questões · ` : ''}teste versão ${version(t)}</p>
      </div>
    </details>`;
  };

  mount(root, `
    <div class="ea-hero" data-art="test"><span class="ea-hud">Status do jogador</span><h1 class="ea-large-title">Nível</h1></div>
    ${last ? `
      <div class="ea-card ea-level-card">
        <div>${first !== last && CEFR.indexOf(last.overall) > CEFR.indexOf(first.overall) ? '<span class="ea-hud ea-levelup">Level up!</span>' : ''}<span class="ea-sub" style="display:block">Seu nível atual</span><span class="ea-level-big" style="display:block">${esc(last.overall)}</span>
          <span class="ea-meta">Teste de ${fmt(last.date)} · versão ${version(last)}</span></div>
        ${first !== last ? `<div class="ea-level-since"><span class="ea-meta">Desde o primeiro teste</span><span class="ea-level-delta">${esc(first.overall)} → ${esc(last.overall)} ${deltaTag(CEFR.indexOf(last.overall) - CEFR.indexOf(first.overall))}</span></div>` : ''}
      </div>
      <section class="ea-section"><p class="ea-section-title">Evolução</p>
        <div class="ea-card" style="gap:10px">${evolutionSvg(tests)}
          <div class="ea-evo-legend"><span><i style="background:var(--accent)"></i>Geral</span>${SKILL_ORDER.map((k) => `<span><i style="background:${SKILL_COLOR[k]}"></i>${SKILL_SHORT[k]}</span>`).join('')}</div>
        </div>
        ${tests.length > 1 && !canCompare(first, last) ? '<p class="ea-foot" style="margin:8px 0 0 16px">Há testes de versões diferentes no histórico: a comparação entre eles é aproximada (até um nível de diferença).</p>' : ''}
      </section>
      <section class="ea-section"><p class="ea-section-title">Histórico · ${tests.length} ${tests.length === 1 ? 'teste' : 'testes'}</p>
        <div class="ea-list">${tests.map(historyRow).reverse().join('')}</div>
        <p class="ea-foot" style="margin:8px 0 0 16px">O histórico entra no backup do progresso (Perfil → Salvar backup).</p>
      </section>
      <div class="ea-card ea-retest">
        ${icon('target', 20)}<span class="ea-text">${Date.now() >= nextAt ? 'Já faz mais de um mês do último teste: bom momento para medir a sua evolução.' : `Para medir evolução real, refaça a partir de <strong>${fmt(nextAt)}</strong>. Testes muito próximos medem mais a sorte do que o progresso.`}</span>
      </div>` : `
      <div class="ea-card"><p class="ea-text" style="line-height:1.5">Faça o teste para descobrir o seu nível em vocabulário, gramática, leitura e compreensão auditiva. Cada teste fica salvo aqui, com data e versão, para você acompanhar a evolução.</p></div>`}
    <div class="ea-bottom"><a class="ea-btn ea-btn-filled ea-btn-block" href="#/teste-nivel">${last ? 'Fazer o teste de novo' : 'Fazer o teste de nível'}</a></div>
  `);
}


// =============================================================
//  Gabarito e consolidado de erros do Teste de Nível (v1.22)
//  #/nivel/teste/:id — cada questão com a sua resposta e a correta,
//  os erros agrupados por habilidade e sugestões do que estudar.
//  Os erros do teste não entram em "Meus erros": se o aluno quiser,
//  viram um baralho separado ("Erros do teste de nível").
// =============================================================

/** Converte os resultados do quiz no gabarito que fica salvo com o teste. */
function toReview(parts) {
  return SKILL_ORDER.flatMap((skill) => (parts[skill] ?? []).map((r) => ({
    skill,
    id: r.q.id,
    level: CEFR[(r.q.difficulty ?? 1) - 1] ?? 'A1',
    prompt: r.q.promptEn || r.q.promptPt || '',
    passage: r.q.passage ?? null,
    audio: skill === 'listening' ? r.q.audioText ?? null : null,
    given: r.given ?? '',
    right: r.correctText,
    ok: Boolean(r.correct),
    topic: r.q.topic ?? null,
  })));
}

/** Consolidado: erros por habilidade e sugestões, da habilidade mais fraca para a mais forte. */
function buildAdvice(review, scores, topics) {
  const byId = new Map(topics.map((t) => [t.id, t]));
  const miss = review.filter((r) => !r.ok);
  const of = (skill) => review.filter((r) => r.skill === skill);
  const missOf = (skill) => miss.filter((r) => r.skill === skill);
  const rank = (lv) => CEFR.indexOf(lv);
  const items = [];

  // Gramática: tópicos errados, do mais básico ao mais avançado (o básico primeiro)
  const gTopics = new Map();
  missOf('grammar').forEach((r) => { if (r.topic && byId.has(r.topic)) gTopics.set(r.topic, (gTopics.get(r.topic) ?? 0) + 1); });
  const gList = [...gTopics.entries()].map(([id, n]) => ({ t: byId.get(id), n })).sort((a, b) => rank(a.t.cefr) - rank(b.t.cefr) || b.n - a.n);
  if (missOf('grammar').length) items.push({
    skill: 'grammar', score: scores?.grammar ?? 100,
    title: `Gramática: ${missOf('grammar').length} de ${of('grammar').length} erradas`,
    text: gList.length ? 'Revise estes tópicos, começando pelo mais básico. Cada um tem explicação curta e exercícios.' : 'Revise os tópicos do seu nível na Gramática.',
    links: gList.slice(0, 5).map(({ t, n }) => ({ href: `#/gramatica/${t.id}`, label: `${t.cefr} · ${t.titlePt}${n > 1 ? ` (${n} erros)` : ''}` })),
  });

  // Vocabulário: palavras não reconhecidas
  const vMiss = missOf('vocabulary');
  if (vMiss.length) items.push({
    skill: 'vocabulary', score: scores?.vocabulary ?? 100,
    title: `Vocabulário: ${vMiss.length} de ${of('vocabulary').length} palavras não reconhecidas`,
    text: `${vMiss.slice(0, 6).map((r) => `${r.prompt.replace(/"/g, '')} = ${r.right}`).join(' · ')}. Coloque essas palavras no Revisar para fixar com repetição espaçada.`,
    links: [], cards: true,
  });

  // Leitura: nível do texto mais fácil que você errou
  const rMiss = missOf('reading');
  if (rMiss.length) {
    const lv = rMiss.map((r) => r.level).sort((a, b) => rank(a) - rank(b))[0];
    items.push({
      skill: 'reading', score: scores?.reading ?? 100,
      title: `Leitura: ${rMiss.length} de ${of('reading').length} perguntas erradas`,
      text: `Leia os textos de nível ${lv} com o áudio ligado e responda às perguntas do fim. Releia a frase que comprova a resposta antes de marcar.`,
      links: [{ href: '#/leitura', label: `Textos de Leitura (${lv})` }],
    });
  }

  // Escuta: transcrições no gabarito + prática de ouvir e repetir
  const lMiss = missOf('listening');
  if (lMiss.length) items.push({
    skill: 'listening', score: scores?.listening ?? 100,
    title: `Escuta: ${lMiss.length} de ${of('listening').length} áudios errados`,
    text: 'No gabarito abaixo, ouça de novo cada áudio que você errou lendo a transcrição. Depois, use "Ouvir e repetir" nas Frases a 0.75x e vá subindo para 1x.',
    links: [{ href: '#/frases', label: 'Frases · Ouvir e repetir' }],
  });

  items.sort((a, b) => a.score - b.score); // habilidade mais fraca primeiro
  return { total: review.length, miss: miss.length, items };
}

function adviceHtml(advice, { limit = 99 } = {}) {
  if (!advice.total) return '';
  if (!advice.miss) return `<div class="ea-card"><span class="ea-hud">Consolidado</span><b>Nenhum erro. Gabarito perfeito!</b><span class="ea-sub">Refaça o teste em 30 dias para confirmar o nível.</span></div>`;
  return `<section class="ea-section ea-advice">
    <p class="ea-section-title">Seus principais erros e o que fazer</p>
    <div class="ea-card" style="gap:4px"><span class="ea-hud">Consolidado</span>
      <b style="font-size:1.1rem">${advice.miss} erros em ${advice.total} questões</b>
      <span class="ea-sub">Comece pela habilidade de cima: é onde você mais perdeu pontos.</span></div>
    ${advice.items.slice(0, limit).map((a, i) => `<div class="ea-card ea-advice-item">
      <span class="ea-advice-n">${i + 1}</span>
      <div class="ea-advice-body"><b>${esc(a.title)}</b><span class="ea-sub">${esc(a.text)}</span>
        ${a.links.length ? `<div class="ea-advice-links">${a.links.map((l) => `<a href="${l.href}">${esc(l.label)} ${icon('chevron', 14)}</a>`).join('')}</div>` : ''}
        ${a.cards ? '<button class="ea-btn ea-btn-tinted" data-action="cards" style="align-self:flex-start;min-height:40px">Adicionar ao Revisar</button>' : ''}
      </div></div>`).join('')}
  </section>`;
}

/** Erros do teste viram um baralho próprio, separado de "Meus erros". */
async function saveTestCards(review) {
  let n = 0;
  for (const r of review.filter((x) => !x.ok)) {
    const card = newFlashcard({
      contentId: r.id, kind: CONTENT_KIND.QUESTION, mode: CARD_MODE.EN_TO_PT, deckId: 'deck.placement',
      front: r.skill === 'listening' ? r.audio || r.prompt : r.prompt.replace(/^"|"$/g, ''), back: r.right,
      extra: { note: r.skill === 'listening' ? `Pergunta: ${r.prompt}` : `Teste de nível · ${SKILL_PT[r.skill]} · ${r.level}` },
    });
    if (!(await db.get('flashcards', card.id))) { await db.put('flashcards', card); n++; }
  }
  return n;
}

export async function renderPlacementReview(root, { params = [] } = {}) {
  const t = await db.get('placementResults', Number(params[0]));
  if (!t || !t.review?.length) {
    mount(root, `<div class="ea-topbar"><a class="ea-back" href="#/nivel">${icon('back', 22)}Nível</a></div>
      <div class="ea-empty"><p class="ea-hud">Sem gabarito</p><p class="ea-sub">Este teste foi feito numa versão antiga do app, que ainda não guardava as respostas. Os próximos testes já terão gabarito.</p></div>`);
    return;
  }
  const topics = await loadJSON('content/grammar/topics.json');
  const advice = buildAdvice(t.review, t.scores, topics);
  const row = (r, i) => `<div class="ea-key ${r.ok ? 'is-ok' : 'is-miss'}">
    <span class="ea-key-mark" aria-label="${r.ok ? 'Acertou' : 'Errou'}">${icon(r.ok ? 'check' : 'xmark', 16)}</span>
    <div class="ea-key-body">
      <span class="ea-key-head"><span class="ea-hud">${i + 1} · ${esc(r.level)}</span>${r.audio ? audioButton(r.audio, { label: 'Ouvir de novo', small: true }) : ''}</span>
      ${r.passage ? `<p class="ea-key-passage" lang="en">${esc(r.passage)}</p>` : ''}
      ${r.audio ? `<p class="ea-key-passage" lang="en"><b>Áudio:</b> ${esc(r.audio)}</p>` : ''}
      <b class="ea-key-q" lang="en">${esc(r.prompt)}</b>
      ${r.ok ? `<span class="ea-key-a ok">${esc(r.right)}</span>` : `<span class="ea-key-a bad">Sua resposta: ${esc(r.given || '—')}</span><span class="ea-key-a ok">Correta: ${esc(r.right)}</span>`}
    </div></div>`;
  const sections = SKILL_ORDER.map((k) => {
    const list = t.review.filter((r) => r.skill === k);
    if (!list.length) return '';
    const wrong = list.filter((r) => !r.ok).length;
    return `<details class="ea-key-group"${wrong ? ' open' : ''}>
      <summary><span class="ea-row-title">${SKILL_PT[k]}</span><span class="ea-meta">${list.length - wrong} de ${list.length} certas</span></summary>
      ${list.map(row).join('')}
    </details>`;
  }).join('');
  mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/nivel">${icon('back', 22)}Nível</a><span class="ea-foot">${new Date(t.date).toLocaleDateString('pt-BR')} · teste v${t.testVersion ?? 1}</span></div>
    <div class="ea-hero"><span class="ea-hud">Teste de nível · resultado ${esc(t.overall)}</span><h1 class="ea-large-title">Gabarito</h1></div>
    ${adviceHtml(advice)}
    <section class="ea-section"><p class="ea-section-title">Todas as questões</p>${sections}</section>
  `, {
    cards: async (el) => {
      el.disabled = true;
      const n = await saveTestCards(t.review);
      toast(n ? `${n} cartões no baralho "Erros do teste de nível".` : 'Esses erros já estão no Revisar.');
    },
  });
}
