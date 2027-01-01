// =============================================================
//  main.js — Ponto de entrada do app
//  1) registra o Service Worker (funcionamento offline)
//  2) abre o banco local e carrega a lista de áudios baixados
//  3) desenha a tela certa conforme o endereço (#/trilha, ...)
// =============================================================

import { openDB, getProfile, getSettings, requestPersistentStorage } from './core/db.js';
import { setRate } from './core/tts.js';
import { play, refreshInstalled, stop } from './core/audio.js';
import { toast, hideToast, closeSheet } from './ui.js';
import { renderPath, renderPhase } from './features/path.js';
import { renderLearn } from './features/learn.js';
import { renderGrammarHome, renderGrammarTopic } from './features/grammar.js';
import { renderPhrasesHome, renderPhraseTheme } from './features/phrases.js';
import { renderReadingHome, renderReadingText } from './features/reading.js';
import { renderPlacement, renderLevelHome, renderPlacementReview } from './features/placement.js';
import { renderSlangHome } from './features/slang.js';
import { renderStudyHub } from './features/study.js';
import { renderCardsHome, renderReview, renderPractice, renderDeck } from './features/flashcards.js';
import { renderProfile } from './features/profile.js';
import { renderSpeakHome, renderSpeakSession } from './features/speak.js';
import { offerVoices } from './features/voices.js';

const view = document.getElementById('view');
const tabbar = document.getElementById('tabbar');

/** Rotas: endereço → tela. `full` = tela sem barra de abas. */
import { renderReinforceHome, renderReinforce } from './features/reinforce.js';
const ROUTES = [
  { pattern: /^#\/trilha$/, tab: 'trilha', render: renderPath },
  { pattern: /^#\/fase\/([\w.-]+)$/, tab: 'trilha', render: renderPhase, full: true },
  { pattern: /^#\/estudar$/, tab: 'estudar', render: renderStudyHub }, // v1.19: central dos módulos
  { pattern: /^#\/aprender$/, tab: 'estudar', render: renderStudyHub }, // endereço antigo
  { pattern: /^#\/gramatica$/, tab: 'estudar', render: renderGrammarHome },
  { pattern: /^#\/gramatica\/([\w.-]+)$/, tab: 'estudar', render: renderGrammarTopic, full: true },
  { pattern: /^#\/frases$/, tab: 'estudar', render: renderPhrasesHome },
  { pattern: /^#\/frases\/([\w.-]+)$/, tab: 'estudar', render: renderPhraseTheme, full: true },
  { pattern: /^#\/leitura$/, tab: 'estudar', render: renderReadingHome },
  { pattern: /^#\/leitura\/([\w.-]+)$/, tab: 'estudar', render: renderReadingText, full: true },
  { pattern: /^#\/teste-nivel$/, tab: 'nivel', render: renderPlacement, full: true },
  { pattern: /^#\/nivel$/, tab: 'nivel', render: renderLevelHome },
  { pattern: /^#\/nivel\/teste\/(\d+)$/, tab: 'nivel', render: renderPlacementReview }, // v1.22: gabarito do teste
  { pattern: /^#\/falar$/, tab: 'estudar', render: renderSpeakHome }, // v1.25
  { pattern: /^#\/falar\/([\w.-]+)$/, tab: 'estudar', render: renderSpeakSession, full: true },
  { pattern: /^#\/conversa$/, tab: 'estudar', render: renderStudyHub }, // v1.35: conversa com o John removida; endereço antigo abre Estudar
  { pattern: /^#\/girias$/, tab: 'estudar', render: renderSlangHome },
  { pattern: /^#\/dicionario(\/[\w.-]+)?$/, tab: 'estudar', render: renderStudyHub }, // v1.21: Dicionário removido; endereço antigo abre Estudar
  { pattern: /^#\/flashcards$/, tab: 'flashcards', render: renderCardsHome },
  { pattern: /^#\/flashcards\/revisar(?:\/([\w.-]+))?$/, tab: 'flashcards', render: renderReview, full: true },
  { pattern: /^#\/flashcards\/praticar\/([\w.-]+)$/, tab: 'flashcards', render: renderPractice, full: true },
  { pattern: /^#\/flashcards\/baralho\/([\w.-]+)$/, tab: 'flashcards', render: renderDeck, full: true },
  { pattern: /^#\/reforco$/, tab: 'trilha', render: renderReinforceHome, full: true },
  { pattern: /^#\/reforco\/([^/]+)$/, tab: 'trilha', render: renderReinforce, full: true },
  { pattern: /^#\/perfil$/, tab: 'perfil', render: renderProfile },
];

export function navigate(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function route() {
  const hash = location.hash || '#/trilha';
  const match = ROUTES.map((r) => ({ r, m: hash.match(r.pattern) })).find((x) => x.m);
  if (!match) {
    navigate('#/trilha');
    return;
  }
  const { r, m } = match;
  // Painel aberto (filtros, prévias) fecha ao trocar de tela
  const overlay = document.getElementById('overlay');
  if (overlay && !overlay.hidden && overlay.querySelector('.ea-sheet-info')) closeSheet();

  // Barra de abas: destaca a aba atual e some nas telas internas
  tabbar.hidden = Boolean(r.full);
  view.classList.toggle('is-full', Boolean(r.full));
  for (const tab of tabbar.querySelectorAll('.ea-tab')) {
    const active = tab.dataset.tab === r.tab;
    tab.classList.toggle('is-active', active);
    if (active) {
      tab.setAttribute('aria-current', 'page');
      // v1.18: a barra tem 9 atalhos e rola para o lado no iPhone; mostra sempre o atual
      if (tabbar.scrollWidth > tabbar.clientWidth) {
        const left = Math.max(0, Math.min(tab.offsetLeft - (tabbar.clientWidth - tab.offsetWidth) / 2, tabbar.scrollWidth - tabbar.clientWidth));
        tabbar.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    }
    else tab.removeAttribute('aria-current');
  }

  view.dispatchEvent(new Event('ea:leave')); // a tela anterior encerra o que estava tocando
  stop();
  hideToast(); // o aviso da tela anterior não acompanha a navegação
  view.onkeydown = null;
  try {
    await r.render(view, { params: m.slice(1), navigate });
  } catch (error) {
    console.error(error);
    view.innerHTML = `<div class="ea-empty"><h2 class="ea-h2">Algo deu errado</h2><p class="ea-sub">${String(error.message || error)}</p><a class="ea-btn ea-btn-tinted" href="#/trilha">Voltar para a Trilha</a></div>`;
  }
  window.scrollTo(0, 0);
}

/** Toques em qualquer botão de áudio do app (data-say). Fica fora das telas para valer em todas. */
document.addEventListener('click', (event) => {
  const el = event.target.closest('[data-say]');
  if (!el) return;
  const ok = play(el.dataset.say);
  if (!ok) toast('Este aparelho não tem voz em inglês instalada.');
});

async function start() {
  // v1.35: apaga a chave e a conversa guardadas pelo módulo removido
  try { Object.keys(localStorage).filter((key) => key.startsWith('ea-john-')).forEach((key) => localStorage.removeItem(key)); } catch { /* sem acesso ao armazenamento */ }
  // Service Worker: guarda o app no iPhone para abrir sem internet
  if ('serviceWorker' in navigator) {
    try {
      // Só avisa de atualização se já havia uma versão instalada (não na primeira abertura)
      const hadVersion = Boolean(navigator.serviceWorker.controller);
      await navigator.serviceWorker.register('sw.js');
      let notified = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (notified || !hadVersion) return;
        notified = true;
        toast('App atualizado para a versão nova.');
      });
    } catch (error) {
      console.warn('[sw] não registrado:', error);
    }
  }

  await openDB();
  await getProfile();
  const settings = await getSettings();
  setRate(settings.audioRate);
  await refreshInstalled();
  requestPersistentStorage().catch(() => {});

  window.addEventListener('hashchange', route);
  await route();
  offerVoices();
}

start();
