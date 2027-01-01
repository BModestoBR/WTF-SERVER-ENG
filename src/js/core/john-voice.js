// =============================================================
//  john-voice.js — A voz do John, gerada no aparelho (v1.35)
//  A voz embutida do iPhone podia ficar muda sem avisar. Esta é gerada
//  pelo app (pasta voz/) e sai pelo player comum, como as frases gravadas.
//  Se ela não carregar, cai para a voz do iPhone (tts.js).
// =============================================================

import { normalizeForSpeech, speakLive } from './tts.js';

const IDLE_MS = 2 * 60 * 1000; // fora da conversa por esse tempo: libera a memória
const RETRY_MS = 30 * 1000;
const PICK_KEY = 'ea-john-voz'; // 0 a 4
const TRY_KEY = 'ea-john-voz-falhas'; // quantas vezes a voz natural não aguentou neste aparelho
const MAX_TRIES = 2;
/**
 * state: parada | carregando | pronta | falhou (há alguma voz para usar?).
 * natural: parada | baixando | pronta | falhou. progress vai de 0 a 1 no download em andamento.
 */
export const voiceInfo = { state: 'parada', natural: 'parada', progress: 0 };

let worker = null, next = null, nextId = 0, idle = null, onChange = null, failedAt = -RETRY_MS, lightFailedAt = -RETRY_MS, slowRuns = 0;
const jobs = new Map(); // id → { from, resolve, reject }
const store = { get: (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem espaço */ } } };

const set = (info) => { Object.assign(voiceInfo, info); onChange?.(); };
const close = (w) => { w?.terminate(); for (const [id, job] of jobs) if (job.from === w) { jobs.delete(id); job.reject(new Error('voz')); } };

/** Liga um dos geradores. hooks: ready, fail(motivo), progress(0 a 1), opening. */
function start(file, hooks) {
  let w;
  try { w = new Worker(file, { type: 'module' }); } catch (error) { setTimeout(() => hooks.fail(error)); return null; }
  w.onerror = (event) => { event.preventDefault?.(); hooks.fail(event.message); };
  w.onmessage = ({ data }) => {
    if (data.ready) hooks.ready();
    else if (data.failed) hooks.fail(data.failed);
    else if (data.opening) hooks.opening?.();
    else if ('progress' in data) hooks.progress?.(data.progress);
    else {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.wav) { job?.resolve(new Blob([data.wav], { type: 'audio/wav' })); hooks.made?.(data); } else { job?.reject(new Error(data.error)); hooks.fail(data.error); }
    }
  };
  return w;
}
const moved = (value) => value - voiceInfo.progress >= 0.01;

/** Voz leve: já fala enquanto a natural baixa e fica de reserva se o aparelho não aguentar. */
function startLight() {
  if (worker) return;
  set({ state: 'carregando' });
  worker = start('voz/voz.js', {
    ready: () => { set({ state: 'pronta' }); startNatural(); },
    fail: (why) => { console.warn('[voz do John]', why); close(worker); worker = null; lightFailedAt = performance.now(); set({ state: 'falhou' }); startNatural(); },
  });
}

function startNatural() {
  if (next || voiceInfo.natural === 'pronta' || store.get(TRY_KEY) >= MAX_TRIES || performance.now() - failedAt < RETRY_MS) return;
  set({ natural: 'baixando', progress: 0 });
  let opening = false;
  addEventListener('pagehide', () => { if (opening) store.set(TRY_KEY, store.get(TRY_KEY) - 1); }, { once: true }); // o aluno fechou o app: não foi falha
  const mine = start('voz/natural.js', {
    progress: (value) => { if (moved(value)) set({ progress: value }); },
    // Se o iPhone fechar a página por falta de memória, a marca fica e a voz leve assume
    opening: () => { opening = true; store.set(TRY_KEY, store.get(TRY_KEY) + 1); set({ progress: 0 }); },
    ready: () => {
      opening = false;
      store.set(TRY_KEY, 0);
      const old = worker === mine ? null : worker; // a leve, se estava falando enquanto esta baixava
      worker = mine;
      next = null;
      slowRuns = 0;
      if (old) { const wait = setInterval(() => { if (![...jobs.values()].some((j) => j.from === old)) { clearInterval(wait); close(old); } }, 1000); }
      set({ state: 'pronta', natural: 'pronta', progress: 1 });
    },
    made: ({ ms, seconds }) => {
      // Aparelho lento demais: a fala ficaria picotada
      slowRuns = seconds > 1.5 && ms / 1000 > seconds ? slowRuns + 1 : 0;
      if (slowRuns >= 3) { store.set(TRY_KEY, MAX_TRIES); lost('lenta demais'); }
    },
    fail: (why) => { if (voiceInfo.natural === 'pronta') store.set(TRY_KEY, store.get(TRY_KEY) + 1); lost(why); },
  });
  const lost = (why) => {
    console.warn('[voz natural]', why, opening ? '(ao abrir)' : '');
    failedAt = performance.now();
    next = null;
    const current = worker === mine;
    if (current) worker = null;
    close(mine);
    set({ natural: 'falhou', progress: 0, ...(current && { state: 'parada' }) });
    if (current) startLight();
  };
  next = mine;
}

/** Os arquivos da voz natural já estão no aparelho? */
const saved = async () => { try { return Boolean(await caches.match(new URL('voz/natural/vocoder.onnx', location.href).href)); } catch { return false; } };

let checking = false;
/** Começa a carregar (na primeira vez, baixa os arquivos). watch é chamado a cada mudança. */
export async function loadVoice(watch) {
  if (watch) onChange = watch;
  clearTimeout(idle);
  if (worker) { if (voiceInfo.state === 'pronta') startNatural(); return; }
  if (checking || next || performance.now() - lightFailedAt < RETRY_MS) return;
  checking = true;
  set({ state: 'carregando' });
  navigator.storage?.persist?.().catch(() => {});
  const natural = store.get(TRY_KEY) < MAX_TRIES && await saved();
  checking = false;
  // Já baixada: vai direto para ela. Se falhar, a leve assume.
  if (natural) { startNatural(); if (next) { worker = next; return; } }
  startLight();
}

/** Saiu da conversa: para de avisar e, depois de um tempo, libera a memória. */
export function leaveVoice() {
  onChange = null;
  clearTimeout(idle);
  idle = setTimeout(function rest() {
    if (next && next !== worker) { idle = setTimeout(rest, IDLE_MS); return; } // ainda baixando
    close(worker); close(next);
    worker = next = null;
    set({ state: 'parada', natural: 'parada', progress: 0 });
  }, IDLE_MS);
}

export const VOICES = 5;
export const pickedVoice = () => Math.min(VOICES - 1, store.get(PICK_KEY));
export const pickVoice = (n) => store.set(PICK_KEY, n);

const make = async (text, slow, quick) => {
  for (let i = 0; !worker && i < 100; i++) { // ainda escolhendo qual voz abrir
    await loadVoice();
    if (!worker && voiceInfo.state === 'falhou' && !next) break;
    if (!worker) await new Promise((r) => { setTimeout(r, 50); });
  }
  if (!worker) throw new Error('voz');
  const from = worker;
  nextId += 1;
  const id = nextId;
  return new Promise((resolve, reject) => {
    jobs.set(id, { from, resolve, reject });
    from.postMessage({ id, text, slow, quick, voice: pickedVoice() });
  });
};

// Um player só: o iPhone o libera num toque e, a partir daí, ele toca sozinho
let player = null, free = false, owner = null;
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
/** Chamar dentro de um toque. */
export function unlockPlayer() {
  player ??= Object.assign(new Audio(), { preload: 'auto' });
  if (free || owner?.playing) return;
  player.src = SILENCE;
  player.play().then(() => { free = true; }, () => {});
}

/** Divide para a voz começar logo e soar natural: a primeira frase sozinha, o resto junto. */
export function phrases(text) {
  const end = /^.{14,}?[.!?]+(?=\s)/s.exec(text)?.[0].length ?? text.length;
  return [text.slice(0, end), text.slice(end)].filter((t) => t.trim());
}

/**
 * Mesmo uso de speakLive: push(frase), finish(aoTerminar), cancel().
 * onStart: a voz começou a sair; onBlocked: o iPhone não deixou tocar.
 */
export function speakJohn({ slow = false, onStart, onBlocked } = {}) {
  unlockPlayer();
  owner?.cancel();
  loadVoice();
  const list = []; // { text, sound }
  let at = 0, closed = null, over = false, began = false, plan = null, url = null;
  const clean = () => { if (url) URL.revokeObjectURL(url); url = null; };
  const stop = () => { over = true; me.playing = false; clean(); if (owner === me) owner = null; };
  const play = (blob) => new Promise((resolve, reject) => {
    clean();
    url = URL.createObjectURL(blob);
    player.onended = resolve;
    player.onerror = () => reject(new Error('som'));
    player.onpause = () => { if (!over && !player.ended) setTimeout(() => { if (!over && player.paused && !player.ended) resolve(); }, 400); }; // ligação ou fone desconectado
    player.src = url;
    player.play().then(() => { free = true; if (!began && !over) { began = true; onStart?.(); } }, reject);
  });
  const run = async () => {
    if (me.playing || over || plan) return;
    me.playing = true;
    while (!over && at < list.length) {
      const item = list[at];
      let blob;
      try { blob = await item.sound; } catch {
        if (over) return;
        // Sem a voz própria (primeiro uso sem internet, aparelho antigo): voz do iPhone
        me.playing = false;
        plan = speakLive({ onStart: () => { if (!began) { began = true; onStart?.(); } }, onBlocked: () => { stop(); onBlocked?.(); } });
        if (!plan) { stop(); onBlocked?.(); return; }
        list.slice(at).forEach((x) => plan.push(x.text));
        if (closed) plan.finish(() => { const fn = closed; stop(); fn(); });
        return;
      }
      if (over) return;
      try { await play(blob); } catch (error) {
        if (over) return;
        console.warn('[voz do John] não tocou:', error);
        free = false;
        stop();
        onBlocked?.();
        return;
      }
      at += 1;
    }
    me.playing = false;
    if (!over && closed) { const fn = closed; stop(); fn(); }
  };
  const me = {
    playing: false,
    push(text) {
      const ready = normalizeForSpeech(text);
      if (!/[\p{L}\p{N}]/u.test(ready) || over) return;
      if (plan) { plan.push(ready); return; }
      const sound = make(ready, slow, !list.length).catch((error) => { if (over) throw error; return make(ready, slow, true); }); // a voz caiu: tenta com a outra
      sound.catch(() => {});
      list.push({ text: ready, sound });
      run();
    },
    finish(fn) {
      if (over) return;
      closed = fn;
      if (plan) plan.finish(() => { stop(); fn(); }); else run();
    },
    cancel() {
      if (over) return;
      stop();
      plan?.cancel();
      player?.pause();
      if (list.length > at) { jobs.forEach((j) => j.reject(new Error('parou'))); jobs.clear(); worker?.postMessage({ clear: true }); }
    },
  };
  owner = me;
  return me;
}
