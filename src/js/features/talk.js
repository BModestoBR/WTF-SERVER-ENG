// =============================================================
//  talk.js — Conversa com o John (v1.26)
//  A conversa acontece numa página do Claude (precisa de internet e da
//  conta do Claude do aluno; não há chave nem servidor neste app).
//  Aqui: copiar nível e palavras para levar, e colar as correções,
//  que viram cartões no baralho "Meus erros".
// =============================================================

import { db, getProfile, CARD_STATE } from '../core/db.js';
import { getWords } from '../core/content.js';
import { saveMistakes } from '../core/mistakes.js';
import { icon, mount, plural, toast } from '../ui.js';

const TALK_URL = 'https://claude.ai/artifact/1UPJrfTpQ8emeyUBsnt2nX';
const MAX_WORDS = 15;

/** Palavras que mais precisam de treino: as esquecidas mais vezes, depois as vistas por último. */
export function pickStudyWords(cards, words) {
  const byId = new Map(words.map((w) => [w.id, w.word]));
  const seen = cards
    .filter((c) => c.state !== CARD_STATE.NEW && byId.has(c.contentId))
    .sort((a, b) => b.lapses - a.lapses || (b.lastReview ?? 0) - (a.lastReview ?? 0));
  return [...new Set(seen.map((c) => byId.get(c.contentId)))].slice(0, MAX_WORDS);
}

/** Lê o texto copiado da página do John. Devolve null se não for de lá. */
export function parseFixes(text) {
  let data;
  try { data = JSON.parse(text.trim()); } catch {
    // O teclado do iPhone pode ter trocado as aspas retas por curvas
    try { data = JSON.parse(text.trim().replace(/[“”]/g, '"')); } catch { return null; }
  }
  if (data?.ea !== 'conversa' || !Array.isArray(data.fixes)) return null;
  const str = (v) => (typeof v === 'string' ? v.trim().slice(0, 400) : '');
  return data.fixes.slice(0, 20)
    .map((f) => ({ said: str(f?.said), better: str(f?.better), why: str(f?.why) }))
    .filter((f) => f.said && f.better);
}

/** Mesmo erro = mesmo cartão: o id sai da frase dita, sem maiúsculas nem pontuação. */
const fixId = (said) => `conversa.${said.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 120)}`;

export async function renderTalk(root) {
  const [profile, cards, words] = await Promise.all([getProfile(), db.getAll('flashcards'), getWords()]);
  const level = profile.startingLevel ?? 'A1';
  const study = pickStudyWords(cards, words);
  const pack = `Nível: ${level}\nPalavras: ${study.join(', ')}`;

  mount(root, `
    <div class="ea-hero" style="--mod-ink:#2348D8"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Precisa de internet</span><h1 class="ea-large-title">Conversa com o John</h1></div>
    <div class="ea-card">
      <p class="ea-text">O John é seu parceiro de conversa, feito com o Claude. Ele abre na sua conta do Claude e usa os limites do seu plano, sem cobrança extra.</p>
      <button class="ea-btn ea-btn-tinted ea-btn-block" data-action="copy">1 · Copiar meu nível${study.length ? ` e ${plural(study.length, 'palavra', 'palavras')}` : ''}</button>
      <a class="ea-btn ea-btn-filled ea-btn-block" href="${TALK_URL}" target="_blank" rel="noopener">${icon('chat', 20)}2 · Abrir a conversa</a>
      <p class="ea-foot">Na página, cole em "Palavras para praticar".</p>
      <p class="ea-sub">Para falar e ver sua voz virar texto, a página precisa estar no Safari. Se ela abrir no app do Claude, copie o link e cole no Safari.</p>
      <button class="ea-btn ea-btn-plain ea-btn-block" data-action="link">Copiar o link</button>
    </div>
    <form class="ea-card" data-submit="save">
      <label class="ea-text" for="talk-fixes" style="font-weight:700">3 · Colar as correções</label>
      <p class="ea-sub">No fim da conversa, toque em "Copiar correções para o app" e cole aqui. Elas viram cartões em "Meus erros".</p>
      <textarea class="ea-input" id="talk-fixes" rows="4" style="padding:12px 16px;resize:vertical" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
      <p class="ea-sub" id="talk-note" role="status"></p>
      <button class="ea-btn ea-btn-filled ea-btn-block" type="submit">Criar cartões</button>
    </form>`, {
    copy: async () => {
      try { await navigator.clipboard.writeText(pack); toast('Copiado. Agora abra a conversa.'); } catch { toast('Não consegui copiar. Escolha o nível na página.'); }
    },
    link: async () => {
      try { await navigator.clipboard.writeText(TALK_URL); toast('Link copiado. Cole no Safari.'); } catch { toast('Não consegui copiar o link.'); }
    },
    save: async () => {
      const field = root.querySelector('#talk-fixes');
      const note = root.querySelector('#talk-note');
      const fixes = parseFixes(field.value);
      if (!fixes?.length) {
        note.textContent = 'Não reconheci esse texto. Volte à conversa, copie as correções e cole de novo.';
        return;
      }
      field.value = '';
      await saveMistakes(fixes.map((f) => ({
        correct: false,
        correctText: f.better,
        q: { id: fixId(f.said), promptEn: `Corrija: ${f.said}`, feedbackPt: f.why },
      })));
      note.textContent = `${plural(fixes.length, 'correção guardada', 'correções guardadas')} em "Meus erros".`;
    },
  });
}
