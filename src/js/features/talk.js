// =============================================================
//  talk.js — Conversa por voz com o John (v1.30)
//  O aluno fala, a fala vira texto e o John responde em voz alta;
//  depois o microfone abre de novo sozinho. Sem servidor: ver core/john.js.
//  No fim, as correções viram cartões em "Meus erros".
// =============================================================

import { db, getProfile } from '../core/db.js';
import { getWords } from '../core/content.js';
import { saveMistakes } from '../core/mistakes.js';
import { connect, lastRun, warmUp, review as reviewTalk, talk } from '../core/john.js';
import { pickStudyWords } from '../core/talk-words.js';
import { audioMode, canListen, listen, wakeMic } from '../core/voice-capture.js';
import { speakLive, stop as stopVoice } from '../core/tts.js';
import { stop as stopAudio } from '../core/audio.js';
import { esc, icon, mount, onLeave, plural } from '../ui.js';

const KEY_PAGE = 'https://aistudio.google.com/apikey';
const LINK_KEY = 'ea-john-chave'; // { key, models }
const TIME_KEY = 'ea-john-tempo';
const LOG_KEY = 'ea-john-conversa';

const SCENES = [
  { id: 'livre', title: 'Conversa livre', sub: 'O John puxa assunto e dá continuidade', open: ['Hi! Good to see you. How is your day going?', 'Hey there! What did you do yesterday?', 'Hi! Tell me, what are you working on these days?'] },
  { id: 'reuniao', title: 'Reunião de trabalho', sub: 'Explique seu projeto a um colega', open: ["Hi, thanks for joining. I'm Alex. Can you tell me about your project?"] },
  { id: 'entrevista', title: 'Entrevista de emprego', sub: 'Fale da sua experiência', open: ["Hello, nice to meet you. I'm Jordan. Can you tell me a little about yourself?"] },
  { id: 'hotel', title: 'Chegada ao hotel', sub: 'Check-in com um imprevisto', open: ['Good evening, welcome to our hotel. What name is the booking under?'] },
  { id: 'restaurante', title: 'Restaurante', sub: 'Peça, pergunte e pague', open: ['Hi, welcome! Here is the menu. Can I get you something to drink?'] },
  { id: 'viagem', title: 'No aeroporto', sub: 'Mala perdida e voo atrasado', open: ["Hello. I'm sorry, your flight is delayed. Where are you flying to today?"] },
  { id: 'telefone', title: 'Ligação de suporte', sub: 'Resolva um problema por telefone', open: ['Thank you for calling support. What can I help you with today?'] },
];

const WHY = {
  chave: 'O Google não aceitou essa chave. Copie de novo e cole aqui.',
  limite: 'A cota grátis do Google acabou por enquanto. Espere um minuto; se continuar, tente amanhã.',
  internet: 'Não consegui falar com o John. Confira a internet e tente de novo.',
  falha: 'O John não conseguiu responder agora. Tente de novo.',
};

/** Mesmo erro = mesmo cartão: o id sai da frase dita, sem maiúsculas nem pontuação. */
export const fixId = (said) => `conversa.${said.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 120)}`;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem espaço: segue só na memória */ } };

const secs = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1).replace('.', ',')} s` : '?');

export async function renderTalk(root) {
  const [profile, cards, allWords] = await Promise.all([getProfile(), db.getAll('flashcards'), getWords()]);
  const level = profile.startingLevel ?? 'A1';
  const words = pickStudyWords(cards, allWords);
  const saved = read(LOG_KEY);

  // phase: parado | abrindo | ouvindo | pensando | falando | corrigindo
  const s = { view: 'inicio', link: read(LINK_KEY), scene: saved?.scene ?? 'livre', log: Array.isArray(saved?.log) ? saved.log : [], phase: 'parado', error: '', typing: !canListen(), report: null, checking: false, live: null };
  let turn = 0, mic = null, ctl = null, voice = null, guess = null;
  const time = read(TIME_KEY) ?? {}; // tempos da última fala, para descobrir o que está lento
  const scene = () => SCENES.find((x) => x.id === s.scene) ?? SCENES[0];
  const keep = () => write(LOG_KEY, s.log.length ? { scene: s.scene, log: s.log.slice(-60) } : null);

  /** Passa para o histórico o que já apareceu na tela, mesmo se o aluno interrompeu no meio. */
  const settle = () => {
    const live = s.live;
    s.live = null;
    if (!live) return;
    if (live.heard) add(live.heard);
    if (live.reply && s.log.at(-1)?.role === 'user') s.log.push({ role: 'assistant', content: live.reply });
    keep();
  };
  /** Interrompe o que estiver acontecendo. */
  const halt = () => {
    turn += 1;
    mic?.cancel(); mic = null;
    ctl?.abort(); ctl = null;
    guess?.ctl.abort(); guess = null;
    voice?.cancel(); voice = null;
    stopVoice();
    settle();
    s.phase = 'parado';
  };
  const hidden = () => { if (document.hidden && s.view === 'conversa' && s.phase !== 'parado') { halt(); draw(); } };
  document.addEventListener('visibilitychange', hidden);
  onLeave(root, () => { halt(); audioMode('auto'); document.removeEventListener('visibilitychange', hidden); });

  const fail = (error) => {
    s.phase = 'parado';
    s.error = WHY[error.reason] ?? WHY.falha;
    if (error.reason === 'chave') { s.link = null; write(LINK_KEY, null); s.view = 'inicio'; }
    draw();
  };

  /** Depois que o John fala, é a vez do aluno. */
  const yourTurn = (mine) => () => { if (mine !== turn) return; voice = null; if (s.typing) { s.phase = 'parado'; draw(); } else hear(); };

  const say = (text) => {
    halt();
    const mine = turn;
    audioMode('playback');
    voice = speakLive();
    if (!voice) { s.phase = 'parado'; draw(); return; }
    s.phase = 'falando';
    draw();
    for (const part of text.match(/[^.!?]+[.!?]*/g) ?? [text]) voice.push(part);
    voice.finish(yourTurn(mine));
  };

  /** Começa um pedido ao John. O resultado parcial fica em part até alguém acompanhar por onPart. */
  const request = (audio) => {
    const req = { ctl: new AbortController(), part: null, onPart: null };
    req.result = talk(s.link, { level, scene: s.scene, words, log: s.log, audio }, { signal: req.ctl.signal, onPart: (part) => { req.part = part; req.onPart?.(part); } });
    req.result.catch(() => {}); // pedido adiantado pode ser descartado
    return req;
  };

  const hear = async () => {
    halt();
    const mine = turn;
    const began = performance.now();
    let guesses = 0;
    s.error = '';
    s.phase = 'abrindo';
    draw();
    try {
      mic = listen({
        onReady: () => { if (mine === turn) { time.mic = performance.now() - began; s.phase = 'ouvindo'; draw(); } },
        onLevel: (v) => { if (mine === turn) root.querySelector('#talk-mic')?.style.setProperty('box-shadow', `0 0 0 ${Math.round(4 + v * 22)}px var(--accent-soft)`); },
        // Na primeira pausa já pede a resposta; se o aluno continuar falando, descarta (no máximo 2 por fala, para poupar a cota)
        onPause: (audio) => { if (mine === turn && guesses < 2) { guesses += 1; guess = request(audio); } },
        onResume: () => { guess?.ctl.abort(); guess = null; },
      });
      const result = await mic.done;
      if (mine !== turn || !result) return;
      mic = null;
      if (!result.audio) { s.phase = 'parado'; s.error = 'Não ouvi sua voz. Toque no microfone, espere o bip e fale.'; draw(); return; }
      time.speech = result.seconds * 1000;
      const early = guess;
      guess = null;
      answer(result.audio, early);
    } catch (error) {
      if (mine !== turn) return;
      mic = null;
      console.warn('[conversa] microfone:', error);
      s.phase = 'parado';
      s.typing = true;
      s.error = error.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere em Ajustes e abra o app de novo, ou escreva abaixo.' : 'O microfone não respondeu. Toque nele de novo ou escreva abaixo.';
      draw();
    }
  };

  const add = (text) => {
    const last = s.log.at(-1);
    if (last?.role === 'user') last.content += ` ${text}`; else s.log.push({ role: 'user', content: text });
    keep();
  };

  /** Manda a fala (áudio) ou o que já está escrito. Mostra e fala a resposta enquanto ela chega. */
  const answer = async (audio = null, early = null) => {
    halt();
    const mine = turn;
    const began = performance.now();
    let spoken = 0;
    s.error = '';
    s.phase = 'pensando';
    s.live = { heard: '', reply: '', voice: Boolean(audio) };
    audioMode('playback');
    voice = speakLive();
    draw();
    const req = early ?? request(audio);
    ctl = req.ctl;
    const show = ({ heard, reply }, last = false) => {
      if (mine !== turn || (heard === s.live.heard && reply === s.live.reply && !last)) return;
      Object.assign(s.live, { heard: audio ? heard : '', reply });
      // Fala cada frase assim que ela fica completa
      const ready = last ? reply.length : Math.max(0, ...[...reply.matchAll(/[.!?]+(?=\s)/g)].map((m) => m.index + m[0].length));
      if (voice && ready > spoken && (!audio || heard)) {
        if (!spoken) { time.wait = performance.now() - began; s.phase = 'falando'; }
        for (const part of reply.slice(spoken, ready).match(/[^.!?]+[.!?]*/g) ?? []) voice.push(part);
        spoken = ready;
      }
      draw();
    };
    try {
      req.onPart = show;
      if (req.part) show(req.part);
      const result = await req.result;
      if (mine !== turn) return;
      if (audio && !result.heard) { s.live = null; voice?.cancel(); voice = null; s.phase = 'parado'; s.error = 'Não entendi o que você falou. Tente de novo.'; draw(); return; }
      show(result, true);
      settle();
      write(TIME_KEY, Object.assign(time, { model: lastRun.model, first: lastRun.first, total: lastRun.total }));
      if (voice) { draw(); voice.finish(yourTurn(mine)); } else { s.phase = 'parado'; draw(); }
    } catch (error) { if (mine === turn) { voice?.cancel(); voice = null; settle(); fail(error); } }
  };

  /** A transcrição saiu errada: apaga a última fala e a resposta, e ouve de novo. */
  const again = () => {
    halt();
    if (s.log.at(-1)?.role === 'assistant') s.log.pop();
    if (s.log.at(-1)?.role === 'user') s.log.pop();
    keep();
    s.typing = false;
    hear();
  };

  const review = async () => {
    halt();
    const mine = turn;
    s.error = '';
    s.phase = 'corrigindo';
    draw();
    ctl = new AbortController();
    try {
      const { summary, fixes } = await reviewTalk(s.link, { level, log: s.log.slice(-40) }, ctl.signal);
      if (mine !== turn) return;
      if (fixes.length) await saveMistakes(fixes.map((f) => ({ correct: false, correctText: f.better, q: { id: fixId(f.said), promptEn: `Corrija: ${f.said}`, feedbackPt: f.why } })));
      if (mine !== turn) return;
      s.report = { summary, fixes };
      Object.assign(s, { view: 'fim', phase: 'parado', log: [] });
      keep();
      draw();
      scrollTo(0, 0);
    } catch (error) { if (mine === turn) fail(error); }
  };

  const STATUS = { parado: 'Toque no microfone para falar', abrindo: 'Espere o bip para falar…', ouvindo: 'Pode falar. Eu envio quando você parar.', pensando: 'John está pensando…', falando: 'John está falando. Toque para responder.', corrigindo: 'Preparando suas correções…' };

  const views = {
    inicio: () => `
      <div class="ea-hero" style="--mod-ink:#2348D8"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><span class="ea-hud">Por voz · precisa de internet</span><h1 class="ea-large-title">Conversa com o John</h1></div>
      ${!s.link ? `
      <div class="ea-card">
        <span class="ea-text" style="font-weight:700">Ligar o John (uma vez só)</span>
        <p class="ea-sub" style="margin:0">O John usa a IA do Google na cota grátis. Você só precisa de uma chave:</p>
        <ol class="ea-sub" style="margin:0;padding-left:20px"><li>Abra a página do Google e entre na sua conta.</li><li>Toque em <span lang="en">Create API key</span> e copie a chave.</li><li>Volte aqui e cole abaixo.</li></ol>
        <a class="ea-btn ea-btn-tinted ea-btn-block" href="${KEY_PAGE}" target="_blank" rel="noopener noreferrer">Abrir a página do Google</a>
      </div>
      <form class="ea-card" data-submit="connect">
        <label class="ea-text" for="talk-key" style="font-weight:700">Sua chave</label>
        <input class="ea-input" id="talk-key" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" maxlength="300">
        ${s.error ? `<p class="ea-sub" role="alert" style="margin:0;color:var(--danger)">${esc(s.error)}</p>` : ''}
        <button class="ea-btn ea-btn-filled ea-btn-block" type="submit"${s.checking ? ' disabled' : ''}>${s.checking ? 'Conferindo…' : 'Ligar o John'}</button>
        <p class="ea-foot" style="margin:0">A chave fica só neste aparelho. Não mostre a ninguém. Para não ter custo, não ative cobrança no Google.</p>
      </form>` : `
      ${s.log.some((m) => m.role === 'user') ? `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="resume">${icon('mic', 20)}Continuar: ${esc(scene().title)}</button>` : ''}
      <section class="ea-section"><p class="ea-section-title">Sobre o que vamos falar?</p>
        <div class="ea-list">${SCENES.map((x) => `<button class="ea-row" style="width:100%;text-align:left" data-action="start" data-id="${x.id}"><span class="ea-row-text"><span class="ea-row-title" style="display:block">${x.title}</span><span class="ea-row-sub" style="display:block">${x.sub}</span></span><span class="ea-chev">${icon('chevron', 16)}</span></button>`).join('')}</div>
      </section>
      <p class="ea-foot">O John fala no nível ${esc(level)}. Sua voz e a conversa vão para o Google, que na cota grátis pode usá-las para melhorar os produtos dele. Não conte dados pessoais. O app não guarda a gravação.</p>
      ${time.model ? `<p class="ea-foot">Última fala: microfone abriu em ${secs(time.mic)}, você falou ${secs(time.speech)}, John começou a falar após ${secs(time.wait)} (resposta do Google em ${secs(time.first)}, ${esc(time.model)}).</p>` : ''}
      <button class="ea-btn ea-btn-plain" data-action="forget">Trocar a chave</button>`}`,
    conversa: () => {
      const working = ['abrindo', 'pensando', 'corrigindo'].includes(s.phase);
      const live = s.live;
      const lines = [...s.log, ...(live ? [live.voice && { role: 'user', content: live.heard || '…' }, { role: 'assistant', content: live.reply || '…' }] : [])].filter(Boolean);
      const canRedo = !live && canListen() && !s.typing && ['falando', 'ouvindo', 'parado'].includes(s.phase) && s.log.at(-1)?.role === 'assistant' && s.log.at(-2)?.role === 'user';
      const waiting = s.phase === 'parado' && s.log.at(-1)?.role === 'user';
      return `
      <div class="ea-progress-top"><button class="ea-back" data-action="exit">${icon('back', 22)}Sair</button><strong style="flex:1;text-align:center">${esc(scene().title)}</strong>
        <button class="ea-btn ea-btn-tinted" style="min-height:44px;padding:0 14px" data-action="review"${s.log.some((m) => m.role === 'user') && !working ? '' : ' disabled'}>Corrigir</button></div>
      <div style="display:flex;flex-direction:column;gap:10px">${lines.map((m, i) => (m.role === 'user'
        ? `<p lang="en" style="margin:0 0 0 auto;max-width:86%;padding:11px 14px;border-radius:18px;background:var(--accent);color:#fff;overflow-wrap:anywhere">${esc(m.content)}</p>`
        : `<button lang="en" data-action="repeat" data-i="${i}" aria-label="Ouvir de novo: ${esc(m.content)}" style="text-align:left;max-width:86%;padding:11px 14px;border-radius:18px;border:0;font:inherit;color:inherit;background:var(--surface);overflow-wrap:anywhere">${esc(m.content)}</button>`)).join('')}</div>
      <div class="ea-bottom" style="align-items:center;position:sticky;bottom:0;padding:12px 0;background:var(--bg)">
        ${s.error ? `<p class="ea-sub" role="alert" style="margin:0;text-align:center;color:var(--danger)">${esc(s.error)}</p>` : `<p class="ea-sub" role="status" style="margin:0;text-align:center">${waiting ? 'O John ainda não respondeu.' : s.typing && s.phase === 'parado' ? 'Escreva em inglês' : STATUS[s.phase]}</p>`}
        ${waiting ? '<button class="ea-btn ea-btn-tinted ea-btn-block" data-action="retry">Pedir a resposta</button>' : ''}
        ${s.typing ? `<form data-submit="type" style="display:flex;gap:8px;width:100%"><input class="ea-input" id="talk-say" lang="en" aria-label="Sua resposta em inglês" placeholder="Escreva em inglês" autocomplete="off" maxlength="1000" style="flex:1;min-width:0"><button class="ea-btn ea-btn-filled" type="submit"${working ? ' disabled' : ''}>Enviar</button></form>` : ''}
        ${canListen() ? `<button id="talk-mic" data-action="mic" aria-label="${s.phase === 'ouvindo' ? 'Terminei de falar' : 'Falar em inglês'}"${working ? ' disabled' : ''} style="width:76px;height:76px;border-radius:50%;border:0;display:grid;place-items:center;color:#fff;background:${s.phase === 'ouvindo' ? 'var(--danger)' : 'var(--accent)'};opacity:${working ? 0.45 : 1}">${icon(s.phase === 'ouvindo' ? 'check' : 'mic', 34)}</button>` : ''}
        ${s.typing && canListen() || working ? '' : canListen() ? '<div style="display:flex;flex-wrap:wrap;justify-content:center"><button class="ea-btn ea-btn-plain" data-action="keyboard">Prefiro escrever</button>' + (canRedo ? '<button class="ea-btn ea-btn-plain" data-action="again">Não foi isso que eu disse</button>' : '') + '</div>' : ''}
      </div>`;
    },
    fim: () => `
      <div class="ea-hero" style="--mod-ink:#2348D8"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><h1 class="ea-large-title">Como foi</h1></div>
      <div class="ea-card"><p class="ea-text" style="margin:0">${esc(s.report.summary)}</p></div>
      ${s.report.fixes.length ? `<section class="ea-section"><p class="ea-section-title">O que corrigir</p>${s.report.fixes.map((f) => `<div class="ea-card" style="gap:4px;margin-bottom:10px"><p lang="en" style="margin:0;color:var(--danger);text-decoration:line-through">${esc(f.said)}</p><p lang="en" style="margin:0;color:var(--success);font-weight:700">${esc(f.better)}</p><p class="ea-sub" style="margin:0">${esc(f.why)}</p></div>`).join('')}</section>
      <p class="ea-foot">${plural(s.report.fixes.length, 'correção guardada', 'correções guardadas')} em "Meus erros" para revisar.</p>` : '<p class="ea-sub">Nenhum erro importante nesta conversa.</p>'}
      <button class="ea-btn ea-btn-filled ea-btn-block" data-action="home">Nova conversa</button>`,
  };

  const handlers = {
    connect: async () => {
      const key = root.querySelector('#talk-key').value.trim();
      if (!key || s.checking) return;
      if (!/^[\x21-\x7e]+$/.test(key)) { s.error = WHY.chave; draw(); return; }
      const mine = turn;
      Object.assign(s, { checking: true, error: '' });
      draw();
      try { s.link = { key, models: await connect(key) }; write(LINK_KEY, s.link); } catch (error) { s.error = WHY[error.reason] ?? WHY.falha; }
      s.checking = false;
      if (mine === turn) draw();
    },
    forget: () => { s.link = null; s.error = ''; write(LINK_KEY, null); draw(); },
    start: (el) => {
      halt();
      stopAudio();
      if (canListen()) wakeMic();
      warmUp();
      const open = SCENES.find((x) => x.id === el.dataset.id).open;
      const line = open[Math.floor(Math.random() * open.length)];
      Object.assign(s, { view: 'conversa', scene: el.dataset.id, log: [{ role: 'assistant', content: line }], error: '', report: null });
      keep();
      say(line);
    },
    resume: () => { warmUp(); s.view = 'conversa'; s.error = ''; draw(); },
    mic: () => { if (s.phase === 'ouvindo') mic?.finish(); else { s.typing = false; hear(); } },
    repeat: (el) => { const line = s.log[el.dataset.i]; if (line && !['pensando', 'corrigindo'].includes(s.phase)) say(line.content); },
    keyboard: () => { halt(); s.typing = true; draw(); root.querySelector('#talk-say')?.focus(); },
    type: () => { const text = root.querySelector('#talk-say').value.trim(); if (text && !['pensando', 'corrigindo'].includes(s.phase)) { add(text); answer(); } },
    again,
    retry: () => answer(),
    review,
    exit: () => { halt(); s.view = 'inicio'; s.error = ''; draw(); },
    home: () => { s.view = 'inicio'; draw(); },
  };
  const draw = () => { mount(root, views[s.view](), handlers); if (s.view === 'conversa') scrollTo(0, document.body.scrollHeight); };
  draw();
}
