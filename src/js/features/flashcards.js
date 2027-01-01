// =============================================================
//  flashcards.js — Flashcards com repetição espaçada (FSRS)
//  - Baralhos automáticos: cada unidade da Trilha ganha um baralho
//    com as palavras das fases que você já aprovou.
//  - Baralhos prontos de frases (um por tema), adicionados com 1 toque.
//  - Palavras favoritas (de versões antigas) e Meus erros.
//  - Tela do baralho: lista dos cartões, revisar os que vencem hoje
//    ou praticar todos (a prática não mexe na agenda).
// =============================================================

import { db, newFlashcard, newReviewLog, getSettings, saveSettings, isMastered, CARD_MODE, CARD_STATE, CONTENT_KIND } from '../core/db.js';
import { getWords, getUnits, loadJSON } from '../core/content.js';
import { schedule, previewIntervals } from '../core/fsrs.js';
import { esc, icon, mount, audioButton, toast, shuffle, plural } from '../ui.js';

const SESSION_LIMIT = 30;
const LEARN_AHEAD = 20 * 60 * 1000; // cartões em aprendizagem voltam na mesma sessão
const DAY = 24 * 60 * 60 * 1000;

const dueCards = (cards, now = Date.now()) => cards.filter((c) => c.due <= now).sort((a, b) => a.due - b.due);
const getThemes = () => loadJSON('content/phrases/themes.json');

/** Nome, ícone e cor de cada baralho. */
function deckInfo(id, units, themes) {
  if (id === 'deck.favorites') return { title: 'Palavras favoritas', sub: 'Palavras que você marcou', icon: 'bookmark', color: '#B07A00', removable: false };
  if (id === 'deck.placement') return { title: 'Erros do teste de nível', sub: 'Questões que você errou no teste', icon: 'target', color: '#6B3FC4', removable: true };
  if (id === 'deck.mistakes') return { title: 'Meus erros', sub: 'Questões que você errou', icon: 'xmark', color: 'var(--danger)', removable: false };
  if (id === 'deck.b1-meetings') return { title: 'B1 · Reuniões e prazos', sub: 'Baralho inicial', icon: 'cards', color: 'var(--accent)', removable: true };
  if (id.startsWith('deck.unit.')) {
    const unit = units.find((u) => u.id === id.slice(10));
    return { title: unit ? `${unit.cefr} · ${unit.titlePt}` : 'Unidade da Trilha', sub: 'Trilha · palavras das fases aprovadas', icon: 'map', color: 'var(--accent)', removable: false };
  }
  if (id.startsWith('deck.ph.')) {
    const theme = themes.find((t) => t.id === id.slice(5)); // 'deck.ph.airport' → 'ph.airport'
    return { title: `Frases · ${theme?.titlePt ?? 'tema'}`, sub: 'Frases prontas para usar', icon: 'wave', color: '#6B3FC4', removable: true };
  }
  return { title: id, sub: '', icon: 'cards', color: 'var(--accent)', removable: true };
}

/** Cartão de palavra (EN → PT). */
function wordCard(word, deckId) {
  return newFlashcard({
    contentId: word.id, kind: CONTENT_KIND.WORD, mode: CARD_MODE.EN_TO_PT, deckId,
    front: word.word, back: word.senses.map((s) => s.meaningPt).join('; '),
    extra: { ipa: word.ipa, simplified: word.simplifiedPt, example: word.senses[0].examples[0] },
  });
}

/** Cartão de frase (EN → PT). */
function phraseCard(phrase, deckId) {
  return newFlashcard({
    contentId: phrase.id, kind: CONTENT_KIND.PHRASE, mode: CARD_MODE.EN_TO_PT, deckId,
    front: phrase.en, back: phrase.translationPt, extra: { note: phrase.notePt ?? '' },
  });
}

/**
 * Baralhos da Trilha: as palavras de cada fase aprovada viram cartões
 * no baralho da unidade. Não mexe em cartões que já existem.
 */
export async function syncTrailDecks() {
  const [units, words, progress, cards] = await Promise.all([getUnits(), getWords(), db.getAll('phaseProgress'), db.getAll('flashcards')]);
  const passed = new Set(progress.filter((p) => p.passed).map((p) => p.phaseId ?? p.id));
  const have = new Set(cards.map((c) => c.id));
  const byId = new Map(words.map((w) => [w.id, w]));
  let added = 0;
  for (const unit of units) {
    for (const phase of unit.phases) {
      if (!passed.has(phase.id)) continue;
      for (const wid of phase.words) {
        const word = byId.get(wid);
        if (!word) continue;
        const card = wordCard(word, `deck.unit.${unit.id}`);
        if (have.has(card.id)) continue;
        await db.put('flashcards', card);
        have.add(card.id);
        added += 1;
      }
    }
  }
  return added;
}

/** Situação de um cartão, em texto. */
function statusOf(card, now = Date.now()) {
  if (card.state === CARD_STATE.NEW) return ['Novo', 'var(--accent)'];
  if (isMastered(card)) return ['Dominado', 'var(--success)'];
  if (card.due <= now) return ['Vence hoje', 'var(--danger)'];
  const days = Math.max(1, Math.round((card.due - now) / DAY));
  return [`Em ${days} ${days === 1 ? 'dia' : 'dias'}`, 'var(--label-secondary)'];
}

// -------------------------------------------------------------
// Tela: início dos Flashcards
// -------------------------------------------------------------

export async function renderCardsHome(root, { navigate }) {
  await syncTrailDecks();
  const [cards, settings, units, themes] = await Promise.all([db.getAll('flashcards'), getSettings(), getUnits(), getThemes()]);
  const now = Date.now();
  const due = dueCards(cards, now);
  const mastered = cards.filter(isMastered).length;

  const byDeck = new Map();
  for (const card of cards) {
    const d = byDeck.get(card.deckId) ?? { total: 0, due: 0, mastered: 0 };
    d.total += 1;
    if (card.due <= now) d.due += 1;
    if (isMastered(card)) d.mastered += 1;
    byDeck.set(card.deckId, d);
  }
  // Ordem: Meus erros, Favoritas, Trilha (ordem das unidades), Frases
  const rank = (id) => (id === 'deck.mistakes' ? 0 : id === 'deck.placement' ? 0.5 : id === 'deck.favorites' ? 1 : id.startsWith('deck.unit.') ? 2 + units.findIndex((u) => `deck.unit.${u.id}` === id) / 1000 : 3);
  const decks = [...byDeck.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const missingThemes = themes.filter((t) => !byDeck.has(`deck.${t.id}`));

  const deckRow = (id) => {
    const info = deckInfo(id, units, themes);
    const d = byDeck.get(id);
    return `<a class="ea-row" href="#/flashcards/baralho/${esc(id)}">
      <span class="ea-row-icon" style="background:${info.color}">${icon(info.icon, 18)}</span>
      <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(info.title)}</span>
        <span class="ea-row-sub" style="display:block">${plural(d.total, 'cartão', 'cartões')} · ${plural(d.mastered, 'dominado', 'dominados')}</span></span>
      ${d.due ? `<span class="ea-due-pill">${d.due} hoje</span>` : `<span class="ea-row-detail">${icon('check', 18)}</span>`}
      <span class="ea-chev">${icon('chevron', 16)}</span>
    </a>`;
  };

  mount(root, `
    <div class="ea-hero" data-art="cards"><span class="ea-hud">Treino diário</span><div class="ea-nav"><h1 class="ea-large-title">Revisar</h1></div></div>
    <div class="ea-card" style="align-items:center;text-align:center;gap:6px;padding:22px 16px">
      <span class="ea-stat">${due.length}</span>
      <span class="ea-sub">${due.length === 1 ? 'cartão para revisar hoje' : 'cartões para revisar hoje'}</span>
      <span class="ea-foot">${plural(cards.length, 'cartão', 'cartões')} no total · ${plural(mastered, 'dominado', 'dominados')}</span>
      <button class="ea-btn ea-btn-filled ea-btn-block" data-action="review" style="margin-top:10px"${due.length ? '' : ' disabled'}>${due.length ? `Revisar agora (${Math.min(due.length, SESSION_LIMIT)})` : 'Tudo em dia por hoje'}</button>
    </div>
    <div>
      <p class="ea-section-title">Como estudar</p>
      <div class="ea-seg" role="group" aria-label="Modo de estudo">
        <button data-action="mode" data-mode="${CARD_MODE.EN_TO_PT}" aria-pressed="${settings.cardMode === CARD_MODE.EN_TO_PT}">EN → PT</button>
        <button data-action="mode" data-mode="${CARD_MODE.PT_TO_EN}" aria-pressed="${settings.cardMode === CARD_MODE.PT_TO_EN}">PT → EN</button>
        <button data-action="mode" data-mode="${CARD_MODE.AUDIO_TO_MEANING}" aria-pressed="${settings.cardMode === CARD_MODE.AUDIO_TO_MEANING}">Áudio</button>
      </div>
      <p class="ea-foot" style="margin:6px 4px 0">${{ [CARD_MODE.EN_TO_PT]: 'Você vê o inglês e lembra o significado.', [CARD_MODE.PT_TO_EN]: 'Você vê o português e diz em inglês.', [CARD_MODE.AUDIO_TO_MEANING]: 'Você só ouve e lembra o significado.' }[settings.cardMode] ?? ''}</p>
    </div>
    <div>
      <p class="ea-section-title">Seus baralhos</p>
      ${decks.length ? `<div class="ea-list">${decks.map(deckRow).join('')}</div>` : `
        <div class="ea-card" style="gap:6px">
          <span class="ea-text" style="font-weight:700">Seus baralhos aparecem aqui sozinhos</span>
          <span class="ea-sub">• Ao aprovar uma fase da Trilha, as palavras dela viram cartões.</span>
          <span class="ea-sub">• Questões que você erra entram em "Meus erros".</span>
          <span class="ea-sub">• Ou adicione um baralho pronto de frases logo abaixo.</span>
        </div>`}
    </div>
    ${missingThemes.length ? `
      <div>
        <p class="ea-section-title">Baralhos prontos de frases</p>
        <div class="ea-list">${missingThemes.map((t) => `
          <div class="ea-row">
            <span class="ea-row-icon" style="background:#6B3FC4">${icon('wave', 18)}</span>
            <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(t.titlePt)}</span><span class="ea-row-sub" style="display:block">${plural(t.phrases.length, 'frase', 'frases')}</span></span>
            <button class="ea-btn ea-btn-tinted ea-btn-sm" data-action="addTheme" data-theme="${esc(t.id)}">${icon('plus', 16)}Adicionar</button>
          </div>`).join('')}
        </div>
      </div>` : ''}
  `, {
    review: () => navigate('#/flashcards/revisar'),
    mode: async (el) => {
      await saveSettings({ cardMode: el.dataset.mode });
      renderCardsHome(root, { navigate });
    },
    addTheme: async (el) => {
      const theme = themes.find((t) => t.id === el.dataset.theme);
      let added = 0;
      for (const phrase of theme.phrases) {
        const card = phraseCard(phrase, `deck.${theme.id}`);
        if (await db.get('flashcards', card.id)) continue;
        await db.put('flashcards', card);
        added += 1;
      }
      toast(`${plural(added, 'cartão adicionado', 'cartões adicionados')} em "${theme.titlePt}".`);
      renderCardsHome(root, { navigate });
    },
  });
}

// -------------------------------------------------------------
// Tela: um baralho (lista de cartões + revisar/praticar)
// -------------------------------------------------------------

export async function renderDeck(root, { params, navigate }) {
  const deckId = params[0];
  const [all, units, themes] = await Promise.all([db.getAll('flashcards'), getUnits(), getThemes()]);
  const cards = all.filter((c) => c.deckId === deckId).sort((a, b) => a.front.localeCompare(b.front, 'en', { sensitivity: 'base' }));
  if (!cards.length) {
    navigate('#/flashcards');
    return;
  }
  const info = deckInfo(deckId, units, themes);
  const now = Date.now();
  const due = cards.filter((c) => c.due <= now).length;
  const mastered = cards.filter(isMastered).length;
  let confirmRemove = false;

  const html = () => `
    <div class="ea-topbar"><a class="ea-back" href="#/flashcards">${icon('back', 22)}Flashcards</a></div>
    <div style="display:flex;align-items:center;gap:12px">
      <span class="ea-row-icon" style="background:${info.color};width:44px;height:44px;border-radius:12px">${icon(info.icon, 22)}</span>
      <div><h1 class="ea-h2" style="margin:0">${esc(info.title)}</h1><p class="ea-sub" style="margin:2px 0 0">${esc(info.sub)}</p></div>
    </div>
    <div class="ea-grid3">
      <div class="ea-tile"><span class="ea-stat">${cards.length}</span><span class="ea-sub">${cards.length === 1 ? 'cartão' : 'cartões'}</span></div>
      <div class="ea-tile"><span class="ea-stat">${due}</span><span class="ea-sub">vencem hoje</span></div>
      <div class="ea-tile"><span class="ea-stat">${mastered}</span><span class="ea-sub">${mastered === 1 ? 'dominado' : 'dominados'}</span></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px">
      ${due ? `<a class="ea-btn ea-btn-filled ea-btn-block" href="#/flashcards/revisar/${esc(deckId)}">Revisar os de hoje (${Math.min(due, SESSION_LIMIT)})</a>` : ''}
      <a class="ea-btn ${due ? 'ea-btn-tinted' : 'ea-btn-filled'} ea-btn-block" href="#/flashcards/praticar/${esc(deckId)}">Praticar todos</a>
      <p class="ea-foot" style="margin:0;text-align:center">Na prática livre você treina à vontade, sem mudar as datas das próximas revisões.</p>
    </div>
    <div>
      <p class="ea-section-title">Cartões</p>
      <div class="ea-list">${cards.map((c) => {
        const [label, color] = statusOf(c, now);
        return `<div class="ea-row" style="align-items:center">
          <span class="ea-row-text">
            <span class="ea-row-title" lang="en" style="display:block">${esc(c.front)}</span>
            <span class="ea-row-sub" style="display:block">${esc(c.back)}</span>
          </span>
          <span class="ea-card-status" style="color:${color}">${label}</span>
          ${c.kind === CONTENT_KIND.QUESTION ? '' : audioButton(c.front, { label: 'Ouvir', small: true })}
        </div>`;
      }).join('')}</div>
    </div>
    ${info.removable ? `<button class="ea-btn ea-btn-plain ea-btn-block" data-action="remove" style="color:var(--danger)">${confirmRemove ? 'Toque de novo para remover o baralho' : 'Remover baralho'}</button>` : ''}
  `;
  const handlers = {
    remove: async () => {
      if (!confirmRemove) {
        confirmRemove = true;
        mount(root, html(), handlers);
        return;
      }
      for (const c of cards) await db.delete('flashcards', c.id);
      toast('Baralho removido.');
      navigate('#/flashcards');
    },
  };
  mount(root, html(), handlers);
}

// -------------------------------------------------------------
// Tela: sessão de revisão
// -------------------------------------------------------------

/** Frente e verso conforme o modo escolhido. */
function faces(card, mode) {
  const extra = card.extra ?? {};
  const isWord = card.kind === 'word' || card.kind === 'phrase';
  const isPhrase = card.kind === 'phrase';
  const ipa = extra.ipa ? `<div class="ipa">${esc(extra.ipa)} · ${esc(extra.simplified ?? '')}</div>` : '';
  const example = extra.example ? `<span class="ea-sub" lang="en">"${esc(extra.example.en)}"</span><span class="ea-foot">${esc(extra.example.pt)}</span>` : '';
  const note = extra.note ? `<span class="ea-foot">${esc(extra.note)}</span>` : '';
  const size = isPhrase ? ' style="font-size:1.35rem;line-height:1.3"' : '';
  if (!isWord) {
    return {
      front: `<span class="ea-badge" style="background:var(--danger-soft);color:var(--danger)">Meus erros</span><div class="word" lang="en" style="font-size:1.3rem;line-height:1.3">${esc(card.front)}</div><div class="hint">Toque para ver a resposta</div>`,
      back: `<div class="meaning" lang="en">${esc(card.back)}</div>${note}`,
    };
  }
  if (mode === CARD_MODE.PT_TO_EN) {
    return {
      front: `<span class="ea-badge">PT → EN</span><div class="word" style="font-size:1.5rem">${esc(card.back)}</div><div class="hint">Como se diz em inglês?</div>`,
      back: `<div class="word" lang="en"${size}>${esc(card.front)}</div>${ipa}${audioButton(card.front, { label: 'Ouvir' })}${example}${note}`,
    };
  }
  if (mode === CARD_MODE.AUDIO_TO_MEANING) {
    return {
      front: `<span class="ea-badge">Áudio</span>${audioButton(card.front, { label: 'Ouvir a palavra' })}<div class="hint">Ouça e lembre o significado</div>`,
      back: `<div class="word" lang="en"${size}>${esc(card.front)}</div>${ipa}<div class="meaning">${esc(card.back)}</div>${example}${note}`,
    };
  }
  return {
    front: `<span class="ea-badge">EN → PT</span><div class="word" lang="en"${size}>${esc(card.front)}</div>${ipa}${audioButton(card.front, { label: 'Ouvir' })}<div class="hint">Toque para virar</div>`,
    back: `<div class="word" lang="en" style="font-size:1.3rem">${esc(card.front)}</div><div class="meaning">${esc(card.back)}</div>${example}${note}`,
  };
}

/** Revisão (agenda FSRS). Com baralho: só os cartões dele. */
export async function renderReview(root, ctx) {
  return session(root, ctx, false);
}

/** Prática livre de um baralho: todos os cartões, sem mexer na agenda. */
export async function renderPractice(root, ctx) {
  return session(root, ctx, true);
}

async function session(root, { params = [], navigate }, practice) {
  const settings = await getSettings();
  const deckId = params[0] ?? null;
  const all = (await db.getAll('flashcards')).filter((c) => !deckId || c.deckId === deckId);
  const queue = practice ? shuffle(all).slice(0, SESSION_LIMIT) : dueCards(all).slice(0, SESSION_LIMIT);
  const backHref = deckId ? `#/flashcards/baralho/${deckId}` : '#/flashcards';
  if (!queue.length) {
    navigate(backHref);
    return;
  }
  const state = { queue, flipped: false, done: 0, again: 0, total: queue.length };

  const html = () => {
    const card = state.queue[0];
    if (!card) {
      return `
        <div class="ea-empty" style="padding-top:20vh">
          <span class="ea-medal gold" style="width:88px;height:88px">${icon('check', 40)}</span>
          <h1 class="ea-h2">${practice ? 'Prática concluída' : 'Revisão concluída'}</h1>
          <p class="ea-sub">${state.done} ${state.done === 1 ? 'resposta' : 'respostas'}</p>
        </div>
        <div class="ea-bottom"><a class="ea-btn ea-btn-filled ea-btn-block" href="${backHref}">Voltar</a></div>`;
    }
    const f = faces(card, settings.cardMode);
    const labels = previewIntervals(card);
    return `
      <div class="ea-progress-top">
        <a class="ea-back" href="${backHref}" aria-label="Sair">${icon('xmark', 22)}</a>
        <div class="ea-bar success"><span style="width:${(state.done / (state.done + state.queue.length)) * 100}%"></span></div>
        <span class="ea-foot">${state.queue.length} restantes</span>
      </div>
      <div class="ea-flip${state.flipped ? ' is-flipped' : ''}" data-action="flip" role="button" tabindex="0" aria-label="${state.flipped ? 'Verso do cartão' : 'Virar cartão'}">
        <div class="ea-flip-inner">
          <div class="ea-face front ea-flash" aria-hidden="${state.flipped}">${f.front}</div>
          <div class="ea-face back ea-flash" aria-hidden="${!state.flipped}">${f.back}</div>
        </div>
      </div>
      <div class="ea-bottom">
        ${state.flipped && practice ? `
          <div class="ea-rate ea-rate-2">
            <button class="again" data-action="grade" data-grade="1">Errei<small>vê de novo</small></button>
            <button class="easy" data-action="grade" data-grade="3">Acertei<small>próximo</small></button>
          </div>` : state.flipped ? `
          <div class="ea-rate">
            <button class="again" data-action="grade" data-grade="1">Errei<small>${labels[1]}</small></button>
            <button class="hard" data-action="grade" data-grade="2">Difícil<small>${labels[2]}</small></button>
            <button class="good" data-action="grade" data-grade="3">Bom<small>${labels[3]}</small></button>
            <button class="easy" data-action="grade" data-grade="4">Fácil<small>${labels[4]}</small></button>
          </div>` : `<button class="ea-btn ea-btn-tinted ea-btn-block" data-action="flip">Mostrar resposta</button>`}
      </div>`;
  };

  const handlers = {
    flip: () => {
      if (state.flipped) return;
      state.flipped = true;
      mount(root, html(), handlers);
    },
    grade: async (el) => {
      const grade = Number(el.dataset.grade);
      const card = state.queue.shift();
      state.done += 1;
      if (grade === 1) state.again += 1;
      if (practice) {
        // Prática livre: errou, o cartão volta no fim da fila; a agenda não muda
        if (grade === 1) state.queue.push(card);
      } else {
        const { card: updated, scheduledDays, elapsedDays } = schedule(card, grade);
        await db.put('flashcards', updated);
        await db.put('reviewLogs', newReviewLog({ cardId: card.id, rating: grade, elapsedDays, scheduledDays }));
        // Cartões que voltam em poucos minutos reaparecem nesta mesma sessão
        if (updated.due - Date.now() <= LEARN_AHEAD) state.queue.push(updated);
      }
      state.flipped = false;
      mount(root, html(), handlers);
    },
  };

  // Barra de espaço/Enter vira o cartão (teclado externo / acessibilidade)
  root.onkeydown = (event) => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('.ea-flip')) {
      event.preventDefault();
      handlers.flip();
    }
  };

  mount(root, html(), handlers);
}

// Usado pelos testes
export const _internal = { faces, shuffle };
