// =============================================================
//  weakness.js — Pontos de reforço (v1.14)
//  1) Registra cada resposta dada nos exercícios (tabela attempts).
//  2) Agrupa os erros por ÁREA: um tópico de gramática ou uma habilidade
//     (vocabulário, frases, auditiva, ordem das palavras, escrita, leitura).
//  3) Calcula onde o aluno mais precisa de reforço:
//     - erros recentes pesam mais (meia-vida de 14 dias);
//     - a área sai da lista quando as 3 últimas respostas nela estão certas.
//  4) Monta o banco de questões por área, para o treino de reforço.
// =============================================================

import { db } from './db.js';
import { getUnits, loadJSON } from './content.js';

const DAY = 86400000;
const HALF_LIFE_DAYS = 14;   // um erro de 14 dias atrás vale metade de um erro de hoje
const WINDOW_DAYS = 90;      // respostas mais antigas que isso não entram na conta

/** Habilidades (áreas que não são um tópico de gramática). Em ordem alfabética do título. */
export const SKILLS = {
  'skill.listening': { titlePt: 'Compreensão auditiva', subPt: 'Ditados e questões com áudio', icon: 'speaker', color: '#6B3FC4' },
  'skill.writing':   { titlePt: 'Escrita', subPt: 'Completar e digitar as respostas', icon: 'text', color: '#C94A2E' },
  'skill.phrases':   { titlePt: 'Frases do dia a dia', subPt: 'Frases prontas e expressões', icon: 'chat', color: '#1F9D6B' },
  'skill.reading':   { titlePt: 'Interpretação de texto', subPt: 'Perguntas sobre os textos de leitura', icon: 'book', color: '#2348D8' },
  'skill.order':     { titlePt: 'Ordem das palavras', subPt: 'Montar as frases na ordem certa', icon: 'grammar', color: '#B8402A' },
  'skill.vocabulary':{ titlePt: 'Vocabulário', subPt: 'Significado das palavras', icon: 'dict', color: '#1F9D6B' },
};

/** Grupos maiores, usados no resumo de desempenho do Perfil. */
export const SKILL_GROUPS = [
  { id: 'vocabulary', titlePt: 'Vocabulário', match: (a) => a === 'skill.vocabulary' || a === 'skill.phrases' },
  { id: 'grammar', titlePt: 'Gramática', match: (a) => a.startsWith('grammar.') || a === 'skill.order' || a === 'skill.writing' },
  { id: 'listening', titlePt: 'Auditiva', match: (a) => a === 'skill.listening' },
  { id: 'reading', titlePt: 'Leitura', match: (a) => a === 'skill.reading' },
];

/**
 * Descobre a área de uma questão.
 * ctx: { source: 'path'|'grammar'|'reading'|'reforco', kind?: tipo da fase, grammar?: id do tópico }
 */
export function areaOf(q, ctx = {}) {
  if (ctx.grammar) return `grammar.${ctx.grammar}`;
  if (q.type === 'dictation' || q.listen || ctx.kind === 'listening') return 'skill.listening';
  if (ctx.source === 'reading') return 'skill.reading';
  if (q.type === 'reorder') return 'skill.order';
  if (q.type === 'fillBlank') return 'skill.writing';
  if (ctx.kind === 'phrases') return 'skill.phrases';
  return 'skill.vocabulary';
}

/** Guarda uma resposta. Falhar aqui nunca atrapalha o exercício. */
export async function recordAttempt(q, correct, ctx = {}) {
  try {
    await db.put('attempts', {
      qid: q.id,
      area: ctx.area ?? areaOf(q, ctx),
      correct: Boolean(correct),
      ref: ctx.ref ?? null,   // tela de origem (ex.: '#/leitura/rd.comm.01')
      date: Date.now(),
    });
  } catch (error) {
    console.warn('[reforço] não deu para registrar a resposta:', error);
  }
}

/** Respostas da janela de análise, da mais antiga para a mais nova. */
async function recentAttempts(now = Date.now()) {
  try {
    const all = await db.getAllByIndex('attempts', 'date', IDBKeyRange.lowerBound(now - WINDOW_DAYS * DAY));
    return all.sort((a, b) => a.date - b.date);
  } catch {
    return [];
  }
}

/** Título legível de uma área (tópico de gramática ou habilidade). */
export async function areaInfo(area) {
  if (SKILLS[area]) return { area, ...SKILLS[area] };
  const id = area.replace(/^grammar\./, '');
  const topics = await loadJSON('content/grammar/topics.json');
  const topic = topics.find((t) => t.id === id);
  return {
    area,
    titlePt: topic ? topic.titlePt : 'Gramática',
    subPt: topic ? `Gramática · ${topic.cefr}` : 'Gramática',
    icon: 'grammar',
    color: '#C2255C',
    grammarId: topic ? topic.id : null,
  };
}

/**
 * Áreas que precisam de reforço, da mais urgente para a menos.
 * Cada item: { area, titlePt, subPt, icon, color, errors, total, rate, wrongQids, ref, score }
 */
export async function weakAreas({ limit = 3, now = Date.now() } = {}) {
  const attempts = await recentAttempts(now);
  const byArea = new Map();
  for (const a of attempts) {
    if (!byArea.has(a.area)) byArea.set(a.area, []);
    byArea.get(a.area).push(a);
  }
  const list = [];
  for (const [area, items] of byArea) {
    const last3 = items.slice(-3);
    if (last3.length === 3 && last3.every((x) => x.correct)) continue; // já está acertando: resolvido
    let errW = 0;
    let totW = 0;
    for (const x of items) {
      const w = 0.5 ** ((now - x.date) / DAY / HALF_LIFE_DAYS);
      totW += w;
      if (!x.correct) errW += w;
    }
    const errors = items.filter((x) => !x.correct).length;
    const rate = totW ? errW / totW : 0;
    if (errors < 2 || rate < 0.25) continue;
    // Questões erradas que ainda não foram acertadas depois (mais recentes primeiro)
    const lastResult = new Map();
    for (const x of items) lastResult.set(x.qid, x);
    const wrongQids = [...lastResult.values()].filter((x) => !x.correct).sort((a, b) => b.date - a.date).map((x) => x.qid);
    // Tela de origem com mais erros (útil na Leitura: abre o texto)
    const refCount = new Map();
    for (const x of items) if (!x.correct && x.ref) refCount.set(x.ref, (refCount.get(x.ref) ?? 0) + 1);
    const ref = [...refCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    list.push({ area, errors, total: items.length, rate, wrongQids, ref, score: errW * rate });
  }
  list.sort((a, b) => b.score - a.score);
  const top = list.slice(0, limit);
  return Promise.all(top.map(async (item) => ({ ...(await areaInfo(item.area)), ...item })));
}

/**
 * Desempenho por grupo de habilidade: últimos 30 dias x 30 dias anteriores.
 * Cada item: { id, titlePt, total, rate (acerto 0–1), prevRate (ou null) }
 */
export async function skillSummary(now = Date.now()) {
  const attempts = await recentAttempts(now);
  const cut = now - 30 * DAY;
  const prevCut = now - 60 * DAY;
  return SKILL_GROUPS.map((g) => {
    const mine = attempts.filter((a) => g.match(a.area));
    const cur = mine.filter((a) => a.date >= cut);
    const prev = mine.filter((a) => a.date >= prevCut && a.date < cut);
    const acc = (xs) => (xs.length ? xs.filter((x) => x.correct).length / xs.length : null);
    return { id: g.id, titlePt: g.titlePt, total: cur.length, rate: acc(cur), prevRate: acc(prev) };
  });
}

/** Total de respostas registradas (para saber se já dá para analisar). */
export async function attemptCount() {
  try { return await db.count('attempts'); } catch { return 0; }
}

/**
 * Banco de questões por área: Map(area → [{ q, ref }]).
 * Junta Trilha, Gramática e Leitura. Fases bloqueadas da Trilha ficam de fora,
 * exceto as de gramática (o assunto é o mesmo do tópico da aba Gramática).
 */
export async function questionBank() {
  const [units, topics, texts, progress] = await Promise.all([
    getUnits(), loadJSON('content/grammar/topics.json'), loadJSON('content/reading/texts.json'), db.getAll('phaseProgress'),
  ]);
  const open = new Set(progress.filter((p) => p.unlocked).map((p) => p.phaseId));
  const bank = new Map();
  const add = (q, area, ref) => {
    if (!bank.has(area)) bank.set(area, []);
    bank.get(area).push({ q, ref });
  };
  for (const unit of units) {
    for (const phase of unit.phases) {
      // Fases de gramática entram sempre (o tópico é o mesmo da aba Gramática);
      // as demais, só se já estiverem liberadas.
      if (!open.has(phase.id) && !phase.grammar) continue;
      const ctx = { source: 'path', kind: phase.kind, grammar: phase.grammar };
      for (const q of phase.test?.questions ?? []) add(q, areaOf(q, ctx), `#/fase/${phase.id}`);
    }
  }
  for (const t of topics) for (const q of t.exercises ?? []) add(q, `grammar.${t.id}`, `#/gramatica/${t.id}`);
  for (const t of texts) for (const q of t.questions ?? []) add(q, areaOf(q, { source: 'reading' }), `#/leitura/${t.id}`);
  return bank;
}
