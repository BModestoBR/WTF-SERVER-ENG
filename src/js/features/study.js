// =============================================================
//  features/study.js — tela "Estudar" (v1.19)
//  Central dos módulos: Falar, Frases, Gramática, Leitura,
//  Gírias e Teste de nível. Cada módulo tem cor própria, que se
//  repete dentro dele (o aluno reconhece o módulo pela cor).
// =============================================================

import { db, getProfile, CONTENT_KIND } from '../core/db.js';
import { getWords, loadJSON } from '../core/content.js';
import { pickStudyWords, talkUrl } from '../core/talk-link.js';
import { esc, icon, mount, num } from '../ui.js';

/** Cores de cada módulo (fundo suave + tinta). Também usadas nas telas internas. */
export const MODULES = {
  frases: { title: 'Frases', icon: 'chat', bg: '#FFE9E3', ink: '#B8402A' },
  gramatica: { title: 'Gramática', icon: 'grammar', bg: '#EEF1FD', ink: '#2348D8' },
  leitura: { title: 'Leitura', icon: 'book', bg: '#FFF3D6', ink: '#8A5A00' },
  falar: { title: 'Falar', icon: 'mic', bg: '#E2F5EC', ink: '#137A52' },
  conversa: { title: 'Conversa com o John', icon: 'chat', bg: '#EEF1FD', ink: '#2348D8' },
  girias: { title: 'Gírias', icon: 'slang', bg: '#F1E8FF', ink: '#6B3FC4' },
};

const pct = (k, n) => (n ? Math.round((k / n) * 100) : 0);

export async function renderStudyHub(root) {
  const [themes, topics, texts, slang, progress, placements, profile, cards, words] = await Promise.all([
    loadJSON('content/phrases/themes.json'), loadJSON('content/grammar/topics.json'), loadJSON('content/reading/texts.json'),
    loadJSON('content/slang/terms.json'), db.getAll('contentProgress'), db.getAll('placementResults'), getProfile(), db.getAll('flashcards'), getWords(),
  ]);
  const done = (kind) => progress.filter((p) => p.kind === kind && p.completed).length;
  const phraseTotal = themes.reduce((s, t) => s + t.phrases.length, 0);
  const phraseKnown = done(CONTENT_KIND.PHRASE);
  const grammarDone = done(CONTENT_KIND.GRAMMAR_TOPIC);
  const spoken = done(CONTENT_KIND.SPEAKING);
  const readDone = done(CONTENT_KIND.READING_TEXT);

  // Teste de nível: quando refazer (a cada 30 dias)
  const last = placements.slice().sort((a, b) => b.date - a.date)[0];
  const days = last ? Math.floor((Date.now() - last.date) / 86400000) : null;
  const testMeta = !last ? 'Descubra seu nível · 15 min' : days >= 30 ? `Nível ${last.overall} · hora de refazer` : `Nível ${last.overall} · refazer em ${30 - days} ${30 - days === 1 ? 'dia' : 'dias'}`;

  const tile = (id, href, meta, value) => {
    const m = MODULES[id];
    const bar = value == null ? '' : `<span class="ea-mod-meter"><span class="ea-bar"><span style="width:${value}%;background:${m.ink}"></span></span><b style="color:${m.ink}">${value}%</b></span>`;
    return `<a class="ea-mod" href="${href}" style="--mod-bg:${m.bg};--mod-ink:${m.ink}" data-module="${id}">
      <span class="ea-mod-icon">${icon(m.icon, 24)}</span>
      <span class="ea-mod-title">${esc(m.title)}</span>
      <span class="ea-mod-meta">${esc(meta)}</span>
      ${bar}
    </a>`;
  };

  mount(root, `
    <div class="ea-hero">
      <span class="ea-hud">Menu de estudos</span>
      <h1 class="ea-large-title">Estudar</h1>
      <p class="ea-sub">Escolha um módulo. A cor de cada um se repete dentro dele.</p>
    </div>
    <div class="ea-mod-grid">
      <a class="ea-mod ea-mod-wide" href="#/falar" style="--mod-bg:${MODULES.falar.bg};--mod-ink:${MODULES.falar.ink}" data-module="falar">
        <span class="ea-mod-icon">${icon('mic', 24)}</span>
        <span class="ea-mod-text"><span class="ea-mod-title">Falar</span><span class="ea-mod-meta">${spoken ? `${num(spoken)} ${spoken === 1 ? 'frase treinada' : 'frases treinadas'} em voz alta` : 'Ouça, grave a sua voz e compare'}</span></span>
      </a>
      <a class="ea-mod ea-mod-wide" href="${esc(talkUrl(profile.startingLevel, pickStudyWords(cards, words)))}" target="_blank" rel="noopener" style="--mod-bg:${MODULES.conversa.bg};--mod-ink:${MODULES.conversa.ink}" data-module="conversa">
        <span class="ea-mod-icon">${icon('chat', 24)}</span>
        <span class="ea-mod-text"><span class="ea-mod-title">${MODULES.conversa.title}</span><span class="ea-mod-meta">Converse em inglês e receba correções · abre no Claude</span></span>
      </a>
      ${tile('frases', '#/frases', `${num(phraseTotal)} frases`, pct(phraseKnown, phraseTotal))}
      ${tile('gramatica', '#/gramatica', `${topics.length} tópicos`, pct(grammarDone, topics.length))}
      ${tile('leitura', '#/leitura', `${texts.length} textos`, pct(readDone, texts.length))}
      ${tile('girias', '#/girias', `${slang.items.length} termos`, null)}
      <a class="ea-mod ea-mod-dark ea-mod-wide" href="#/nivel" data-module="nivel">
        <span class="ea-mod-icon">${icon('target', 24)}</span>
        <span class="ea-mod-text"><span class="ea-mod-title">Teste de nível</span><span class="ea-mod-meta">${esc(testMeta)}</span></span>
      </a>
    </div>
  `);
}
