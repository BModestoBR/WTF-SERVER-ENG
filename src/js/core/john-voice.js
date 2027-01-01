// =============================================================
//  john-voice.js — A voz do John, gerada no aparelho (v1.34)
//  A voz embutida do iPhone podia ficar muda sem avisar. Esta é gerada
//  pelo app (pasta voz/) e sai pelo player comum, como as frases gravadas.
//  Se ela não carregar, cai para a voz do iPhone (tts.js).
// =============================================================

import { normalizeForSpeech, speakLive } from './tts.js';

const IDLE_MS = 2 * 60 * 1000; // fora da conversa por esse tempo: libera a memória
/** state: parada | carregando | pronta | falhou. progress vai de 0 a 1 no primeiro download. */
export const voiceInfo = { state: 'parada', progress: 0 };

let worker = null, nextId = 0, idle = null, onChange = null;
const jobs = new Map(); // id → { resolve, reject }

const set = (state, progress = voiceInfo.progress) => { Object.assign(voiceInfo, { state, progress }); onChange?.(); };
const drop = (reason) => { worker?.terminate(); worker = null; jobs.forEach((j) => j.reject(reason)); jobs.clear(); };

/** Começa a carregar (na primeira vez, baixa 24 MB). watch é chamado a cada mudança de estado. */
export function loadVoice(watch) {
  if (watch) onChange = watch;
  clearTimeout(idle);
  if (worker) return;
  set('carregando', 0);
  const fail = (why) => { console.warn('[voz do John]', why); drop(new Error('voz')); set('falhou'); };
  try { worker = new Worker('voz/voz.js', { type: 'module' }); } catch (error) { fail(error); return; }
  worker.onerror = (event) => { event.preventDefault?.(); fail(event.message); };
  worker.onmessage = ({ data }) => {
    if (data.ready) set('pronta', 1);
    else if (data.failed) fail(data.failed);
    else if ('progress' in data) { if (data.progress - voiceInfo.progress >= 0.02) set('carregando', data.progress); }
    else {
      const job = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.wav) job?.resolve(new Blob([data.wav], { type: 'audio/wav' })); else job?.reject(new Error(data.error));
    }
  };
}

/** Saiu da conversa: para de avisar e, depois de um tempo, libera a memória. */
export function leaveVoice() {
  onChange = null;
  clearTimeout(idle);
  idle = setTimeout(() => { drop(new Error('voz')); set('parada', 0); }, IDLE_MS);
}

const make = (text, slow) => new Promise((resolve, reject) => {
  loadVoice();
  if (!worker) { reject(new Error('voz')); return; }
  nextId += 1;
  jobs.set(nextId, { resolve, reject });
  worker.postMessage({ id: nextId, text, slow });
});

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

/**
 * Mesmo uso de speakLive: push(frase), finish(aoTerminar), cancel().
 * onStart: a voz começou a sair; onBlocked: o iPhone não deixou tocar.
 */
export function speakJohn({ slow = false, onStart, onBlocked } = {}) {
  unlockPlayer();
  owner?.cancel();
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
      const sound = make(ready, slow);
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
      if (list.length > at) { jobs.clear(); worker?.postMessage({ clear: true }); }
    },
  };
  owner = me;
  return me;
}
