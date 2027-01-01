// =============================================================
//  speak.js — Falar (v1.25): ouvir, gravar a própria voz e comparar
//  - Usa as frases do módulo Frases, com o áudio natural como modelo.
//  - A gravação fica só na memória do aparelho e é descartada ao passar
//    de frase: nada é enviado nem salvo.
//  - Autoavaliação: "De novo" devolve a frase ao fim da fila;
//    "Ficou bom" marca a frase como treinada.
// =============================================================

import { db, getProfile, newContentProgress, CONTENT_KIND, CEFR } from '../core/db.js';
import { loadJSON } from '../core/content.js';
import { play, playBlob, stop } from '../core/audio.js';
import { esc, icon, mount, shuffle, toast, plural, onLeave } from '../ui.js';

const SESSION_SIZE = 8;
const MAX_RECORDING = 15000; // para sozinho depois de 15 s
const MAX_WORDS = 14;        // frases longas demais ficam fora do treino rápido

const getThemes = () => loadJSON('content/phrases/themes.json');
const progressId = (phrase) => `speak.${phrase.id}`;
const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

async function trainedIds() {
  return new Set((await db.getAll('contentProgress')).filter((p) => p.kind === CONTENT_KIND.SPEAKING && p.completed).map((p) => p.contentId));
}

/** Frases do treino: primeiro as que faltam; no treino rápido, as mais próximas do nível. */
export function pickPhrases(phrases, trained, level = null) {
  const rank = (cefr) => CEFR.indexOf(cefr);
  const pending = (p) => (trained.has(progressId(p)) ? 1 : 0);
  const pool = level ? shuffle(phrases.filter((p) => p.en.split(' ').length <= MAX_WORDS)) : [...phrases];
  const distance = (p) => (level ? Math.abs(rank(p.cefr) - rank(level)) : 0);
  return pool.sort((a, b) => pending(a) - pending(b) || distance(a) - distance(b)).slice(0, SESSION_SIZE);
}

export async function renderSpeakHome(root) {
  const [allThemes, trained] = await Promise.all([getThemes(), trainedIds()]);
  const themes = allThemes.slice().sort((a, b) => a.titlePt.localeCompare(b.titlePt, 'pt-BR'));
  mount(root, `
    <div class="ea-hero" style="--mod-ink:#137A52"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Módulo · Falar</span><h1 class="ea-large-title">Falar</h1></div>
    <div class="ea-card">
      <span class="ea-text" style="font-weight:700">Treino rápido</span>
      <p class="ea-sub" style="margin:0">${SESSION_SIZE} frases do seu nível. Ouça o modelo, grave a sua voz e compare as duas.</p>
      <a class="ea-btn ea-btn-filled ea-btn-block" href="#/falar/hoje">${icon('mic', 20)}Começar</a>
      <p class="ea-foot" style="margin:0">Suas gravações não saem do aparelho e são apagadas ao passar de frase.</p>
    </div>
    <section class="ea-section"><p class="ea-section-title">Escolher um tema</p>
      <div class="ea-list">${themes.map((t) => {
        const done = t.phrases.filter((p) => trained.has(progressId(p))).length;
        return `<a class="ea-row" href="#/falar/${esc(t.id)}">
          <span class="ea-row-text"><span class="ea-row-title" style="display:block">${esc(t.titlePt)}</span><span class="ea-row-sub" style="display:block">${done} de ${plural(t.phrases.length, 'frase treinada', 'frases treinadas')}</span></span>
          <span class="ea-chev">${icon('chevron', 16)}</span></a>`;
      }).join('')}</div>
    </section>`);
}

export async function renderSpeakSession(root, { params, navigate }) {
  const [themes, trained, profile] = await Promise.all([getThemes(), trainedIds(), getProfile()]);
  const quick = params[0] === 'hoje';
  const theme = quick ? null : themes.find((t) => t.id === params[0]);
  if (!quick && !theme) return navigate('#/falar');
  const queue = quick ? pickPhrases(themes.flatMap((t) => t.phrases), trained, profile.startingLevel ?? 'A1') : pickPhrases(theme.phrases, trained);
  const total = queue.length;
  const exitHref = quick ? '#/trilha' : '#/falar';

  // phase: idle | asking (esperando a permissão do microfone) | recording | comparing
  const s = { phase: 'idle', blob: null, heard: false, blocked: !canRecord() };
  let alive = true;
  let recorder = null;
  let stream = null;
  let timer = null;

  const releaseMic = () => {
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    recorder = null;
  };
  onLeave(root, () => {
    alive = false;
    if (recorder?.state === 'recording') recorder.stop();
    releaseMic();
    s.blob = null;
  });

  const record = async () => {
    stop();
    s.phase = 'asking';
    s.blob = null;
    draw();
    try {
      const granted = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!alive) { // saiu da tela com o pedido de permissão aberto
        granted.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = granted;
      const chunks = [];
      recorder = new MediaRecorder(stream);
      const type = recorder.mimeType;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        releaseMic();
        if (!alive) return;
        s.phase = 'idle';
        s.blob = chunks.length ? new Blob(chunks, { type: type || chunks[0].type }) : null;
        if (!s.blob) toast('Não saiu som na gravação. Tente de novo.');
        draw();
      };
      recorder.start();
      timer = setTimeout(finishRecording, MAX_RECORDING);
      s.phase = 'recording';
    } catch (error) {
      releaseMic();
      if (!alive) return;
      s.phase = 'idle';
      s.blocked = true;
      console.warn('[falar] microfone indisponível:', error);
    }
    draw();
  };
  const finishRecording = () => { if (recorder?.state === 'recording') recorder.stop(); };

  const compare = () => {
    const mine = s.blob;
    const done = () => {
      if (!alive || s.blob !== mine || s.phase !== 'comparing') return;
      s.phase = 'idle';
      draw();
    };
    s.phase = 'comparing';
    draw();
    play(queue[0].en, { onEnd: () => {
      if (!alive || s.blob !== mine || s.phase !== 'comparing') return;
      if (!playBlob(mine, { onEnd: done })) done();
    } });
  };

  const html = () => {
    const p = queue[0];
    if (!p) {
      return `
        <div class="ea-empty" style="padding-top:20vh">
          <span class="ea-medal gold" style="width:88px;height:88px">${icon('mic', 40)}</span>
          <h1 class="ea-h2">Treino de fala concluído</h1>
          <p class="ea-sub">${plural(total, 'frase treinada', 'frases treinadas')} em voz alta.</p>
        </div>
        <div class="ea-bottom"><a class="ea-btn ea-btn-filled ea-btn-block" href="${exitHref}">Concluir</a>
          <a class="ea-btn ea-btn-plain" href="#/falar">Treinar mais</a></div>`;
    }
    const busy = s.phase === 'asking' || s.phase === 'recording';
    const canRate = !busy && (s.blob || (s.blocked && s.heard));
    return `
      <div class="ea-progress-top">
        <a class="ea-back" href="${exitHref}" aria-label="Sair">${icon('xmark', 22)}</a>
        <div class="ea-bar success"><span style="width:${((total - queue.length) / total) * 100}%"></span></div>
        <span class="ea-foot">${total - queue.length + 1}/${total}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        <p class="ea-overline">Fale em voz alta</p>
        <h1 class="ea-prompt" lang="en">${esc(p.en)}</h1>
        <p class="ea-sub" style="margin:0">${esc(p.translationPt)}</p>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px">
        <button class="ea-btn ea-btn-tinted ea-btn-block" data-action="listen"${busy ? ' disabled' : ''}>${icon('speaker', 20)}1 · Ouvir o modelo</button>
        ${s.blocked ? '' : `
        <button class="ea-btn ea-btn-filled ea-btn-block" data-action="${s.phase === 'recording' ? 'finish' : 'record'}"${s.phase === 'asking' ? ' disabled' : ''}${s.phase === 'recording' ? ' style="background:var(--danger)"' : ''}>${icon('mic', 20)}${{ asking: 'Abrindo o microfone…', recording: 'Gravando… toque para parar' }[s.phase] ?? (s.blob ? '2 · Gravar de novo' : '2 · Gravar a minha voz')}</button>
        <button class="ea-btn ea-btn-tinted ea-btn-block" data-action="compare"${s.blob && !busy ? '' : ' disabled'}>${icon('wave', 20)}${s.phase === 'comparing' ? 'Tocando: modelo e depois você' : '3 · Comparar as duas'}</button>`}
      </div>
      ${s.blocked ? `<div class="ea-note"><strong>Microfone indisponível</strong><p>${canRecord() ? 'Para gravar, libere o microfone para este app nos Ajustes do iPhone e abra a tela de novo.' : 'Este navegador não permite gravar.'} Enquanto isso, ouça o modelo e repita em voz alta.</p></div>` : ''}
      <div class="ea-bottom">
        ${canRate ? '<p class="ea-foot" style="text-align:center;margin:0">Seu ritmo e os sons ficaram parecidos com o modelo?</p>' : ''}
        <div class="ea-rate ea-rate-2">
          <button class="again" data-action="again"${canRate ? '' : ' disabled'}>De novo<small>volta no fim</small></button>
          <button class="good" data-action="good"${canRate ? '' : ' disabled'}>Ficou bom<small>próxima</small></button>
        </div>
      </div>`;
  };

  const advance = () => {
    stop();
    Object.assign(s, { phase: 'idle', blob: null, heard: false });
    draw();
  };
  const handlers = {
    listen: () => { s.phase = 'idle'; s.heard = true; draw(); play(queue[0].en); },
    record,
    finish: finishRecording,
    compare,
    again: () => { queue.push(queue.shift()); advance(); },
    good: async () => {
      const phrase = queue.shift();
      advance();
      const id = progressId(phrase);
      const saved = (await db.get('contentProgress', id)) ?? newContentProgress({ contentId: id, kind: CONTENT_KIND.SPEAKING });
      await db.put('contentProgress', { ...saved, completed: true, completedAt: Date.now(), timesStudied: saved.timesStudied + 1 });
    },
  };
  const draw = () => mount(root, html(), handlers);
  draw();
}
