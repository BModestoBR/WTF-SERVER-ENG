// =============================================================
//  slang.js — Gírias, expressões idiomáticas, cultura e abreviações (v1.18)
//  Inglês americano. Cada item: termo com áudio, IPA, pronúncia
//  simplificada, significado, exemplo com áudio e nota de uso.
//  Filtro por categoria (mesmos botões do Dicionário) e busca.
// =============================================================

import { loadJSON } from '../core/content.js';
import { normalize } from '../core/answers.js';
import { esc, icon, mount, audioButton } from '../ui.js';

let slangFilter = 'all'; // lembrado enquanto o app está aberto
let slangQuery = '';

export async function renderSlangHome(root) {
  const data = await loadJSON('content/slang/terms.json');
  const cats = data.categories;
  const catOf = Object.fromEntries(cats.map((c) => [c.id, c]));
  const count = (id) => data.items.filter((x) => x.category === id).length;

  const matches = (x) => {
    if (slangFilter !== 'all' && x.category !== slangFilter) return false;
    if (!slangQuery) return true;
    const q = normalize(slangQuery);
    return normalize(x.term).includes(q) || normalize(x.meaningPt).includes(q);
  };

  const card = (x) => {
    const c = catOf[x.category];
    return `<article class="ea-card ea-slang" id="${esc(x.id)}">
      <div class="ea-card-row">
        <span class="ea-slang-cat" style="color:${c.color}">${icon(c.icon, 14)}${esc(c.title)}</span>
      </div>
      <div class="ea-example"><div style="flex:1">
        <p class="ea-slang-term" lang="en">${esc(x.term)}</p>
        <p class="ea-ipa">${esc(x.ipa)} · <span class="ea-slang-simp">${esc(x.simplifiedPt)}</span></p>
      </div>${audioButton(x.term, { label: `Ouvir ${x.term}` })}</div>
      <p class="ea-text" style="font-weight:600">${esc(x.meaningPt)}</p>
      <div class="ea-example ea-slang-ex"><div style="flex:1">
        <p class="ea-text" lang="en">${esc(x.example.en)}</p>
        <p class="ea-sub" style="margin-top:2px">${esc(x.example.pt)}</p>
      </div>${audioButton(x.example.en, { label: 'Ouvir exemplo', small: true })}</div>
      <p class="ea-foot" style="border-top:.5px solid var(--hairline);padding-top:8px">${esc(x.notePt)}</p>
    </article>`;
  };

  const listHtml = () => {
    const list = data.items.filter(matches);
    const intro = slangFilter !== 'all' ? `<p class="ea-sub ea-slang-intro">${esc(catOf[slangFilter].intro)}</p>` : '';
    return intro + (list.length ? list.map(card).join('') : '<div class="ea-empty"><p class="ea-hud">404 · termo não encontrado</p><p class="ea-sub">Nem o melhor detetive acharia isso aqui. Tente outra palavra.</p></div>');
  };

  mount(root, `
    <div class="ea-hero" data-art="phrases" style="--mod-ink:#6B3FC4"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Módulo · Gírias</span><h1 class="ea-large-title">Gírias e expressões</h1></div>
    <p class="ea-sub" style="margin-top:-8px">${data.items.length} termos do inglês americano, com áudio e pronúncia</p>
    <label class="ea-search"><span aria-hidden="true">${icon('search', 18)}</span>
      <input id="slang-q" type="search" placeholder="Buscar em inglês ou português" value="${esc(slangQuery)}" autocomplete="off" aria-label="Buscar gírias e expressões"></label>
    <div class="ea-tiles" role="group" aria-label="Filtrar por categoria">
      <button class="ea-tile-btn" data-action="cat" data-cat="all" aria-pressed="${slangFilter === 'all'}" style="--t-bg:#EAE4D7;--t-ink:#15203B"><span class="ea-tile-ico">${icon('dict', 20)}</span><span class="ea-tile-txt"><b>Todas</b><span>${data.items.length} termos</span></span></button>
      ${cats.map((c) => `<button class="ea-tile-btn" data-action="cat" data-cat="${c.id}" aria-pressed="${slangFilter === c.id}" style="--t-bg:${c.color}1F;--t-ink:${c.color}"><span class="ea-tile-ico">${icon(c.icon, 20)}</span><span class="ea-tile-txt"><b>${esc(c.title)}</b><span>${count(c.id)} termos</span></span></button>`).join('')}
    </div>
    <div id="slang-list" class="ea-slang-list">${listHtml()}</div>
    <p class="ea-foot" style="text-align:center">IPA: transcrição fonética internacional. A pronúncia simplificada usa sons do português; a sílaba em MAIÚSCULAS é a tônica.</p>
  `, {
    cat: (el) => {
      slangFilter = el.dataset.cat;
      root.querySelectorAll('[data-action="cat"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === slangFilter)));
      root.querySelector('#slang-list').innerHTML = listHtml();
    },
  });

  // Busca sem redesenhar a tela inteira (o teclado não fecha)
  const input = root.querySelector('#slang-q');
  input.addEventListener('input', () => {
    slangQuery = input.value;
    root.querySelector('#slang-list').innerHTML = listHtml();
  });
}
