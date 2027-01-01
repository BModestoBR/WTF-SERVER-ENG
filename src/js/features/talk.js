// =============================================================
//  talk.js — Conversa por voz com o John (v1.35)
//  O aluno fala, a fala vira texto e o John responde em voz alta;
//  depois o microfone abre de novo sozinho. Sem servidor: ver core/john.js.
//  No fim, as correções viram cartões em "Meus erros".
// =============================================================

import { db, getProfile } from '../core/db.js';
import { getWords } from '../core/content.js';
import { saveMistakes } from '../core/mistakes.js';
import { connect, lastRun, suggest, translate, warmUp, review as reviewTalk, talk } from '../core/john.js';
import { pickStudyWords } from '../core/talk-words.js';
import { audioMode, canListen, listen, restMic, wakeMic } from '../core/voice-capture.js';
import { leaveVoice, loadVoice, phrases, pickedVoice, pickVoice, speakJohn, unlockPlayer, voiceInfo, VOICES } from '../core/john-voice.js';
import { stop as stopAudio } from '../core/audio.js';
import { esc, icon, mount, onLeave, plural, toast, more } from '../ui.js';

const KEY_PAGE = 'https://aistudio.google.com/apikey';
const LINK_KEY = 'ea-john-chave'; // { key, models }
const MODE_KEY = 'ea-john-modo'; // 'texto' = conversa sem voz, escolhida na tela inicial
const TIME_KEY = 'ea-john-tempo';
const LOG_KEY = 'ea-john-conversa';

const SCENES = [
  { id: 'livre', title: 'Conversa livre', open: [['Hi! Good to see you. How is your day going?', 'Oi! Que bom ver você. Como está indo o seu dia?', [{ en: "It's going well, thanks.", pt: "Está indo bem, obrigado." }, { en: "It's good, but I have a lot of work today.", pt: "Está bom, mas tenho muito trabalho hoje." }, { en: "Pretty good! How about yours?", pt: "Muito bom! E o seu?" }]], ['Hey there! What did you do yesterday?', 'E aí! O que você fez ontem?', [{ en: "I stayed at home.", pt: "Fiquei em casa." }, { en: "I worked all day and then watched a movie.", pt: "Trabalhei o dia todo e depois vi um filme." }, { en: "I had dinner with my family. What about you?", pt: "Jantei com a minha família. E você?" }]], ['Hi! Tell me, what are you working on these days?', 'Oi! Me conta, em que você está trabalhando ultimamente?', [{ en: "I'm studying English.", pt: "Estou estudando inglês." }, { en: "I'm working on a new project at my company.", pt: "Estou trabalhando num projeto novo na minha empresa." }, { en: "I'm learning new things at work. And you?", pt: "Estou aprendendo coisas novas no trabalho. E você?" }]]] },
  { id: 'reuniao', title: 'Reunião de trabalho', open: [["Hi, thanks for joining. I'm Alex. Can you tell me about your project?", 'Oi, obrigado por participar. Eu sou o Alex. Você pode me falar do seu projeto?', [{ en: "Sure. It's going well.", pt: "Claro. Está indo bem." }, { en: "We are on schedule, but we have one small problem.", pt: "Estamos no prazo, mas temos um pequeno problema." }, { en: "Of course. Do you want to start with the schedule?", pt: "Claro. Você quer começar pelo cronograma?" }]]] },
  { id: 'entrevista', title: 'Entrevista de emprego', open: [["Hello, nice to meet you. I'm Jordan. Can you tell me a little about yourself?", 'Olá, prazer em conhecer você. Eu sou o Jordan. Pode me falar um pouco sobre você?', [{ en: "Sure. I'm a hard worker.", pt: "Claro. Sou uma pessoa dedicada." }, { en: "I have five years of experience and I like working in teams.", pt: "Tenho cinco anos de experiência e gosto de trabalhar em equipe." }, { en: "Of course. Should I start with my work experience?", pt: "Claro. Devo começar pela minha experiência de trabalho?" }]]] },
  { id: 'hotel', title: 'Chegada ao hotel', open: [['Good evening, welcome to our hotel. What name is the booking under?', 'Boa noite, bem-vindo ao nosso hotel. Em que nome está a reserva?', [{ en: "It's under Silva.", pt: "Está em nome de Silva." }, { en: "I have a booking for two nights, under Silva.", pt: "Tenho uma reserva de duas noites, em nome de Silva." }, { en: "It's under Silva. Is breakfast included?", pt: "Está em nome de Silva. O café da manhã está incluído?" }]]] },
  { id: 'restaurante', title: 'Restaurante', open: [['Hi, welcome! Here is the menu. Can I get you something to drink?', 'Oi, boas-vindas! Aqui está o cardápio. Posso trazer algo para beber?', [{ en: "Just water, please.", pt: "Só água, por favor." }, { en: "I'd like an orange juice with no ice, please.", pt: "Eu queria um suco de laranja sem gelo, por favor." }, { en: "Yes, please. What do you recommend?", pt: "Sim, por favor. O que você recomenda?" }]]] },
  { id: 'viagem', title: 'No aeroporto', open: [["Hello. I'm sorry, your flight is delayed. Where are you flying to today?", 'Olá. Sinto muito, seu voo está atrasado. Para onde você vai hoje?', [{ en: "I'm flying to New York.", pt: "Vou para Nova York." }, { en: "I'm going to New York and I have a connection there.", pt: "Vou para Nova York e tenho uma conexão lá." }, { en: "To New York. How long is the delay?", pt: "Para Nova York. De quanto tempo é o atraso?" }]]] },
  { id: 'telefone', title: 'Ligação de suporte', open: [['Thank you for calling support. What can I help you with today?', 'Obrigado por ligar para o suporte. Como posso ajudar hoje?', [{ en: "My internet isn't working.", pt: "Minha internet não está funcionando." }, { en: "My internet is very slow since yesterday.", pt: "Minha internet está muito lenta desde ontem." }, { en: "My order didn't arrive. Can you check it, please?", pt: "Meu pedido não chegou. Você pode verificar, por favor?" }]]] },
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

const HOLD = 'Segure o microfone, espere o bip, fale e solte no fim.';
const secs = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1).replace('.', ',')} s` : '?');

export async function renderTalk(root) {
  const [profile, cards, allWords] = await Promise.all([getProfile(), db.getAll('flashcards'), getWords()]);
  const level = profile.startingLevel ?? 'A1';
  const words = pickStudyWords(cards, allWords);
  const saved = read(LOG_KEY);

  // phase: parado | abrindo | ouvindo | pensando | falando | corrigindo
  const s = { view: 'inicio', link: read(LINK_KEY), scene: saved?.scene ?? 'livre', log: Array.isArray(saved?.log) ? saved.log : [], phase: 'parado', error: '', audio: true, typing: false, speaking: false, blocked: false, report: null, checking: false, live: null };
  let turn = 0, mic = null, ctl = null, voice = null, asked = 0;
  const coming = new WeakMap(); // fala do John → tradução e dicas que ainda estão chegando
  const time = read(TIME_KEY) ?? {}; // tempos da última fala, para descobrir o que está lento
  // Desligar o som ou abrir o teclado vale só para a conversa atual: a próxima segue o modo escolhido na tela inicial
  const useMode = () => { const onlyText = read(MODE_KEY) === 'texto'; Object.assign(s, { audio: !onlyText, typing: onlyText || !canListen(), blocked: false }); };
  const scene = () => SCENES.find((x) => x.id === s.scene) ?? SCENES[0];
  const keep = () => write(LOG_KEY, s.log.length ? { scene: s.scene, log: s.log.slice(-60) } : null);

  const leaving = new AbortController();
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
    voice?.cancel(); voice = null;
    s.speaking = false;
    settle();
    s.phase = 'parado';
  };
  const hidden = () => { if (document.hidden && s.view === 'conversa' && s.phase !== 'parado') { halt(); draw(); } };
  document.addEventListener('visibilitychange', hidden);
  onLeave(root, () => { halt(); leaving.abort(); audioMode('auto'); leaveVoice(); document.removeEventListener('visibilitychange', hidden); });

  const fail = (error) => {
    s.phase = 'parado';
    s.error = WHY[error.reason] ?? WHY.falha;
    if (error.reason === 'chave') { s.link = null; write(LINK_KEY, null); s.view = 'inicio'; }
    draw();
  };

  /** Depois que o John fala, é a vez do aluno: o microfone só abre quando ele segurar o botão. */
  const yourTurn = (mine) => () => { if (mine !== turn) return; voice = null; s.speaking = false; s.phase = 'parado'; draw(); };

  /** Voz do John, com aviso quando ela começa e quando o iPhone não deixa sair. */
  const openVoice = (mine, wave = true) => {
    restMic();
    audioMode('playback');
    s.blocked = false;
    loadVoice(voiceChanged);
    return speakJohn({
      slow: level === 'A1' || level === 'A2',
      onStart: () => {
        if (mine !== turn || !wave) return;
        if (asked) { time.wait = performance.now() - asked; asked = 0; write(TIME_KEY, time); }
        s.speaking = true;
        draw(false);
      },
      onBlocked: () => {
        if (mine !== turn) return;
        voice = null;
        s.blocked = true;
        if (s.phase === 'falando') s.phase = s.live ? 'pensando' : 'parado';
        draw();
      },
    });
  };

  const say = (text) => {
    halt();
    const mine = turn;
    voice = openVoice(mine);
    if (!voice) { s.phase = 'parado'; draw(); return; }
    s.phase = 'falando';
    draw();
    phrases(text).forEach((part) => voice.push(part));
    voice.finish(yourTurn(mine));
  };

  /** Segurar o microfone = gravar; soltar = enviar. */
  const release = () => {
    if (s.phase === 'ouvindo') mic?.finish();
    else if (s.phase === 'abrindo') { halt(); s.error = HOLD; draw(); } // soltou antes do bip (ou o iPhone pediu permissão)
  };
  const bindMic = (button) => {
    let held = null;
    button.addEventListener('pointerdown', (event) => {
      if (button.disabled || event.button || (held !== null && (s.phase === 'abrindo' || s.phase === 'ouvindo'))) return;
      held = event.pointerId;
      try { button.setPointerCapture(held); } catch { /* segue sem captura */ }
      hear();
    });
    const up = (event) => { if (event.pointerId === held) { held = null; release(); } };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    // Sem lupa, seleção nem menu do iPhone ao segurar
    button.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    // Teclado e leitor de tela não seguram: um toque começa, outro envia
    button.addEventListener('click', (event) => { if (event.detail === 0 && !button.disabled) { if (s.phase === 'ouvindo') release(); else hear(); } });
  };

  const hear = async () => {
    halt();
    const mine = turn;
    const began = performance.now();
    s.error = '';
    s.phase = 'abrindo';
    draw();
    try {
      mic = listen({
        onReady: () => { if (mine === turn) { time.mic = performance.now() - began; s.phase = 'ouvindo'; draw(); } },
        onLevel: (v) => { if (mine === turn) root.querySelector('#talk-mic')?.style.setProperty('box-shadow', `0 0 0 ${Math.round(4 + v * 22)}px var(--accent-soft)`); },
      });
      const result = await mic.done;
      if (mine !== turn || !result) return;
      mic = null;
      if (!result.audio || result.seconds < 0.4) { s.phase = 'parado'; s.error = HOLD; draw(); return; }
      time.speech = result.seconds * 1000;
      answer(result.audio);
    } catch (error) {
      if (mine !== turn) return;
      mic = null;
      console.warn('[conversa] microfone:', error);
      s.phase = 'parado';
      s.typing = true;
      s.error = error.name === 'NotAllowedError' ? 'O microfone está bloqueado. Libere em Ajustes e abra o app de novo, ou escreva abaixo.' : 'O microfone não respondeu. Tente de novo ou escreva abaixo.';
      draw();
    }
  };

  const add = (text) => {
    const last = s.log.at(-1);
    if (last?.role === 'user') last.content += ` ${text}`; else s.log.push({ role: 'user', content: text });
    keep();
  };

  /** Manda a fala (áudio) ou o que já está escrito. Mostra e fala a resposta enquanto ela chega. */
  const answer = async (audio = null) => {
    halt();
    const mine = turn;
    asked = performance.now();
    let spoken = 0;
    let line = null; // a fala do John, já no histórico; tradução e dicas chegam depois dela
    let ptCame, tipsCame;
    const extras = { pt: new Promise((r) => { ptCame = r; }), tips: new Promise((r) => { tipsCame = r; }) };
    s.error = '';
    s.phase = 'pensando';
    s.live = { heard: '', reply: '', voice: Boolean(audio) };
    if (s.audio) voice = openVoice(mine);
    draw();
    const own = new AbortController();
    ctl = own;
    leaving.signal.addEventListener('abort', () => own.abort(), { once: true });
    const show = ({ heard, reply, whole }) => {
      if (mine !== turn || (heard === s.live.heard && reply === s.live.reply && !whole)) return;
      Object.assign(s.live, { heard: audio ? heard : '', reply });
      // Fala cada frase assim que ela fica completa
      const ready = whole ? reply.length : Math.max(0, ...[...reply.matchAll(/[.!?]+(?=\s)/g)].map((m) => m.index + m[0].length));
      if (voice && ready > spoken && (spoken || whole || ready >= 14) && (!audio || heard)) {
        if (!spoken) s.phase = 'falando';
        for (const part of spoken ? [reply.slice(spoken, ready)] : phrases(reply.slice(0, ready))) voice.push(part);
        spoken = ready;
      }
      if (!whole || !reply || (audio && !heard)) { draw(); return; }
      // Fala completa: vai para o histórico e libera a vez do aluno, sem esperar tradução e dicas
      settle();
      line = s.log.at(-1);
      coming.set(line, extras);
      ctl = null;
      if (voice) { draw(); voice.finish(yourTurn(mine)); } else { s.phase = 'parado'; draw(); }
    };
    const fill = ({ pt, tips }) => {
      if (pt && !line.pt) { line.pt = pt; ptCame(); }
      if (tips?.length) line.tips = tips;
      if (s.log.includes(line)) keep();
    };
    try {
      const result = await talk(s.link, { level, scene: s.scene, words, log: s.log, audio }, { signal: own.signal, onPart: (part) => { if (!line) show(part); else if (part.pt && !line.pt) fill({ pt: part.pt }); } });
      if (!line) {
        if (mine !== turn) return;
        if (audio && !result.heard) { s.live = null; voice?.cancel(); voice = null; s.phase = 'parado'; s.error = 'Não entendi o que você falou. Tente de novo.'; draw(); return; }
        show({ ...result, whole: true });
      }
      fill(result);
      write(TIME_KEY, Object.assign(time, { model: lastRun.model, first: lastRun.first, total: lastRun.total }));
    } catch (error) {
      if (!line && mine === turn) { voice?.cancel(); voice = null; settle(); fail(error); } // com a fala já na tela, tradução e dicas são pedidas de novo se o aluno tocar
    } finally { ptCame(); tipsCame(); if (line) coming.delete(line); }
  };

  /** A transcrição saiu errada: apaga a última fala e a resposta, para falar de novo. */
  const again = () => {
    halt();
    if (s.log.at(-1)?.role === 'assistant') s.log.pop();
    if (s.log.at(-1)?.role === 'user') s.log.pop();
    keep();
    s.error = '';
    draw();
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

  const STATUS = { parado: 'Segure para falar', abrindo: 'Espere o bip…', ouvindo: 'Fale e solte para enviar', pensando: 'John está pensando…', falando: 'John está falando', corrigindo: 'Preparando suas correções…' };

  const views = {
    inicio: () => `
      <div class="ea-hero" style="--mod-ink:#2348D8"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><h1 class="ea-large-title">Conversa com o John</h1></div>
      ${!s.link ? `
      <div class="ea-card">
        <span class="ea-text" style="font-weight:700">Ligar o John (uma vez só)</span>
        <p class="ea-sub" style="margin:0">Grátis, com uma chave do Google:</p>
        <ol class="ea-sub" style="margin:0;padding-left:20px"><li>Abra a página do Google e entre na sua conta.</li><li>Toque em <span lang="en">Create API key</span> e copie a chave.</li><li>Volte aqui e cole abaixo.</li></ol>
        <a class="ea-btn ea-btn-tinted ea-btn-block" href="${KEY_PAGE}" target="_blank" rel="noopener noreferrer">Abrir a página do Google</a>
      </div>
      <form class="ea-card" data-submit="connect">
        <label class="ea-text" for="talk-key" style="font-weight:700">Sua chave</label>
        <input class="ea-input" id="talk-key" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" maxlength="300">
        ${s.error ? `<p class="ea-sub" role="alert" style="margin:0;color:var(--danger)">${esc(s.error)}</p>` : ''}
        <button class="ea-btn ea-btn-filled ea-btn-block" type="submit"${s.checking ? ' disabled' : ''}>${s.checking ? 'Conferindo…' : 'Ligar o John'}</button>
        <p class="ea-foot" style="margin:0">A chave fica só neste aparelho. Não ative cobrança no Google.</p>
      </form>` : `
      ${s.log.some((m) => m.role === 'user') ? `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="resume">${icon('mic', 20)}Continuar: ${esc(scene().title)}</button>` : ''}
      <div class="ea-seg" role="group" aria-label="Como conversar">
        <button data-action="audioMode" data-on="1" aria-pressed="${read(MODE_KEY) !== 'texto'}">Com áudio</button>
        <button data-action="audioMode" data-on="0" aria-pressed="${read(MODE_KEY) === 'texto'}">Só texto</button>
      </div>
      <p class="ea-foot" id="talk-voice" role="status" style="margin:-6px 4px 0" hidden></p>
      <section class="ea-section"><p class="ea-section-title">Sobre o que vamos falar?</p>
        <div class="ea-list">${SCENES.map((x) => `<button class="ea-row" style="width:100%;text-align:left" data-action="start" data-id="${x.id}"><span class="ea-row-text"><span class="ea-row-title" style="display:block">${x.title}</span></span><span class="ea-chev">${icon('chevron', 16)}</span></button>`).join('')}</div>
      </section>
      <p class="ea-foot">Sua voz e a conversa vão para o Google, que pode usá-las para melhorar os produtos dele. Não conte dados pessoais.</p>
      ${more('Ajustes', `<div id="talk-voices" hidden><p class="ea-sub" style="margin:0 0 8px">Voz do John: toque para ouvir</p><div style="display:flex;gap:8px;margin-bottom:14px">${Array.from({ length: VOICES }, (_, i) => `<button class="ea-btn ${i === pickedVoice() ? 'ea-btn-filled' : 'ea-btn-tinted'}" data-action="voice" data-i="${i}" aria-pressed="${i === pickedVoice()}" aria-label="Voz ${i + 1}" style="flex:1;min-width:0;padding-inline:0">${i + 1}</button>`).join('')}</div></div>${time.model ? `<p class="ea-foot">Última fala: microfone abriu em ${secs(time.mic)}, você falou ${secs(time.speech)}, John começou a falar após ${secs(time.wait)} (resposta do Google em ${secs(time.first)}, ${esc(time.model)}).</p>` : ''}
      <button class="ea-btn ea-btn-plain" data-action="forget">Trocar a chave</button>`)}`}`,
    // Casca fixa: só as partes que mudam são redesenhadas, para o teclado não fechar enquanto o John responde
    conversa: () => `
      <div class="ea-progress-top" id="talk-top"></div>
      <div style="display:flex;flex-direction:column;gap:10px"><div id="talk-log" style="display:contents"></div><div id="talk-live" style="display:contents"></div></div>
      <div class="ea-bottom" style="align-items:center;position:sticky;bottom:0;padding:12px 0;background:var(--bg)">
        <div id="talk-tips" style="width:100%"></div>
        <div id="talk-status" style="width:100%"></div>
        <form id="talk-form" data-submit="type" style="display:flex;gap:8px;width:100%" hidden><input class="ea-input" id="talk-say" lang="en" aria-label="Sua resposta em inglês" placeholder="Escreva em inglês" autocomplete="off" enterkeyhint="send" maxlength="1000" style="flex:1;min-width:0"><button class="ea-btn ea-btn-filled" type="submit">Enviar</button></form>
        <button id="talk-mic" aria-label="Segure para falar em inglês" style="width:84px;height:84px;flex:none;border-radius:50%;border:0;display:grid;place-items:center;color:#fff;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none" hidden></button>
        <div id="talk-controls" style="display:flex;flex-direction:column;align-items:center;gap:6px"></div>
      </div>`,
    fim: () => `
      <div class="ea-hero" style="--mod-ink:#2348D8"><a class="ea-back" href="#/estudar">${icon('back', 22)}Estudar</a><h1 class="ea-large-title">Como foi</h1></div>
      <div class="ea-card"><p class="ea-text" style="margin:0">${esc(s.report.summary)}</p></div>
      ${s.report.fixes.length ? `<section class="ea-section"><p class="ea-section-title">O que corrigir</p>${s.report.fixes.map((f) => `<div class="ea-card" style="gap:4px;margin-bottom:10px"><p lang="en" style="margin:0;color:var(--danger);text-decoration:line-through">${esc(f.said)}</p><p lang="en" style="margin:0;color:var(--success);font-weight:700">${esc(f.better)}</p><p class="ea-sub" style="margin:0">${esc(f.why)}</p></div>`).join('')}</section>
      <p class="ea-foot">${plural(s.report.fixes.length, 'correção guardada', 'correções guardadas')} em "Meus erros" para revisar.</p>` : '<p class="ea-sub">Nenhum erro importante nesta conversa.</p>'}
      <button class="ea-btn ea-btn-filled ea-btn-block" data-action="home">Nova conversa</button>`,
  };

  const busy = new Set(); // falas do John com tradução ou dica a caminho
  let tipsFor = null; // fala do John com as dicas abertas
  const working = () => ['abrindo', 'pensando', 'corrigindo'].includes(s.phase);
  const BUBBLE = 'margin:0;max-width:86%;padding:11px 14px;border-radius:18px;overflow-wrap:anywhere;';
  const SMALL = 'min-height:44px;padding:0 10px;font-size:.88rem';
  const mine = (text) => `<p lang="en" style="${BUBBLE}margin-left:auto;background:var(--accent);color:#fff">${esc(text)}</p>`;
  const john = (m, i) => `<div data-john style="${BUBBLE}background:var(--surface)">${s.speaking && (i < 0 || (!s.live && i === s.log.length - 1)) ? '<span class="ea-wave" role="img" aria-label="Áudio tocando"><i></i><i></i><i></i><i></i><i></i></span>' : ''}<p lang="en" style="margin:0">${esc(m.content)}</p>${m.open && m.pt ? `<p class="ea-sub" lang="pt-BR" style="margin:8px 0 0;padding-top:8px;border-top:.5px solid var(--hairline)">${esc(m.pt)}</p>` : ''}</div>
    ${i < 0 ? '' : `<div style="display:flex;margin:-8px 0 0"><button class="ea-btn ea-btn-plain" style="${SMALL}" data-action="translate" data-i="${i}" aria-expanded="${Boolean(m.open && m.pt)}"${busy.has(m) ? ' disabled' : ''}>${busy.has(m) ? 'Traduzindo…' : m.open && m.pt ? 'Ocultar tradução' : 'Traduzir'}</button></div>`}`;

  const loading = () => (voiceInfo.state === 'carregando' ? 'Preparando a voz do John…' : '');
  /** Só mexe na tela quando o conteúdo mudou: numa conversa longa, redesenhar tudo a cada palavra pesava. */
  const put = (el, html) => { if (el.shown !== html) { el.shown = html; el.innerHTML = html; } };
  const voiceChanged = () => {
    if (s.view === 'conversa') { if (s.phase === 'falando') draw(false); return; }
    const note = root.querySelector('#talk-voice');
    if (!note) return;
    note.textContent = voiceInfo.natural === 'baixando' && voiceInfo.progress ? `Baixando a voz natural do John… ${Math.round(voiceInfo.progress * 100)}% (96 MB, só uma vez)` : '';
    note.hidden = !note.textContent || read(MODE_KEY) === 'texto';
    root.querySelector('#talk-voices').hidden = voiceInfo.natural !== 'pronta';
  };
  const prepareVoice = () => { if (s.link && read(MODE_KEY) !== 'texto') loadVoice(voiceChanged); voiceChanged(); };

  const paintTalk = () => {
    const part = (id) => root.querySelector(`#talk-${id}`);
    const live = s.live;
    const last = s.log.at(-1);
    const waiting = s.phase === 'parado' && last?.role === 'user';
    const canRedo = !live && !s.typing && !working() && last?.role === 'assistant' && s.log.at(-2)?.role === 'user';
    put(part('top'), `<button class="ea-back" data-action="exit">${icon('back', 22)}Sair</button><strong style="flex:1;text-align:center">${esc(scene().title)}</strong>
      <button class="ea-btn ea-btn-tinted" style="min-height:44px;padding:0 14px" data-action="review"${s.log.some((m) => m.role === 'user') && !working() && !live ? '' : ' disabled'}>Corrigir</button>`);
    put(part('log'), s.log.map((m, i) => (m.role === 'user' ? mine(m.content) : john(m, i))).join(''));
    put(part('live'), (live ? (live.voice ? mine(live.heard || '…') : '') + john({ content: live.reply || '…' }, -1) : ''));
    const status = waiting ? 'O John ainda não respondeu.' : s.typing && s.phase === 'parado' ? '' : s.phase === 'falando' && !s.speaking ? loading() || 'John está pensando…' : STATUS[s.phase];
    put(part('status'), `${s.error ? `<p class="ea-sub" role="alert" style="margin:0;text-align:center;color:var(--danger)">${esc(s.error)}</p>` : status ? `<p class="ea-sub" role="status" style="margin:0;text-align:center">${status}</p>` : ''}
      ${s.blocked && !live ? `<button class="ea-btn ea-btn-filled ea-btn-block" data-action="playBlocked">${icon('speaker', 20)}Tocar a voz do John</button>` : ''}
      ${waiting ? '<button class="ea-btn ea-btn-tinted ea-btn-block" data-action="retry" style="margin-top:10px">Pedir a resposta</button>' : ''}`);
    // Dicas: painel flutuante acima dos controles, só depois do toque em "Dica de resposta"
    const canTip = !live && !['pensando', 'corrigindo'].includes(s.phase) && last?.role === 'assistant';
    const asking = busy.has('tips');
    const open = canTip && tipsFor === last && last.tips;
    put(part('tips'), !canTip ? '' : !open ? `<button class="ea-btn ea-btn-tinted" style="display:flex;margin:0 auto;min-height:44px" data-action="tips"${asking ? ' disabled' : ''}>${icon('bulb', 18)}${asking ? 'Pensando em dicas…' : 'Dica de resposta'}</button>` : `
      <div class="ea-card" role="group" aria-label="Dicas de resposta" style="gap:0;padding:6px 14px;max-height:38dvh;overflow-y:auto;box-shadow:0 8px 28px rgba(21,32,59,.18)">
        <div style="display:flex;align-items:center"><span class="ea-foot" style="flex:1">${s.typing ? 'Toque para usar' : 'Leia em voz alta ou toque para enviar'}</span><button class="ea-icon-btn" data-action="closeTips" aria-label="Fechar dicas">${icon('xmark', 18)}</button></div>
        ${last.tips.map((t, i) => `<div style="display:flex;align-items:center;gap:8px;border-top:.5px solid var(--hairline)"><button data-action="useTip" data-i="${i}" style="flex:1;min-width:0;min-height:44px;padding:9px 0;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer"><span lang="en" style="display:block;font-weight:600">${esc(t.en)}</span><span class="ea-sub" style="display:block">${esc(t.pt)}</span></button><button class="ea-icon-btn" data-action="hearTip" data-i="${i}" aria-label="Ouvir: ${esc(t.en)}">${icon('speaker', 18)}</button></div>`).join('')}
      </div>`);
    part('form').hidden = !s.typing;
    part('form').querySelector('button').disabled = working() || Boolean(live);
    const listening = s.phase === 'ouvindo';
    // O botão nunca é recriado: senão o dedo que está segurando se perderia
    const button = part('mic');
    button.hidden = s.typing;
    button.disabled = ['pensando', 'corrigindo'].includes(s.phase);
    button.style.background = listening ? 'var(--danger)' : 'var(--accent)';
    button.style.opacity = button.disabled ? 0.45 : 1;
    if (!listening) button.style.boxShadow = '';
    const option = (action, label) => `<button class="ea-btn ea-btn-plain" style="${SMALL}" data-action="${action}">${label}</button>`;
    put(part('controls'), open ? '' : `<div style="display:flex;flex-wrap:wrap;justify-content:center${listening || s.phase === 'abrindo' ? ';visibility:hidden' : ''}">${canRedo ? option('again', 'Refazer fala') : ''}${option('sound', s.audio ? 'Desligar som' : 'Ligar som')}${canListen() ? option('input', s.typing ? 'Falar' : 'Escrever') : ''}</div>`);
  };

  const handlers = {
    tips: async () => {
      const m = s.log.at(-1);
      if (m?.role !== 'assistant' || busy.has('tips')) return;
      halt(); // fecha o microfone enquanto o aluno lê
      s.error = '';
      tipsFor = m;
      if (!m.tips) {
        busy.add('tips');
        draw();
        try { await coming.get(m)?.tips; m.tips ??= await suggest(s.link, { level, scene: s.scene, log: s.log }, leaving.signal); } catch (error) { if (!leaving.signal.aborted) toast(error.reason === 'limite' ? WHY.limite : 'Não consegui pensar em dicas agora. Tente de novo.'); }
        busy.delete('tips');
        if (leaving.signal.aborted) return;
        if (s.log.includes(m)) keep();
      }
      if (s.view === 'conversa') draw();
    },
    closeTips: () => { tipsFor = null; draw(false); },
    voice: (el) => {
      pickVoice(el.dataset.i);
      root.querySelectorAll('[data-action=voice]').forEach((b) => {
        b.classList.toggle('ea-btn-filled', b === el);
        b.classList.toggle('ea-btn-tinted', b !== el);
        b.setAttribute('aria-pressed', b === el);
      });
      const sample = speakJohn();
      sample.push("Hi, I'm John! It's so nice to talk to you today.");
      sample.finish(() => {});
    },
    hearTip: (el) => {
      const tip = s.log.at(-1)?.tips?.[el.dataset.i];
      if (!tip) return;
      halt();
      const mine = turn;
      voice = openVoice(mine, false);
      draw(false);
      voice?.push(tip.en);
      voice?.finish(() => { if (mine === turn) voice = null; }); // não abre o microfone: o aluno ainda está escolhendo
    },
    useTip: (el) => {
      const tip = s.log.at(-1)?.tips?.[el.dataset.i];
      if (!tip || working()) return;
      tipsFor = null;
      if (s.typing) { const field = root.querySelector('#talk-say'); field.value = tip.en; draw(); field.focus(); return; }
      halt();
      add(tip.en);
      answer();
    },
    translate: async (el) => {
      const m = s.log[el.dataset.i];
      if (!m || busy.has(m)) return;
      if (m.pt) { m.open = !m.open; keep(); draw(false); return; }
      busy.add(m);
      draw(false);
      try { await coming.get(m)?.pt; m.pt ||= await translate(s.link, m.content, leaving.signal); m.open = true; } catch { if (!leaving.signal.aborted) toast('Não consegui traduzir agora. Tente de novo.'); }
      busy.delete(m);
      if (leaving.signal.aborted) return;
      keep();
      if (s.view === 'conversa') draw(false);
    },
    audioMode: (el) => { write(MODE_KEY, el.dataset.on === '1' ? 'voz' : 'texto'); draw(); },
    sound: () => {
      s.audio = !s.audio;
      s.blocked = false;
      if (!s.audio) { // cala o John na hora, sem perder o texto que ainda está chegando
        voice?.cancel(); voice = null;
        s.speaking = false;
        if (s.phase === 'falando') s.phase = s.live ? 'pensando' : 'parado';
        draw(false);
        return;
      }
      const last = s.log.at(-1);
      if (!s.live && !working() && last?.role === 'assistant') say(last.content); else { unlockPlayer(); draw(false); }
    },
    playBlocked: () => { const line = s.log.findLast((m) => m.role === 'assistant'); if (line && !s.live) say(line.content); },
    input: () => {
      if (s.phase === 'ouvindo' || s.phase === 'abrindo') halt();
      s.typing = !s.typing || !canListen();
      s.error = '';
      if (!s.typing) wakeMic();
      draw();
      if (s.typing) root.querySelector('#talk-say')?.focus();
    },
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
      const [line, pt, tips] = open[Math.floor(Math.random() * open.length)];
      Object.assign(s, { view: 'conversa', scene: el.dataset.id, log: [{ role: 'assistant', content: line, pt, tips }], error: '', report: null });
      useMode();
      keep();
      if (s.audio) say(line); else draw();
    },
    resume: () => { warmUp(); useMode(); prepareVoice(); if (canListen()) wakeMic(); s.view = 'conversa'; s.error = ''; const last = s.log.at(-1); if (s.audio && last?.role === 'assistant') say(last.content); else { if (s.audio) unlockPlayer(); draw(); } },
    type: () => { const field = root.querySelector('#talk-say'); const text = field.value.trim(); if (text && !s.live && !working()) { field.value = ''; halt(); add(text); answer(); } },
    again,
    retry: () => answer(),
    review,
    exit: () => { halt(); s.view = 'inicio'; s.error = ''; draw(); },
    home: () => { s.view = 'inicio'; draw(); },
  };
  /** scroll = false: mudou algo no meio da conversa (tradução), não pula para o fim. */
  const draw = (scroll = true) => {
    if (s.view !== 'conversa') { mount(root, views[s.view](), handlers); if (s.view === 'inicio') prepareVoice(); return; }
    if (!root.querySelector('#talk-log')) { mount(root, views.conversa(), handlers); const button = root.querySelector('#talk-mic'); button.innerHTML = icon('mic', 36); bindMic(button); }
    paintTalk();
    if (scroll) scrollTo(0, document.body.scrollHeight);
  };
  draw();
}
