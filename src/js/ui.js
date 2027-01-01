// =============================================================
//  ui.js — Ajudantes de interface: ícones, desenho de telas,
//  avisos e celebração. Sem bibliotecas: HTML + eventos.
// =============================================================

/** Escapa texto para colocar com segurança dentro do HTML. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** Ícones SVG próprios (grade de 24px, traço de 2px), no estilo do design system. */
const ICONS = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5z"/><path d="M12 6.5v13"/>',
  bookmark: '<path d="M6 4h12v17l-6-4-6 4V4z"/>',
  bookmarkFill: '<path d="M6 4h12v17l-6-4-6 4V4z" fill="currentColor"/>',
  chat: '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 16h-8l-4.5 3.5V16H5a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 5 5z"/><path d="M8 9.5h8M8 12.5h5"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/>',
  cards: '<rect x="3" y="7" width="14" height="13" rx="2.5"/><path d="M7 4h11.5A2.5 2.5 0 0 1 21 6.5V16"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  dict: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M9 15l3-8 3 8M10.2 12.5h3.6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  flame: '<path d="M12 3c1 3.5 5.5 5.5 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.5 1.2-4 2.5-5.2 0 2 1 3.2 2.2 3.2 0-3.3-.4-5.8.8-8.5z" fill="currentColor" stroke="none"/>',
  grammar: '<path d="M3 18 7.5 6 12 18M4.8 14h5.4"/><path d="M15 11.2c.6-.9 1.5-1.3 2.6-1.3 1.7 0 2.9 1 2.9 2.8V18M20.5 14.2c-3-.4-5.8.3-5.8 2.1 0 1.5 1.3 2 2.6 1.9 1.6-.1 3.2-1.3 3.2-3.2"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  plane: '<path d="M10.5 13.5 4 11l1.5-1.5 7 1L17 6c.9-.9 2.3-1.1 3-.4s.5 2.1-.4 3l-4.5 4.5 1 7L15.6 21.6l-2.5-6.5-3.3 3.3.3 2.6-1.3 1.3-1.5-3.5L3.8 17.3l1.3-1.3 2.6.3z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  slang: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V16h-.5A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8.7c.9-.7 1.6-.7 2.4 0s1.6.7 2.4 0 1.6-.7 2.4 0"/><path d="M8.5 12h4.5"/>',
  shield: '<path d="M12 3 5 6v5c0 5 3 8.5 7 10 4-1.5 7-5 7-10V6l-7-3z"/>',
  speaker: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  bulb: '<path d="M9 17.5h6M10 20.5h4M8.9 14.6A6 6 0 1 1 15.1 14.6c-.5.4-.8 1-.8 1.6v1.3H9.7v-1.3c0-.6-.3-1.2-.8-1.6z"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5z" fill="currentColor" stroke="none"/>',
  map: '<path d="M9 4 3 6.5v13L9 17l6 2.5 6-2.5v-13L15 6.5 9 4z"/><path d="M9 4v13M15 6.5v13"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  test: '<path d="M9 4h6l1 2h3v14H5V6h3l1-2z"/><path d="m9 13 2 2 4-4"/>',
  text: '<path d="M5 6h14M5 12h14M5 18h9"/>',
  wave: '<path d="M3 12c2.5-4 5-4 7.5 0s5 4 7.5 0M3 17c2.5-4 5-4 7.5 0s5 4 7.5 0"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4z" fill="currentColor"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  xmark: '<path d="M6 6l12 12M18 6 6 18"/>',
};

export function icon(name, size = 24) {
  return `<svg class="ea-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
}

/**
 * Desenha uma tela e liga os eventos.
 * handlers: { nomeDaAcao: (elemento, evento) => {} }
 * - data-action="x" em botões/links dispara handlers.x no toque
 * - data-input="x" em campos dispara handlers.x ao digitar
 * - data-submit="x" em formulários dispara handlers.x ao enviar
 */
export function mount(root, html, handlers = {}) {
  root.innerHTML = html;
  root.onclick = (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || !root.contains(el) || el.disabled) return;
    const fn = handlers[el.dataset.action];
    if (fn) {
      event.preventDefault();
      fn(el, event);
    }
  };
  root.oninput = (event) => {
    const el = event.target.closest('[data-input]');
    if (el && handlers[el.dataset.input]) handlers[el.dataset.input](el, event);
  };
  root.onchange = (event) => {
    const el = event.target.closest('[data-change]');
    if (el && handlers[el.dataset.change]) handlers[el.dataset.change](el, event);
  };
  root.onsubmit = (event) => {
    event.preventDefault();
    const el = event.target.closest('[data-submit]');
    if (el && handlers[el.dataset.submit]) handlers[el.dataset.submit](el, event);
  };
}

/** Roda `fn` uma vez quando o aluno sai da tela atual (o roteador avisa em main.js). */
export function onLeave(root, fn) {
  root.addEventListener('ea:leave', fn, { once: true });
}

/** Detalhe recolhido: a tela mostra só o título, o conteúdo abre no toque. */
export function more(title, html) {
  return `<details class="ea-more"><summary>${title}${icon('chevron', 16)}</summary><div class="ea-more-body">${html}</div></details>`;
}

/** Aviso rápido no rodapé. */
let toastTimer = null;
/** Singular ou plural conforme o número: plural(1, 'cartão', 'cartões') → "1 cartão". */
export function plural(n, one, many) {
  return `${num(n)} ${n === 1 ? one : many}`;
}

/** Esconde o aviso na hora (ao trocar de tela). */
export function hideToast() {
  clearTimeout(toastTimer);
  document.getElementById('toast')?.classList.remove('is-on');
}

export function toast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2400);
}

/** Tela de celebração (sobe de baixo, com mola). */
export function celebrate({ title, text, medal = 'gold', iconName = 'star', buttonLabel = 'Continuar' }) {
  const overlay = document.getElementById('overlay');
  return new Promise((resolve) => {
    overlay.innerHTML = `
      <div class="ea-sheet" role="dialog" aria-modal="true" aria-labelledby="cel-title">
        <span class="ea-medal ${esc(medal)}">${icon(iconName, 40)}</span>
        <h2 id="cel-title" class="ea-h2">${esc(title)}</h2>
        <p class="ea-sub">${esc(text)}</p>
        <button class="ea-btn ea-btn-filled ea-btn-block" data-close>${esc(buttonLabel)}</button>
      </div>`;
    overlay.hidden = false;
    const close = () => {
      overlay.hidden = true;
      overlay.innerHTML = '';
      resolve();
    };
    overlay.querySelector('[data-close]').addEventListener('click', close, { once: true });
    overlay.querySelector('[data-close]').focus();
  });
}

/**
 * Folha que sobe de baixo (detalhes, confirmações).
 * `handlers`: { ação: (el, close) => … } para botões com data-sheet="ação".
 * Toque fora da folha ou no botão data-close fecha.
 */
// Congela a tela de baixo enquanto um painel está aberto (v1.20.2).
// No iPhone, overflow:hidden no body não basta: fixamos o body na posição atual
// e devolvemos a rolagem exata ao fechar.
let lockedY = null;
function lockScroll() {
  if (lockedY !== null) return;
  lockedY = window.scrollY;
  const b = document.body.style;
  b.position = 'fixed'; b.top = `-${lockedY}px`; b.left = '0'; b.right = '0'; b.width = '100%'; b.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';
}
function unlockScroll() {
  if (lockedY === null) return;
  const b = document.body.style;
  b.position = ''; b.top = ''; b.left = ''; b.right = ''; b.width = ''; b.overflow = '';
  document.documentElement.style.overflow = '';
  const y = lockedY; lockedY = null;
  window.scrollTo(0, y);
}

/** Fecha o painel aberto (se houver) e libera a rolagem da tela. */
export function closeSheet() {
  const overlay = document.getElementById('overlay');
  if (!overlay) return;
  overlay.hidden = true;
  overlay.innerHTML = '';
  overlay.onclick = null;
  overlay.ontouchmove = null;
  unlockScroll();
}

export function openSheet(html, handlers = {}) {
  const overlay = document.getElementById('overlay');
  overlay.innerHTML = `<div class="ea-sheet ea-sheet-info" role="dialog" aria-modal="true">${html}</div>`;
  overlay.hidden = false;
  lockScroll();
  // Arrastar fora do painel (no fundo escuro) não rola nada; dentro do painel, só o painel rola
  overlay.ontouchmove = (event) => {
    const sheet = event.target.closest('.ea-sheet');
    if (!sheet || sheet.scrollHeight <= sheet.clientHeight) event.preventDefault();
  };
  const close = () => closeSheet();
  overlay.onclick = (event) => {
    if (event.target === overlay || event.target.closest('[data-close]')) return close();
    const el = event.target.closest('[data-sheet]');
    if (el && handlers[el.dataset.sheet]) handlers[el.dataset.sheet](el, close);
    else if (event.target.closest('a[href]')) close();
  };
  return close;
}

/** Embaralha uma cópia da lista. */
export function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Botão de áudio (data-say com o texto em inglês). */
export function audioButton(text, { label = 'Ouvir', small = false } = {}) {
  const size = small ? 18 : 22;
  return `<button class="ea-audio-btn" data-action="say" data-say="${esc(text)}" aria-label="${esc(label)}"${small ? ' style="width:36px;height:36px"' : ''}>${icon('speaker', size)}</button>`;
}

/** Selo CEFR. */
export function cefrBadge(level) {
  return `<span class="ea-badge" data-cefr="${esc(level)}">${esc(level)}</span>`;
}

/** Anel de progresso (ex.: fases concluídas). Mostra a porcentagem no centro. */
export function progressRing(value, total) {
  const done = total ? Math.min(1, value / total) : 0;
  const length = 188.5;
  return `<div class="ea-ring" role="img" aria-label="${value} de ${total} concluídas">
    <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
      <circle class="track" cx="36" cy="36" r="30" fill="none" stroke-width="8"/>
      <circle class="fill" cx="36" cy="36" r="30" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="${length}" stroke-dashoffset="${(length * (1 - done)).toFixed(1)}"/>
    </svg>
    <span class="ea-ring-label">${Math.round(done * 100)}%</span>
  </div>`;
}

/** Número com separador brasileiro (1.240). */
export function num(value) {
  return Number(value).toLocaleString('pt-BR');
}
