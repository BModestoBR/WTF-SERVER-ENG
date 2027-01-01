// =============================================================
//  grammar.js — Gramática por nível CEFR (A1 a C2)
//  Cada tópico: explicação, fórmula, exemplos com áudio,
//  comparação com o português, erros comuns, "cola" e exercícios.
// =============================================================

import { db, getProfile, newContentProgress, CONTENT_KIND, CEFR } from '../core/db.js';
import { loadJSON } from '../core/content.js';
import { esc, icon, mount, audioButton, cefrBadge } from '../ui.js';
import { runQuiz, mistakesHtml } from './quiz.js';
import { saveMistakes } from '../core/mistakes.js';

const getTopics = () => loadJSON('content/grammar/topics.json');
const FORM_PT = { affirmative: 'Afirmativa', negative: 'Negativa', interrogative: 'Interrogativa' };
let selectedLevel = null;

export async function renderGrammarHome(root) {
  const [topics, progress, profile] = await Promise.all([getTopics(), db.getAll('contentProgress'), getProfile()]);
  const done = new Map(progress.filter((p) => p.kind === CONTENT_KIND.GRAMMAR_TOPIC).map((p) => [p.contentId, p]));
  const levels = CEFR.filter((lv) => topics.some((t) => t.cefr === lv));
  if (!selectedLevel || !levels.includes(selectedLevel)) {
    selectedLevel = levels.includes(profile.startingLevel) ? profile.startingLevel : levels[0];
  }

  const draw = () => {
    const list = topics.filter((t) => t.cefr === selectedLevel).sort((a, b) => a.order - b.order);
    mount(root, `
      <div class="ea-hero" data-art="grammar" style="--mod-ink:#2348D8"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Módulo · Gramática</span><h1 class="ea-large-title">Gramática</h1></div>
      <p class="ea-sub" style="margin-top:-8px">Na ordem em que vale a pena estudar, com foco no que você usa para falar.</p>
      <div class="ea-seg" role="group" aria-label="Nível CEFR">
        ${levels.map((lv) => `<button data-action="level" data-level="${lv}" aria-pressed="${lv === selectedLevel}">${lv}</button>`).join('')}
      </div>
      <div class="ea-list">
        ${list.map((t, i) => {
          const p = done.get(t.id);
          return `<a class="ea-row" href="#/gramatica/${esc(t.id)}">
            <span class="ea-row-icon ea-step-num" style="background:${p?.completed ? 'var(--success)' : '#6B3FC4'}">${p?.completed ? icon('check', 18) : i + 1}</span>
            <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(t.titleEn)}</span><span class="ea-row-sub" style="display:block">${esc(t.titlePt)}${p ? ` · melhor nota ${Math.round(p.bestScore * 100)}%` : ''}</span></span>
            <span class="ea-chev">${icon('chevron', 16)}</span></a>`;
        }).join('')}
      </div>
      <p class="ea-foot">${list.length} tópicos no nível ${selectedLevel} · ${topics.length} no total.</p>
    `, {
      level: (el) => { selectedLevel = el.dataset.level; draw(); },
    });
  };
  draw();
}

export async function renderGrammarTopic(root, { params, navigate }) {
  const topics = await getTopics();
  const t = topics.find((x) => x.id === params[0]);
  if (!t) return navigate('#/gramatica');

  const page = () => mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/gramatica">${icon('back', 22)}Gramática</a></div>
    <div style="display:flex;flex-direction:column;gap:4px">
      ${cefrBadge(t.cefr)}
      <h1 class="ea-h2" style="font-size:1.65rem" lang="en">${esc(t.titleEn)}</h1>
      <p class="ea-sub">${esc(t.titlePt)}</p>
    </div>

    <section class="ea-section">
      <p class="ea-section-title">1 · Explicação</p>
      <div class="ea-card"><p class="ea-text" style="line-height:1.5">${esc(t.explanationPt)}</p></div>
    </section>

    <section class="ea-section">
      <p class="ea-section-title">2 · Estrutura</p>
      <div class="ea-list">
        ${t.formula.map((f) => `<div class="ea-row" style="flex-direction:column;align-items:flex-start;gap:4px">
          <span class="ea-foot">${esc(f.labelPt ?? FORM_PT[f.form] ?? f.form)}</span>
          <span class="ea-formula">${f.pattern.split(' + ').map((part) => `<span>${esc(part)}</span>`).join('<i>+</i>')}</span>
        </div>`).join('')}
      </div>
    </section>

    <section class="ea-section">
      <p class="ea-section-title">3 · Exemplos</p>
      <div class="ea-list">
        ${t.examples.map((ex) => `<div class="ea-row ea-example">
          <div style="flex:1"><span class="ea-foot" style="display:block">${esc(ex.labelPt ?? FORM_PT[ex.form] ?? ex.form)}</span>
          <span class="ea-text" lang="en" style="display:block;font-weight:600">${esc(ex.en)}</span>
          <span class="ea-sub" style="display:block">${esc(ex.pt)}</span></div>
          ${audioButton(ex.en, { label: 'Ouvir exemplo', small: true })}
        </div>`).join('')}
      </div>
    </section>

    <section class="ea-section">
      <p class="ea-section-title">4 · Comparação com o português</p>
      <div class="ea-card"><p class="ea-text" style="line-height:1.5">${esc(t.comparisonPt)}</p></div>
      ${t.commonMistakes.length ? `<div class="ea-list" style="margin-top:12px">
        ${t.commonMistakes.map((m) => `<div class="ea-row" style="flex-direction:column;align-items:flex-start;gap:4px">
          <span class="ea-mistake-wrong" lang="en">${icon('xmark', 16)}${esc(m.wrong)}</span>
          <span class="ea-mistake-right" lang="en">${icon('check', 16)}${esc(m.right)}</span>
          <span class="ea-foot">${esc(m.whyPt)}</span>
        </div>`).join('')}
      </div>` : ''}
    </section>

    <section class="ea-section">
      <p class="ea-section-title">5 · Resumo rápido (cola)</p>
      <div class="ea-note" style="background:var(--accent-soft)"><strong style="color:var(--accent-ink)">Para lembrar</strong>
        ${t.cheatSheetPt.map((line) => `<p>• ${esc(line)}</p>`).join('')}
      </div>
    </section>

    <div class="ea-bottom">
      <button class="ea-btn ea-btn-filled ea-btn-block" data-action="practice">6 · Exercícios de fixação (${t.exercises.length})</button>
    </div>
  `, { practice });

  async function practice() {
    const results = await runQuiz(root, { questions: t.exercises, exitHref: `#/gramatica/${t.id}`, context: { source: 'grammar', grammar: t.id, ref: `#/gramatica/${t.id}` } });
    const correct = results.filter((r) => r.correct).length;
    const score = correct / results.length;
    const saved = (await db.get('contentProgress', t.id)) ?? newContentProgress({ contentId: t.id, kind: CONTENT_KIND.GRAMMAR_TOPIC });
    const passed = score >= 0.8;
    await db.put('contentProgress', {
      ...saved,
      completed: saved.completed || passed,
      bestScore: Math.max(saved.bestScore, score),
      timesStudied: saved.timesStudied + 1,
      completedAt: saved.completedAt ?? (passed ? Date.now() : null),
    });
    await saveMistakes(results);
    mount(root, `
      <div class="ea-topbar"><a class="ea-back" href="#/gramatica">${icon('back', 22)}Gramática</a></div>
      <div class="ea-empty">
        <span class="ea-medal ${passed ? 'gold' : 'locked'}" style="width:88px;height:88px">${icon(passed ? 'check' : 'book', 40)}</span>
        <h1 class="ea-h2">${passed ? 'Tópico concluído' : 'Vale revisar'}</h1>
        <p class="ea-sub">Você acertou ${correct} de ${results.length}.</p>
      </div>
      ${mistakesHtml(results)}
      <div class="ea-bottom">
        <button class="ea-btn ea-btn-tinted ea-btn-block" data-action="again">Rever a explicação</button>
        <a class="ea-btn ea-btn-plain" href="#/gramatica">Outros tópicos</a>
      </div>`, { again: page });
  }

  page();
}
