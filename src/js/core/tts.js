// =============================================================
//  tts.js — Voz do iPhone em inglês americano (plano B do áudio)
//  Mesma solução usada no app Rumo:
//   - escolhe a melhor voz em inglês instalada (Premium > Aprimorada > padrão);
//   - descarta as vozes robóticas/"de brincadeira" do iOS (Albert, Zarvox, Fred...);
//   - fala frase por frase, com pausas reais entre as sentenças;
//   - ajusta o texto para soar como um nativo diria (símbolos, siglas).
//  A fonte principal são os áudios neurais Kokoro pré-gerados (audio.js);
//  esta voz só entra quando a frase não tem áudio gravado.
// =============================================================

// Vozes "novidade" do iOS/macOS: soam robóticas e nunca devem ser usadas
const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley|deranged|hysterical|pipe organ)\b/i;
// Vozes conhecidas por soarem naturais
const NATURAL = /\b(ava|zoe|samantha|allison|susan|evan|nathan|joelle|noelle|tom|aaron|nicky|alex|serena|daniel|kate|oliver|jenny|aria|guy|michelle|libby|sonia|ryan)\b/i;

let voices = [];
let voice = null;
let rate = 1;

/** Nota de cada voz: quanto maior, mais natural. Vozes fora do inglês ficam de fora. */
function score(v) {
  const id = `${v.name} ${v.voiceURI ?? ''}`.toLowerCase();
  if (!/^en(-|_|$)/i.test(v.lang)) return -1e6;
  if (NOVELTY.test(id) || /eloquence/.test(id)) return -1000;
  let s = 0;
  if (/premium/.test(id)) s += 120;
  else if (/enhanced|aprimorad|natural|neural|online/.test(id)) s += 80;
  if (NATURAL.test(id)) s += 30;
  if (/google us english|microsoft .*online/.test(id)) s += 50;
  if (/compact|espeak/.test(id)) s -= 40;
  // Inglês americano é o padrão do app
  if (/en[-_]us/i.test(v.lang)) s += 12;
  else if (/en[-_]gb/i.test(v.lang)) s += 6;
  if (v.localService) s += 6; // voz instalada no aparelho: funciona offline
  return s;
}

/** Carrega e ordena as vozes, da mais natural para a pior. */
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  voices = speechSynthesis.getVoices().filter((v) => score(v) > -1e6).sort((a, b) => score(b) - score(a));
  voice = voices.find((v) => score(v) > -1000) ?? null;
}

if ('speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

/** Texto → fala natural: símbolos e siglas como um nativo diria. */
export function normalizeForSpeech(text) {
  return String(text)
    .replace(/\$\s?([\d,.]+)/g, (m, n) => `${n} dollars`)
    .replace(/€\s?([\d,.]+)/g, (m, n) => `${n} euros`)
    .replace(/(\d)\s?%/g, '$1 percent')
    .replace(/\bID\b/g, 'I.D.')
    .replace(/\s*·\s*/g, ', ')
    .replace(/_{2,}/g, ' blank ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Define a velocidade: 1 (normal) ou 0.75 (devagar). */
export function setRate(value) {
  rate = value === 0.75 ? 0.75 : 1;
}

export function getRate() {
  return rate;
}

/** Fala um texto em inglês, frase por frase. Devolve false se o aparelho não tiver voz. */
export function speak(text, { onEnd } = {}) {
  if (!('speechSynthesis' in window) || !text) return false;
  hush();
  if (!voice) loadVoices();
  const clean = normalizeForSpeech(text);
  const parts = clean.match(/[^.!?]+[.!?]*/g) ?? [clean];
  parts.forEach((part, i) => {
    const utterance = new SpeechSynthesisUtterance(part.trim());
    utterance.lang = voice?.lang ?? 'en-US';
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    utterance.pitch = 1;
    utterance.volume = 1;
    if (onEnd && i === parts.length - 1) utterance.onend = onEnd;
    speechSynthesis.speak(utterance);
  });
  // O iOS às vezes pausa a fila depois de um tempo; garante a retomada
  try {
    if (speechSynthesis.paused) speechSynthesis.resume();
  } catch {
    /* sem ação */
  }
  return true;
}

/** Cancelar sem nada tocando pode travar a próxima fala no iPhone: só cancela quando precisa. */
function hush() {
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
}

/**
 * Fala em partes, à medida que o texto chega. push(frase) põe na fila; finish(onEnd) avisa quando acabar.
 * O iPhone pode engolir a voz sem avisar: se nenhuma frase começar, tenta mais uma vez e depois chama onBlocked.
 * onStart: a voz começou a sair. Devolve null sem voz no aparelho.
 */
export function speakLive({ onStart, onBlocked } = {}) {
  if (!('speechSynthesis' in window)) return null;
  hush();
  if (!voice) loadVoices();
  const said = [];
  let waiting = 0, chars = 0, began = false, heard = false, retried = false, idle = 0, mute = 0, onEnd = null, closedAt = 0, round = 0, queue = null;
  const stopAll = () => { clearInterval(timer); round += 1; onEnd = null; };
  const close = () => { const fn = onEnd; stopAll(); fn?.(); };
  const utter = (clean) => {
    const mine = round;
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = voice?.lang ?? 'en-US';
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    waiting += 1;
    let over = false;
    utterance.onstart = () => { if (mine === round && !began) { began = true; closedAt = Date.now(); onStart?.(); } };
    utterance.onend = utterance.onerror = (event) => {
      if (over || mine !== round) return;
      over = true;
      if (event?.type === 'error' && !began) return; // não saiu: o relógio abaixo tenta de novo
      waiting -= 1;
      check(0);
    };
    said.push(utterance); // guardar a referência evita que o Safari descarte a fala no meio
    speechSynthesis.speak(utterance);
  };
  const check = (step = 150) => {
    const talking = speechSynthesis.speaking || speechSynthesis.pending;
    if (!began && waiting > 0) {
      mute += step;
      if (mute < (talking ? 5000 : 1500)) return;
      if (retried) { stopAll(); hush(); onBlocked?.(); return; }
      retried = true;
      mute = 0;
      queue = said.splice(0).map((u) => u.text); // o que chegar nesse intervalo entra no fim da fila
      round += 1;
      hush();
      const mine = round;
      setTimeout(() => { if (mine !== round) return; const all = queue; queue = null; waiting = 0; all.forEach(utter); }, 200);
      return;
    }
    if (!onEnd) return;
    if (waiting <= 0) { close(); return; }
    if (talking) { heard = true; idle = 0; } else idle += step;
    if (idle >= (heard ? 450 : 2500) || Date.now() - closedAt > 4000 + chars * 110) close();
  };
  const timer = setInterval(check, 150);
  return {
    push(text) {
      const clean = normalizeForSpeech(text);
      if (!clean) return;
      chars += clean.length;
      if (queue) queue.push(clean); else utter(clean);
    },
    finish(fn) { onEnd = fn; closedAt = Date.now(); check(0); },
    cancel() { stopAll(); hush(); },
  };
}

/** Chamar dentro de um toque: o iPhone só deixa a voz sair sozinha depois que ela já foi usada num gesto. */
export function unlockVoice() {
  if (!('speechSynthesis' in window) || speechSynthesis.speaking) return;
  const silent = new SpeechSynthesisUtterance(' ');
  silent.volume = 0;
  speechSynthesis.speak(silent);
}

export function stop() {
  if ('speechSynthesis' in window) hush();
}

/** Qualidade da voz em uso, para a tela de diagnóstico. */
export function voiceQuality(v = voice) {
  if (!v) return null;
  const id = `${v.name} ${v.voiceURI ?? ''}`.toLowerCase();
  if (/premium/.test(id)) return 'Premium';
  if (/enhanced|aprimorad|natural|neural|online/.test(id)) return 'Aprimorada';
  return 'Padrão';
}

/** Nome da voz em uso (para a tela de diagnóstico). */
export function voiceName() {
  if (!voice) loadVoices();
  return voice ? `${voice.name} · ${voiceQuality()}` : null;
}
