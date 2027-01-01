// =============================================================
//  reading.js — Leitura: biblioteca de textos curtos
//  Áudio com destaque da frase lida (karaokê), toque em qualquer
//  palavra para tradução e flashcard, glossário, tradução sob
//  demanda e perguntas de interpretação.
// =============================================================

import { db, newContentProgress, newFlashcard, CONTENT_KIND, CARD_MODE } from '../core/db.js';
import { loadJSON, getWords } from '../core/content.js';
import { play, stop } from '../core/audio.js';
import { normalize } from '../core/answers.js';
import { esc, icon, mount, cefrBadge, toast, onLeave } from '../ui.js';
import { runQuiz, mistakesHtml } from './quiz.js';
import { ensureWordCard } from './dictionary.js';
import { saveMistakes } from '../core/mistakes.js';

const getTexts = () => loadJSON('content/reading/texts.json');

// v1.18: filtro por nível (botões no topo) e textos agrupados por nível → bloco
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const LEVEL_PT = { A1: 'Iniciante', A2: 'Básico', B1: 'Intermediário', B2: 'Intermediário superior', C1: 'Avançado', C2: 'Proficiente' };
let readingFilter = 'all'; // lembrado enquanto o app está aberto

export async function renderReadingHome(root) {
  const texts = await getTexts();
  const progress = new Map((await db.getAll('contentProgress')).filter((p) => p.kind === CONTENT_KIND.READING_TEXT).map((p) => [p.contentId, p]));
  const byLevel = Object.fromEntries(LEVELS.map((lv) => [lv, texts.filter((t) => t.cefr === lv)]));
  const read = (list) => list.filter((t) => progress.get(t.id)?.completed).length;

  const card = (t) => {
    const p = progress.get(t.id);
    return `<a class="ea-card ea-card-link" href="#/leitura/${esc(t.id)}">
      <div class="ea-card-row">${cefrBadge(t.cefr)}<span class="ea-meta">${t.readingMinutes} min${p?.completed ? ' · lido' : ''}</span></div>
      <h3 lang="en">${esc(t.titleEn)}</h3>
      <p class="ea-meta">${esc(t.subthemePt ?? t.themePt)} · ${t.wordCount} palavras</p>
      ${p ? `<div class="ea-bar success"><span style="width:${Math.round(p.bestScore * 100)}%"></span></div>` : ''}
    </a>`;
  };

  // Um nível: cabeçalho + blocos em ordem alfabética, textos por título
  const levelSection = (lv) => {
    const list = byLevel[lv];
    if (!list.length) return '';
    const blocks = {};
    for (const t of list) (blocks[t.themePt] ??= []).push(t);
    const names = Object.keys(blocks).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return `<section class="ea-section ea-read-level">
      <div class="ea-read-level-head">${cefrBadge(lv)}<span class="ea-read-level-title">${LEVEL_PT[lv]}</span>
        <span class="ea-meta">${read(list)} de ${list.length} lidos</span></div>
      ${names.map((name) => `<p class="ea-read-block">${esc(name)}</p>
        <div class="ea-read-cards">${blocks[name].sort((a, b) => a.titleEn.localeCompare(b.titleEn)).map(card).join('')}</div>`).join('')}
    </section>`;
  };

  const draw = () => mount(root, `
    <div class="ea-hero" data-art="reading" style="--mod-ink:#8A5A00"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Módulo · Leitura</span><h1 class="ea-large-title">Leitura</h1></div>
    <p class="ea-sub" style="margin-top:-8px">${texts.length} textos com áudio · ${read(texts)} lidos</p>
    <div class="ea-ruler" role="group" aria-label="Filtrar por nível" style="--cols:${1 + LEVELS.filter((lv) => byLevel[lv].length).length}">
      <button class="ea-dict-chip" data-action="level" data-level="all" aria-pressed="${readingFilter === 'all'}"><b>Todos</b><span>${texts.length}</span></button>
      ${LEVELS.filter((lv) => byLevel[lv].length).map((lv) => `<button class="ea-dict-chip" data-action="level" data-level="${lv}" data-cefr="${lv}" aria-pressed="${readingFilter === lv}" aria-label="${lv}: ${byLevel[lv].length} textos"><b>${lv}</b><span>${byLevel[lv].length}</span></button>`).join('')}
    </div>
    ${(readingFilter === 'all' ? LEVELS : [readingFilter]).map(levelSection).join('')}
  `, {
    level: (el) => { readingFilter = el.dataset.level; draw(); window.scrollTo({ top: 0 }); },
  });
  draw();
}

export async function renderReadingText(root, { params, navigate }) {
  const texts = await getTexts();
  const t = texts.find((x) => x.id === params[0]);
  if (!t) return navigate('#/leitura');
  const words = await getWords();
  const glossary = new Map(t.glossary.map((g) => [normalize(g.term), g]));
  const state = { translation: false, playing: false, current: -1, popup: null };
  let timer = null; // pausa entre as frases
  const endPlayback = () => {
    state.playing = false;
    clearTimeout(timer);
  };
  onLeave(root, endPlayback);

  // Cada palavra vira um botão tocável; frases são blocos destacáveis
  const sentenceHtml = (s, i) => {
    const tokens = s.en.split(/(\s+)/).map((part) => {
      if (/^\s+$/.test(part)) return part;
      const m = part.match(/^([^A-Za-z']*)([A-Za-z][A-Za-z'-]*)(.*)$/);
      if (!m) return esc(part);
      return `${esc(m[1])}<button class="ea-tw" data-action="word" data-w="${esc(m[2])}">${esc(m[2])}</button>${esc(m[3])}`;
    }).join('');
    return `<span class="ea-sentence${state.current === i ? ' is-reading' : ''}" data-i="${i}">${tokens}</span>${state.translation ? `<span class="ea-sentence-pt">${esc(s.pt)}</span>` : ' '}`;
  };

  // Busca a palavra tocada: forma exata, depois sem sufixo (-s, -ed, -ing),
  // e por último um phrasal verb que comece com ela (follow → follow up).
  // Expressões idiomáticas ficam de fora dessa última regra: tocar em "the"
  // não pode abrir "the elephant in the room".
  const findWord = (raw) => {
    const w = normalize(raw);
    const stem = w.replace(/(ing|ed|es|s)$/, '');
    return words.find((x) => normalize(x.word) === w)
      || words.find((x) => normalize(x.word) === stem)
      || words.find((x) => x.senses?.[0]?.partOfSpeech === 'phrasal verb' && normalize(x.word).split(' ')[0] === w);
  };

  const popupHtml = () => {
    const p = state.popup;
    if (!p) return '';
    return `<div class="ea-popover" role="dialog" aria-label="Palavra ${esc(p.raw)}">
      <div class="ea-card-row"><span class="ea-text" lang="en" style="font-weight:700;font-size:1.15rem">${esc(p.word ? p.word.word : p.raw)}</span>
        <div style="display:flex;gap:4px"><button class="ea-audio-btn" data-say="${esc(p.word ? p.word.word : p.raw)}" aria-label="Ouvir" style="width:36px;height:36px">${icon('speaker', 18)}</button>
        <button class="ea-icon-btn" data-action="closePopup" aria-label="Fechar">${icon('xmark', 20)}</button></div></div>
      ${p.word ? `<span class="ea-ipa">${esc(p.word.ipa)} · ${esc(p.word.simplifiedPt)}</span><span class="ea-text">${esc(p.word.senses.map((s) => s.meaningPt).join('; '))}</span>`
        : p.gloss ? `<span class="ea-text">${esc(p.gloss.pt)}</span>` : '<span class="ea-sub">Esta palavra ainda não está no dicionário desta versão.</span>'}
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${p.word || p.gloss ? '<button class="ea-btn ea-btn-tinted" data-action="addWord" style="min-height:40px;font-size:.88rem">Enviar aos Flashcards</button>' : ''}
      </div></div>`;
  };

  const draw = () => mount(root, `
    <div class="ea-topbar"><a class="ea-back" href="#/leitura">${icon('back', 22)}Leitura</a>
      <button class="ea-btn ea-btn-plain" data-action="translate" style="min-height:44px">${state.translation ? 'Ocultar tradução' : 'Ver tradução'}</button></div>
    <div style="display:flex;gap:8px;align-items:center">${cefrBadge(t.cefr)}<span class="ea-sub">${esc(t.subthemePt ?? t.themePt)} · ${t.readingMinutes} min</span></div>
    <h1 class="ea-h2" style="font-size:1.65rem" lang="en">${esc(t.titleEn)}</h1>
    <div class="ea-card ea-reading" lang="en">${t.sentences.map(sentenceHtml).join('')}</div>
    <p class="ea-foot">Toque em qualquer palavra para ver a tradução e enviá-la aos Flashcards.</p>
    <section class="ea-section"><p class="ea-section-title">Glossário</p>
      <div class="ea-list">${t.glossary.map((g) => `<div class="ea-row"><span class="ea-row-text"><span class="ea-row-title" lang="en">${esc(g.term)}</span></span><span class="ea-row-detail" style="font-size:.88rem">${esc(g.pt)}</span></div>`).join('')}</div>
    </section>
    <button class="ea-btn ea-btn-filled ea-btn-block" data-action="questions">Responder ${t.questions.length} perguntas</button>
    <div class="ea-player">
      <button class="ea-audio-btn${state.playing ? ' is-playing' : ''}" data-action="toggle" aria-label="${state.playing ? 'Pausar leitura' : 'Ouvir o texto'}">${icon('speaker', 22)}</button>
      <div style="flex:1;display:flex;flex-direction:column;gap:6px"><div class="ea-bar"><span style="width:${state.current < 0 ? 0 : ((state.current + 1) / t.sentences.length) * 100}%"></span></div>
      <span class="ea-foot">${state.current < 0 ? 'Ouvir o texto inteiro' : `Frase ${state.current + 1} de ${t.sentences.length}`}</span></div>
    </div>
    ${popupHtml()}
  `, handlers);

  const highlight = () => {
    root.querySelectorAll('.ea-sentence').forEach((el) => el.classList.toggle('is-reading', Number(el.dataset.i) === state.current));
    const bar = root.querySelector('.ea-player .ea-bar > span');
    if (bar) bar.style.width = `${((state.current + 1) / t.sentences.length) * 100}%`;
    const label = root.querySelector('.ea-player .ea-foot');
    if (label) label.textContent = `Frase ${state.current + 1} de ${t.sentences.length}`;
    root.querySelector(`.ea-sentence[data-i="${state.current}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const playFrom = (i) => {
    if (!state.playing || i >= t.sentences.length) {
      state.playing = false;
      state.current = -1;
      draw();
      return;
    }
    state.current = i;
    highlight();
    play(t.sentences[i].en, { onEnd: () => { if (state.playing) timer = setTimeout(() => playFrom(i + 1), 250); } });
  };

  const handlers = {
    translate: () => { state.translation = !state.translation; draw(); },
    toggle: () => {
      if (state.playing) {
        endPlayback();
        stop();
        draw();
        return;
      }
      state.playing = true;
      draw();
      playFrom(Math.max(0, state.current));
    },
    word: (el) => {
      const raw = el.dataset.w;
      state.popup = { raw, word: findWord(raw), gloss: glossary.get(normalize(raw)) ?? [...glossary.values()].find((g) => normalize(g.term).split(' ').includes(normalize(raw))) };
      draw();
    },
    closePopup: () => { state.popup = null; draw(); },
    addWord: async () => {
      const p = state.popup;
      if (p.word) {
        const created = await ensureWordCard(p.word, 'deck.favorites');
        toast(created ? 'Enviada aos Flashcards.' : 'Já está nos Flashcards.');
      } else if (p.gloss) {
        const card = newFlashcard({ contentId: `${t.id}.${normalize(p.gloss.term)}`, kind: CONTENT_KIND.WORD, mode: CARD_MODE.EN_TO_PT, deckId: 'deck.favorites', front: p.gloss.term, back: p.gloss.pt });
        if (await db.get('flashcards', card.id)) toast('Já está nos Flashcards.');
        else { await db.put('flashcards', card); toast('Enviada aos Flashcards.'); }
      }
      state.popup = null;
      draw();
    },
    questions: async () => {
      endPlayback();
      stop();
      const results = await runQuiz(root, { questions: t.questions, exitHref: `#/leitura/${t.id}`, context: { source: 'reading', ref: `#/leitura/${t.id}` } });
      const correct = results.filter((r) => r.correct).length;
      const score = correct / results.length;
      const saved = (await db.get('contentProgress', t.id)) ?? newContentProgress({ contentId: t.id, kind: CONTENT_KIND.READING_TEXT });
      await db.put('contentProgress', { ...saved, completed: true, bestScore: Math.max(saved.bestScore, score), timesStudied: saved.timesStudied + 1, completedAt: saved.completedAt ?? Date.now() });
      await saveMistakes(results); // v1.14: erros da Leitura também vão para "Meus erros"
      mount(root, `
        <div class="ea-topbar"><a class="ea-back" href="#/leitura">${icon('back', 22)}Leitura</a></div>
        <div class="ea-empty">
          <span class="ea-medal ${score >= 0.8 ? 'gold' : 'silver'}" style="width:88px;height:88px">${icon('text', 40)}</span>
          <h1 class="ea-h2">Texto lido</h1>
          <p class="ea-sub">Você acertou ${correct} de ${results.length}.</p>
        </div>
        ${mistakesHtml(results)}
        <div class="ea-bottom"><a class="ea-btn ea-btn-filled ea-btn-block" href="#/leitura">Outros textos</a>
          <a class="ea-btn ea-btn-plain" href="#/leitura/${esc(t.id)}">Reler o texto</a></div>`);
    },
  };

  draw();
}
