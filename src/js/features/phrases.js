// =============================================================
//  phrases.js — Frases Essenciais por tema (ordem alfabética)
//  Cada frase: inglês, tradução natural, nível, variações
//  formal/informal com áudio e nota quando há algo a explicar.
//  Modo "ouvir e repetir": toca as frases em sequência com pausa.
// =============================================================

import { db, newFavorite, newContentProgress, CONTENT_KIND, CEFR } from '../core/db.js';
import { loadJSON } from '../core/content.js';
import { play, stop } from '../core/audio.js';
import { esc, icon, mount, audioButton, cefrBadge, toast, openSheet, onLeave } from '../ui.js';

let blockFilter = 'all'; // v1.18: filtro por bloco na tela inicial das Frases

const getThemes = () => loadJSON('content/phrases/themes.json');
const REPEAT_PAUSE = 2500; // tempo para você repetir em voz alta
let filter = 'all';

async function progressMaps() {
  const [progress, favorites] = await Promise.all([db.getAll('contentProgress'), db.getAll('favorites')]);
  return {
    known: new Set(progress.filter((p) => p.kind === CONTENT_KIND.PHRASE && p.completed).map((p) => p.contentId)),
    themesDone: new Set(progress.filter((p) => p.kind === CONTENT_KIND.PHRASE_THEME && p.completed).map((p) => p.contentId)),
    favs: new Set(favorites.filter((f) => f.kind === CONTENT_KIND.PHRASE).map((f) => f.contentId)),
  };
}

// Blocos de temas: o usuário acha o assunto pelo contexto (dia a dia, trabalho, viagem)
const BLOCKS = [
  { id: 'daily', title: 'Dia a dia e conversas', chip: 'Dia a dia', icon: 'chat', color: '#137A52' },
  { id: 'work', title: 'Trabalho e carreira', chip: 'Trabalho', icon: 'briefcase', color: '#2348D8' },
  { id: 'travel', title: 'Viagem e serviços', chip: 'Viagem', icon: 'plane', color: '#B8402A' },
  // v1.16: estratégias para ganhar tempo antes de responder e contornar lacunas na fala
  { id: 'fluency', title: 'Fluência e estratégias de fala', chip: 'Fluência', icon: 'target', color: '#6B3FC4' },
];

export async function renderPhrasesHome(root) {
  const themes = (await getThemes()).slice().sort((a, b) => a.titlePt.localeCompare(b.titlePt, 'pt-BR'));
  const { known, themesDone, favs } = await progressMaps();
  const total = themes.reduce((s, t) => s + t.phrases.length, 0);
  const themeRow = (t, block) => {
    const k = t.phrases.filter((p) => known.has(p.id)).length;
    const done = themesDone.has(t.id);
    return `<a class="ea-row" href="#/frases/${esc(t.id)}">
      <span class="ea-row-icon" style="background:${done ? 'var(--success)' : block.color}">${icon(done ? 'check' : block.icon, 18)}</span>
      <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(t.titlePt)}</span>
      <span class="ea-theme-meta"><span class="ea-row-sub">${k} de ${t.phrases.length} dominadas</span><span class="ea-theme-pct">${k > 0 && Math.round((k / t.phrases.length) * 100) === 0 ? '<1' : Math.round((k / t.phrases.length) * 100)}%</span></span>
      <span class="ea-bar success" style="display:block;margin-top:6px;height:6px"><span style="width:${(k / t.phrases.length) * 100}%"></span></span></span>
      <span class="ea-chev">${icon('chevron', 16)}</span></a>`;
  };
  const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
  const pctTxt = (n, d) => (n > 0 && pct(n, d) === 0 ? '<1' : String(pct(n, d))); // 1 de 1.276 não aparece como 0%
  const blockOf = (t) => t.block ?? 'daily';
  const blockStats = (id) => {
    const list = themes.filter((t) => id === 'all' || blockOf(t) === id);
    const n = list.reduce((s, t) => s + t.phrases.length, 0);
    return { n, k: list.reduce((s, t) => s + t.phrases.filter((p) => known.has(p.id)).length, 0) };
  };
  const cur = blockStats(blockFilter);
  const curBlock = BLOCKS.find((b) => b.id === blockFilter);
  const draw = () => mount(root, `
    <div class="ea-hero" data-art="phrases" style="--mod-ink:#B8402A"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Módulo · Frases</span><h1 class="ea-large-title">Frases essenciais</h1></div>
    <div class="ea-card ea-progress-card">
      <div class="ea-progress-card-head">
        <span class="ea-progress-card-label">${curBlock ? esc(curBlock.title) : 'Seu progresso'}</span>
        <span class="ea-progress-card-pct">${pctTxt(cur.k, cur.n)}%</span>
      </div>
      <div class="ea-bar ea-bar-lg success" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(cur.k, cur.n)}" aria-label="Frases dominadas"><span style="width:${pct(cur.k, cur.n)}%"></span></div>
      <span class="ea-meta">${cur.k} de ${cur.n} frases dominadas${blockFilter === 'all' ? ` · ${favs.size} favoritas` : ''}</span>
    </div>
    <div class="ea-filter-row">
      <button class="ea-filter-btn" data-action="filters" aria-haspopup="dialog">${icon('filter', 18)}<span>Filtrar · <b>${esc(curBlock ? (curBlock.chip ?? curBlock.title) : 'Todos os blocos')}</b></span></button>
      ${blockFilter !== 'all' ? `<button class="ea-filter-clear" data-action="block" data-block="all" aria-label="Limpar filtro">${icon('xmark', 18)}</button>` : ''}
    </div>
    ${favs.size && blockFilter === 'all' ? `<a class="ea-card ea-card-link" href="#/frases/favoritas"><div class="ea-card-row"><span class="ea-text" style="font-weight:600">${icon('heart', 18)} Minhas favoritas</span>${icon('chevron', 18)}</div></a>` : ''}
    ${BLOCKS.filter((b) => blockFilter === 'all' || b.id === blockFilter).map((block) => {
      const list = themes.filter((t) => (t.block ?? 'daily') === block.id);
      if (!list.length) return '';
      const st = blockStats(block.id);
      return `<section class="ea-section">
        <p class="ea-section-title" style="display:flex;align-items:center;gap:6px;color:${block.color}">${icon(block.icon, 16)}${esc(block.title)}<span class="ea-section-pct">${pctTxt(st.k, st.n)}%</span></p>
        <div class="ea-list">${list.map((t) => themeRow(t, block)).join('')}</div>
      </section>`;
    }).join('')}
  `, {
    block: (el) => { blockFilter = el.dataset.block; renderPhrasesHome(root); },
    // Painel de filtros (v1.19): lista completa, sem rolar para o lado
    filters: () => {
      const avail = BLOCKS.filter((b) => themes.some((t) => blockOf(t) === b.id));
      const total = themes.reduce((n, t) => n + t.phrases.length, 0);
      const opt = (id, title, color, n) => `<button class="ea-sheet-opt" data-sheet="pick" data-block="${id}" aria-pressed="${blockFilter === id}"><span class="ea-sheet-dot" style="background:${color}"></span><span class="ea-sheet-opt-title">${esc(title)}</span><span class="ea-sheet-opt-meta">${n} frases</span><span class="ea-radio" aria-hidden="true"></span></button>`;
      openSheet(`
        <div class="ea-sheet-head"><h2 class="ea-h2">Filtrar frases</h2><button class="ea-btn ea-btn-plain" data-close>Fechar</button></div>
        <p class="ea-hud">Bloco</p>
        <div class="ea-sheet-opts">
          ${opt('all', 'Todos os blocos', '#15203B', total)}
          ${avail.map((b) => opt(b.id, b.title, b.color, themes.filter((t) => blockOf(t) === b.id).reduce((n, t) => n + t.phrases.length, 0))).join('')}
        </div>`, { pick: (el, close) => { blockFilter = el.dataset.block; close(); renderPhrasesHome(root); } });
    },
  });
  draw();
}

export async function renderPhraseTheme(root, { params, navigate }) {
  const themes = await getThemes();
  const isFavs = params[0] === 'favoritas';
  const theme = isFavs ? null : themes.find((t) => t.id === params[0]);
  if (!isFavs && !theme) return navigate('#/frases');
  let maps = await progressMaps();
  const allPhrases = themes.flatMap((t) => t.phrases.map((p) => ({ ...p, themeId: t.id })));
  const source = isFavs ? allPhrases.filter((p) => maps.favs.has(p.id)) : theme.phrases.map((p) => ({ ...p, themeId: theme.id }));
  const levels = CEFR.filter((lv) => source.some((p) => p.cefr === lv));
  // Temas do mesmo bloco, para navegar sem voltar à lista
  const siblings = isFavs ? [] : themes.filter((t) => (t.block ?? 'daily') === (theme.block ?? 'daily')).sort((a, b) => a.titlePt.localeCompare(b.titlePt, 'pt-BR'));
  const themeBlock = isFavs ? null : BLOCKS.find((b) => b.id === (theme.block ?? 'daily'));
  let playing = null; // sequência em andamento; cada uma tem a sua, para uma antiga nunca continuar
  const endLoop = () => {
    clearTimeout(playing?.timer);
    playing = null;
  };
  onLeave(root, endLoop);

  const visible = () => source.filter((p) => (filter === 'all' ? true : filter === 'fav' ? maps.favs.has(p.id) : p.cefr === filter));

  const draw = () => {
    const list = visible();
    mount(root, `
      <div class="ea-topbar"><a class="ea-back" href="#/frases">${icon('back', 22)}Frases</a>
        <button class="ea-btn ea-btn-tinted" data-action="loop" style="min-height:36px;padding:0 14px;font-size:.88rem">${playing ? 'Parar' : 'Ouvir e repetir'}</button></div>
      ${siblings.length > 1 ? `<button class="ea-filter-btn ea-theme-nav" data-action="themes" aria-haspopup="dialog">${icon('list', 18)}<span>Temas · <b>${esc(themeBlock?.chip ?? 'Frases')}</b></span><span class="ea-filter-count">${siblings.findIndex((t) => t.id === theme.id) + 1} de ${siblings.length}</span></button>` : ''}
      <h1 class="ea-h2" style="font-size:1.65rem">${esc(isFavs ? 'Minhas favoritas' : theme.titlePt)}</h1>
      ${isFavs ? '' : (() => { const k = source.filter((p) => maps.known.has(p.id)).length; const v = Math.round((k / source.length) * 100); return `<div class="ea-theme-progress"><div class="ea-bar success" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}" aria-label="Progresso do tema"><span style="width:${v}%"></span></div><span class="ea-theme-pct">${v}%</span></div><p class="ea-meta" style="margin-top:-6px">${k} de ${source.length} frases dominadas</p>`; })()}
      <div class="ea-seg" role="group" aria-label="Filtro">
        <button data-action="filter" data-f="all" aria-pressed="${filter === 'all'}">Todas</button>
        ${levels.map((lv) => `<button data-action="filter" data-f="${lv}" aria-pressed="${filter === lv}">${lv}</button>`).join('')}
        ${isFavs ? '' : `<button data-action="filter" data-f="fav" aria-pressed="${filter === 'fav'}">Favoritas</button>`}
      </div>
      ${list.length ? list.map((p, i) => `
        <article class="ea-card ea-phrase" id="ph-${i}">
          <div class="ea-card-row">${cefrBadge(p.cefr)}
            <div style="display:flex;gap:2px">
              <button class="ea-icon-btn" data-action="fav" data-id="${esc(p.id)}" aria-pressed="${maps.favs.has(p.id)}" aria-label="${maps.favs.has(p.id) ? 'Remover dos favoritos' : 'Favoritar'}">${icon('heart', 20)}</button>
              <button class="ea-icon-btn" data-action="known" data-id="${esc(p.id)}" aria-pressed="${maps.known.has(p.id)}" aria-label="${maps.known.has(p.id) ? 'Desmarcar como dominada' : 'Marcar como dominada'}" style="${maps.known.has(p.id) ? 'color:var(--success)' : ''}">${icon('check', 20)}</button>
            </div>
          </div>
          <div class="ea-example"><div style="flex:1"><p class="ea-text" lang="en" style="font-weight:600;font-size:1.06rem">${esc(p.en)}</p>
            <p class="ea-sub" style="margin-top:2px">${esc(p.translationPt)}</p></div>${audioButton(p.en, { label: 'Ouvir frase' })}</div>
          ${p.variations?.length ? `<div class="ea-variations">${p.variations.map((v) => `
            <div class="ea-example"><div style="flex:1"><span class="ea-foot">${v.register === 'formal' ? 'Formal' : 'Informal'}</span>
            <span class="ea-text" lang="en" style="display:block;font-size:.94rem">${esc(v.en)}</span></div>${audioButton(v.en, { label: `Ouvir versão ${v.register}`, small: true })}</div>`).join('')}</div>` : ''}
          ${p.notePt ? `<p class="ea-foot" style="border-top:.5px solid var(--hairline);padding-top:8px">${esc(p.notePt)}</p>` : ''}
        </article>`).join('') : '<div class="ea-empty"><p class="ea-sub">Nenhuma frase neste filtro.</p></div>'}
    `, handlers);
  };

  const handlers = {
    filter: (el) => { filter = el.dataset.f; draw(); },
    themes: () => openSheet(`
      <div class="ea-sheet-head"><h2 class="ea-h2">${esc(themeBlock?.title ?? 'Temas')}</h2><button class="ea-btn ea-btn-plain" data-close>Fechar</button></div>
      <div class="ea-sheet-opts">${siblings.map((t) => {
        const k = t.phrases.filter((p) => maps.known.has(p.id)).length;
        return `<a class="ea-sheet-opt" href="#/frases/${esc(t.id)}" data-close aria-current="${t.id === theme.id ? 'page' : 'false'}"><span class="ea-sheet-opt-title">${esc(t.titlePt)}</span><span class="ea-sheet-opt-meta">${Math.round((k / t.phrases.length) * 100)}%</span><span class="ea-radio" aria-hidden="true"></span></a>`;
      }).join('')}</div>`),
    fav: async (el) => {
      const id = el.dataset.id;
      if (maps.favs.has(id)) await db.delete('favorites', id);
      else await db.put('favorites', newFavorite({ contentId: id, kind: CONTENT_KIND.PHRASE }));
      maps = await progressMaps();
      draw();
    },
    known: async (el) => {
      const id = el.dataset.id;
      const saved = (await db.get('contentProgress', id)) ?? newContentProgress({ contentId: id, kind: CONTENT_KIND.PHRASE });
      const nowKnown = !saved.completed;
      await db.put('contentProgress', { ...saved, completed: nowKnown, completedAt: nowKnown ? Date.now() : null, timesStudied: saved.timesStudied + 1 });
      maps = await progressMaps();
      // Tema concluído quando todas as frases estão dominadas
      for (const t of themes) {
        const all = t.phrases.every((p) => maps.known.has(p.id));
        const savedTheme = (await db.get('contentProgress', t.id)) ?? newContentProgress({ contentId: t.id, kind: CONTENT_KIND.PHRASE_THEME });
        if (all !== savedTheme.completed) await db.put('contentProgress', { ...savedTheme, completed: all, completedAt: all ? Date.now() : null });
      }
      draw();
      if (nowKnown) {
        toast('Frase dominada.');
      }
    },
    loop: () => {
      if (playing) {
        endLoop();
        stop();
        draw();
        return;
      }
      const run = { timer: null };
      playing = run;
      draw();
      const list = visible();
      let i = 0;
      const step = () => {
        if (playing !== run) return;
        if (i >= list.length) {
          playing = null;
          draw();
          return;
        }
        root.querySelectorAll('.ea-phrase').forEach((el) => el.classList.remove('is-playing'));
        const card = root.querySelector(`#ph-${i}`);
        card?.classList.add('is-playing');
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        play(list[i].en, { onEnd: () => {
          if (playing !== run) return;
          i += 1;
          run.timer = setTimeout(step, REPEAT_PAUSE);
        } });
      };
      step();
    },
  };

  draw();
}

