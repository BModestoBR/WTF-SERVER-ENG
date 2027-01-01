// =============================================================
//  dictionary.js — Dicionário: busca instantânea e verbete
//  Favoritar uma palavra também cria o flashcard dela.
// =============================================================

import { db, newFavorite, newFlashcard, getSettings, saveSettings, CONTENT_KIND, CARD_MODE } from '../core/db.js';
import { getWords, getWord } from '../core/content.js';
import { buildIndex, search } from '../core/search.js';
import { setRate, getRate } from '../core/tts.js';
import { esc, icon, mount, audioButton, toast } from '../ui.js';

const POS_PT = { noun: 'substantivo', verb: 'verbo', adjective: 'adjetivo', adverb: 'advérbio', 'phrasal verb': 'phrasal verb', expression: 'expressão' };

let lastQuery = '';

/** Linha de resultado da busca. */
function resultRow(word, query = '') {
  const w = esc(word.word);
  const q = query.trim().toLowerCase();
  const title = q && word.word.toLowerCase().startsWith(q)
    ? `<b>${esc(word.word.slice(0, q.length))}</b>${esc(word.word.slice(q.length))}`
    : w;
  return `<a class="ea-row" href="#/dicionario/${esc(word.id)}">
    <span class="ea-row-text">
      <span class="ea-suggest" style="display:block">${title}</span>
      <span class="ea-row-sub" style="display:block">${esc(word.senses.map((s) => s.meaningPt).join('; '))}</span>
    </span>
  </a>`;
}

/** Linha da lista A–Z: abre o verbete e tem play para ouvir sem sair da lista. */
function listRow(word) {
  return `<div class="ea-row ea-dict-row">
    <a class="ea-dict-link" href="#/dicionario/${esc(word.id)}">
      <span class="ea-row-text">
        <span class="ea-suggest" style="display:block" lang="en">${esc(word.word)}</span>
        <span class="ea-row-sub" style="display:block">${esc(word.senses.map((s) => s.meaningPt).join('; '))}</span>
      </span>
    </a>
    ${audioButton(word.word, { label: `Ouvir ${word.word}`, small: true })}
  </div>`;
}

/** Cria o flashcard de uma palavra (EN → PT) se ainda não existir. */
export async function ensureWordCard(word, deckId = 'deck.favorites') {
  const card = newFlashcard({
    contentId: word.id,
    kind: CONTENT_KIND.WORD,
    mode: CARD_MODE.EN_TO_PT,
    deckId,
    front: word.word,
    back: word.senses.map((s) => s.meaningPt).join('; '),
    extra: { ipa: word.ipa, simplified: word.simplifiedPt, example: word.senses[0].examples[0] },
  });
  const existing = await db.get('flashcards', card.id);
  if (existing) return false;
  await db.put('flashcards', card);
  return true;
}

// -------------------------------------------------------------
// Tela: lista A–Z + busca + filtro (Todas / Favoritas)
//  - Sem busca: todas as palavras em ordem alfabética, agrupadas
//    por letra, com índice A–Z na lateral (como nos Contatos).
//  - Com busca: resultados em inglês ou português.
//  - O filtro (Todas ou Favoritas) vale para os dois modos. Sem níveis: consulta geral.
// -------------------------------------------------------------

let lastLevel = 'all';      // 'all' | 'fav' (fica salvo ao voltar do verbete). O dicionário é de consulta geral, sem níveis.
let lastScroll = 0;

/** Letra do grupo: primeira letra sem acento; o que não é letra vai para "#". */
function letterOf(word) {
  const c = word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

export async function renderSearch(root) {
  const words = (await getWords()).slice().sort((a, b) => a.word.localeCompare(b.word, 'en', { sensitivity: 'base' }));
  buildIndex(words);
  const favoriteIds = new Set((await db.getAll('favorites')).filter((f) => f.kind === CONTENT_KIND.WORD).map((f) => f.contentId));

  if (lastLevel !== 'fav') lastLevel = 'all';
  const passLevel = (w) => lastLevel === 'all' || favoriteIds.has(w.id);

  const chips = () => [
    ['all', 'Todas', words.length],
    ['fav', 'Favoritas', favoriteIds.size],
  ].map(([id, label, n]) => `<button class="ea-dict-chip" data-action="level" data-level="${id}" aria-pressed="${lastLevel === id}"><b>${esc(label)}</b><span>${n}</span></button>`).join('');

  /** Lista agrupada por letra (modo sem busca). */
  const groupedHtml = (list) => {
    if (!list.length) {
      return `<div class="ea-empty"><p class="ea-text" style="font-weight:600">${lastLevel === 'fav' ? 'Nenhuma favorita ainda' : 'Nenhuma palavra encontrada'}</p>
        <p class="ea-sub">${lastLevel === 'fav' ? 'Toque no marcador dentro de uma palavra para favoritar.' : 'Tente outra busca.'}</p></div>`;
    }
    const groups = new Map();
    for (const w of list) {
      const k = letterOf(w.word);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(w);
    }
    return [...groups].map(([k, ws]) => `
      <section class="ea-dict-group" id="letra-${k === '#' ? 'num' : k}">
        <p class="ea-dict-letter">${k}</p>
        <div class="ea-list">${ws.map((w) => listRow(w)).join('')}</div>
      </section>`).join('');
  };

  /** Índice lateral só com as letras que existem na lista atual. */
  const indexHtml = (list) => {
    const have = new Set(list.map((w) => letterOf(w.word)));
    return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((k) =>
      `<button class="ea-az-key" data-key="${k}" ${have.has(k) ? '' : 'disabled'} aria-label="Ir para a letra ${k}">${k}</button>`).join('');
  };

  const render = () => {
    const query = lastQuery.trim();
    const list = words.filter(passLevel);
    const results = root.querySelector('#results');
    const az = root.querySelector('#az');
    const count = root.querySelector('#count');
    if (!query) {
      results.innerHTML = groupedHtml(list);
      az.innerHTML = indexHtml(list);
      az.hidden = list.length < 30;
      count.textContent = `${list.length} ${list.length === 1 ? 'palavra' : 'palavras'} em ordem alfabética`;
      return;
    }
    az.hidden = true;
    const found = search(query, 400).filter(passLevel);
    count.textContent = found.length ? `${found.length} ${found.length === 1 ? 'resultado' : 'resultados'}` : '';
    results.innerHTML = found.length
      ? `<div class="ea-list">${found.map((w) => resultRow(w, query)).join('')}</div>`
      : `<div class="ea-empty"><p class="ea-text" style="font-weight:600">Nada encontrado para "${esc(query)}"</p>
          <p class="ea-sub">${lastLevel === 'all' ? 'Tente em inglês ou em português.' : 'Tente em inglês ou em português, ou escolha "Todas" no filtro.'}</p></div>`;
  };

  mount(root, `
    <div class="ea-hero" data-art="dictionary" style="--mod-ink:#137A52"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Módulo · Dicionário</span><div class="ea-nav"><h1 class="ea-large-title">Dicionário</h1></div></div>
    <div class="ea-dict-bar">
      <label class="ea-search">
        ${icon('search', 18)}
        <input type="search" id="q" data-input="query" aria-label="Buscar palavra" placeholder="Buscar em inglês ou português" value="${esc(lastQuery)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
      </label>
      <div class="ea-ruler" role="group" aria-label="Filtrar" style="--cols:2">${chips()}</div>
      <p class="ea-foot" id="count"></p>
    </div>
    <div id="results"></div>
    <nav class="ea-az" id="az" aria-label="Índice de A a Z"></nav>
  `, {
    query: (el) => {
      lastQuery = el.value;
      render();
    },
    level: (el) => {
      lastLevel = el.dataset.level;
      root.querySelectorAll('.ea-dict-chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === lastLevel)));
      el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      render();
      window.scrollTo({ top: 0 });
    },
  });
  render();

  // Índice A–Z: toque numa letra ou arraste o dedo pela coluna
  const az = root.querySelector('#az');
  const jump = (x, y) => {
    const key = document.elementFromPoint(x, y)?.closest?.('.ea-az-key');
    if (!key || key.disabled) return;
    root.querySelector(`#letra-${key.dataset.key}`)?.scrollIntoView({ block: 'start' });
  };
  az.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    az.setPointerCapture(e.pointerId);
    jump(e.clientX, e.clientY);
  });
  az.addEventListener('pointermove', (e) => {
    if (az.hasPointerCapture(e.pointerId)) jump(e.clientX, e.clientY);
  });

  // Volta para o mesmo ponto da lista ao sair de um verbete
  if (!lastQuery && lastScroll) requestAnimationFrame(() => window.scrollTo({ top: lastScroll }));
  root.addEventListener('click', (e) => {
    if (e.target.closest('a.ea-row, a.ea-dict-link')) lastScroll = window.scrollY;
  });
}

// -------------------------------------------------------------
// Tela: verbete
// -------------------------------------------------------------

export async function renderEntry(root, { params, navigate }) {
  const word = await getWord(params[0]);
  if (!word) {
    navigate('#/dicionario');
    return;
  }
  let isFavorite = Boolean(await db.get('favorites', word.id));
  const hasCard = async () => Boolean(await db.get('flashcards', `fc.${word.id}.${CARD_MODE.EN_TO_PT}`));
  let inCards = await hasCard();
  const parts = [...new Set(word.senses.map((s) => POS_PT[s.partOfSpeech] ?? s.partOfSpeech))].join(' · ');

  const html = () => `
    <div class="ea-topbar">
      <a class="ea-back" href="#/dicionario">${icon('back', 22)}Buscar</a>
      <div style="display:flex;gap:4px">
        <button class="ea-icon-btn" data-action="favorite" aria-pressed="${isFavorite}" aria-label="${isFavorite ? 'Remover dos favoritos' : 'Favoritar'}">${icon(isFavorite ? 'bookmarkFill' : 'bookmark', 22)}</button>
        <button class="ea-icon-btn" data-action="addCard" aria-label="Enviar para Flashcards"${inCards ? ' disabled style="opacity:.4"' : ''}>${icon(inCards ? 'check' : 'plus', 22)}</button>
      </div>
    </div>
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px">
      <div style="display:flex;flex-direction:column;gap:4px;min-width:0">
        <h1 class="ea-word-title" lang="en">${esc(word.word)}</h1>
        <span class="ea-ipa">${esc(word.ipa)} · ${esc(word.simplifiedPt)}</span>
      </div>
      <span class="ea-audio" style="padding-bottom:4px">
        ${audioButton(word.word, { label: `Ouvir ${word.word}` })}
        <button class="ea-speed" data-action="rate" aria-label="Velocidade do áudio">${getRate() === 1 ? '1x' : '0.75x'}</button>
      </span>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <span class="ea-badge" style="background:var(--surface-2);color:var(--label)">${esc(parts)}</span>
      ${word.register && word.register !== 'neutral' ? `<span class="ea-badge" style="background:var(--surface-2);color:var(--label)">${esc(word.register === 'formal' ? 'formal' : 'informal')}</span>` : ''}
    </div>
    <div class="ea-list">
      ${word.senses.map((sense) => `
        <div class="ea-row" style="align-items:flex-start;flex-direction:column;gap:8px">
          <div><span class="ea-foot" style="display:block">${esc(POS_PT[sense.partOfSpeech] ?? sense.partOfSpeech)}</span>
          <span class="ea-row-title" style="display:block;font-weight:600">${esc(sense.meaningPt)}</span></div>
          ${sense.examples.map((ex) => `
            <div class="ea-example">
              <div style="flex:1">
                <span class="ea-text" lang="en" style="display:block">${esc(ex.en)}</span>
                <span class="ea-sub" style="display:block">${esc(ex.pt)}</span>
              </div>
              ${audioButton(ex.en, { label: 'Ouvir exemplo', small: true })}
            </div>`).join('')}
        </div>`).join('')}
    </div>
    ${word.expressions?.length ? `
      <div><p class="ea-section-title">Expressões</p>
      <div class="ea-list">${word.expressions.map((ex) => `
        <div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" lang="en">${esc(ex.en)}</span></span><span class="ea-row-detail" style="font-size:.88rem">${esc(ex.pt)}</span></div>`).join('')}
      </div></div>` : ''}
    ${word.falseCognatePt ? `<div class="ea-note" style="background:var(--danger-soft)"><strong style="color:var(--danger)">Falso cognato</strong><p>${esc(word.falseCognatePt)}</p></div>` : ''}
    ${word.usageNotesPt?.length ? `<div class="ea-note"><strong>Erros comuns e notas de uso</strong>${word.usageNotesPt.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
  `;

  const handlers = {
    favorite: async () => {
      if (isFavorite) {
        await db.delete('favorites', word.id);
        isFavorite = false;
        toast('Removida dos favoritos.');
      } else {
        await db.put('favorites', newFavorite({ contentId: word.id, kind: CONTENT_KIND.WORD }));
        isFavorite = true;
        const created = await ensureWordCard(word);
        inCards = true;
        toast(created ? 'Favoritada e enviada aos Flashcards.' : 'Favoritada.');
      }
      mount(root, html(), handlers);
    },
    addCard: async () => {
      const created = await ensureWordCard(word);
      inCards = true;
      toast(created ? 'Enviada aos Flashcards.' : 'Já está nos Flashcards.');
      mount(root, html(), handlers);
    },
    rate: async () => {
      const value = getRate() === 1 ? 0.75 : 1;
      setRate(value);
      await saveSettings({ audioRate: value });
      mount(root, html(), handlers);
    },
  };

  mount(root, html(), handlers);
}
