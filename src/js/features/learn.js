// =============================================================
//  learn.js — Aba Aprender: Gramática, Frases Essenciais e Leitura
// =============================================================

import { db, CONTENT_KIND } from '../core/db.js';
import { loadJSON } from '../core/content.js';
import { esc, icon, mount } from '../ui.js';

export async function renderLearn(root) {
  const [topics, themes, texts, progress] = await Promise.all([
    loadJSON('content/grammar/topics.json'),
    loadJSON('content/phrases/themes.json'),
    loadJSON('content/reading/texts.json'),
    db.getAll('contentProgress'),
  ]);
  const done = (kind) => progress.filter((p) => p.kind === kind && p.completed).length;
  const phraseCount = themes.reduce((s, t) => s + t.phrases.length, 0);
  const lastRead = progress.filter((p) => p.kind === CONTENT_KIND.READING_TEXT).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))[0];
  const suggestion = texts.find((t) => !progress.some((p) => p.contentId === t.id && p.completed)) ?? texts[0];

  const modules = [
    { href: '#/frases', title: 'Frases Essenciais', sub: `${done(CONTENT_KIND.PHRASE)} de ${phraseCount} dominadas · ${themes.length} temas`, icon: 'chat', color: '#137A52' },
    { href: '#/gramatica', title: 'Gramática', sub: `${done(CONTENT_KIND.GRAMMAR_TOPIC)} de ${topics.length} tópicos · A1–C2`, icon: 'grammar', color: '#6B3FC4' },
    { href: '#/leitura', title: 'Leitura', sub: `${done(CONTENT_KIND.READING_TEXT)} de ${texts.length} textos com áudio`, icon: 'book', color: '#C94A2E' },
  ];

  mount(root, `
    <div class="ea-hero" data-art="learn"><div class="ea-nav"><h1 class="ea-large-title">Aprender</h1></div></div>
    ${suggestion ? `
      <a class="ea-card ea-card-link" href="#/leitura/${esc(suggestion.id)}">
        <div class="ea-card-row"><span class="ea-overline">${lastRead ? 'Próxima leitura' : 'Comece por aqui'}</span><span class="ea-badge">${esc(suggestion.cefr)}</span></div>
        <h3 lang="en">${esc(suggestion.titleEn)}</h3>
        <p class="ea-meta">Leitura · ${esc(suggestion.subthemePt ?? suggestion.themePt)} · ${suggestion.readingMinutes} min</p>
      </a>` : ''}
    <section class="ea-section"><p class="ea-section-title">Módulos</p>
      <div class="ea-list">
        ${modules.map((m) => `<a class="ea-row" href="${m.href}">
          <span class="ea-row-icon" style="background:${m.color}">${icon(m.icon, 18)}</span>
          <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(m.title)}</span><span class="ea-row-sub" style="display:block">${esc(m.sub)}</span></span>
          <span class="ea-chev">${icon('chevron', 16)}</span></a>`).join('')}
      </div>
    </section>
    <p class="ea-foot" style="text-align:center;margin:0">A Trilha ensina vocabulário passo a passo. Aqui você pratica por conta própria, no seu ritmo.</p>
  `);
}
