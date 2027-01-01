// =============================================================
//  voice-capture.js — Ouve uma fala pelo microfone (v1.29)
//  Começa a gravar, percebe quando o aluno terminou e devolve um WAV
//  mono de 16 kHz, sem silêncio sobrando e com volume ajustado.
//  v1.30: avisa já na primeira pausa (a resposta é adiantada) e se
//  adapta ao barulho do lugar. O áudio fica só na memória.
// =============================================================

const RATE = 16000;
const PAUSE_MS = 800;     // primeira pausa: já adianta o pedido
const SILENCE_MS = 1700;  // pausa que encerra a fala (folgada: quem aprende pensa no meio da frase)
const VOICED_MS = 120;    // som seguido que conta como voz (um estalo não conta)
const WINDOW_MS = 4000;
const NO_SPEECH_MS = 12000;
const MAX_MS = 45000;

export const canListen = () => Boolean(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));

/**
 * Acompanha o volume e diz o que mudou: null | 'pausa' | 'voltou' | 'fim' | 'nada'.
 * O ruído de fundo é o volume mais baixo dos últimos segundos: a voz tem vales entre as sílabas, o ruído não.
 */
export function speechDetector() {
  const recent = [];
  let speech = 0, voiced = 0, quiet = 0, total = 0, started = false, paused = false;
  const step = (level, ms) => {
    total += ms;
    recent.push(level);
    if (recent.length * ms > WINDOW_MS) recent.shift();
    const low = [...recent].sort((a, b) => a - b)[Math.floor(recent.length * 0.15)];
    const floor = total < 1500 ? Math.min(low, 0.02) : low;
    const loud = level > Math.max(0.004, floor * 2.2, speech * 0.15);
    voiced = loud ? voiced + ms : 0;
    if (loud) speech += (level - speech) * (speech ? 0.2 : 1);
    if (voiced < VOICED_MS) {
      quiet += ms;
      if (!started) { if (!loud) speech = 0; return total >= NO_SPEECH_MS ? 'nada' : null; }
      if (quiet >= SILENCE_MS || total >= MAX_MS) return 'fim';
      if (quiet >= PAUSE_MS && !paused) { paused = true; return 'pausa'; }
      return null;
    }
    started = true;
    quiet = 0;
    if (total >= MAX_MS) return 'fim';
    if (paused) { paused = false; return 'voltou'; }
    return null;
  };
  step.voice = () => voiced >= VOICED_MS;
  return step;
}

/** Junta os pedaços e reduz para 16 kHz pela média das amostras. */
export function toWav(chunks, rate) {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  const step = Math.max(1, rate / RATE);
  const count = Math.floor(all.length / step);
  // Voz baixa: aumenta até 10 vezes, sem estourar
  let peak = 0;
  for (const v of all) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0.002 ? Math.max(1, Math.min(10, 0.8 / peak)) : 1;
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const tag = (pos, s) => [...s].forEach((ch, i) => view.setUint8(pos + i, ch.charCodeAt(0)));
  const outRate = Math.round(rate / step);
  tag(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); tag(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, outRate, true); view.setUint32(28, outRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j];
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, (sum / (to - from)) * gain)) * 32767, true);
  }
  return new Uint8Array(view.buffer);
}

export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

let ctx = null;
let worklet = null; // promessa do módulo de captura, carregado uma vez
const TAP = `registerProcessor('ea-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.at = 0; }
  process(inputs) {
    const data = inputs[0][0];
    if (data) for (const v of data) { this.buf[this.at++] = v; if (this.at === 2048) { this.port.postMessage(this.buf.slice()); this.at = 0; } }
    return true;
  }
});`;

/** Chamar dentro do toque: o iPhone só libera o som depois de um gesto. */
export function wakeMic() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    worklet = ctx.audioWorklet ? ctx.audioWorklet.addModule(url).then(() => true, () => false) : Promise.resolve(false);
  }
  ctx.resume().catch(() => {});
}

/** Diz ao iPhone para que serve o som agora: 'playback' (John alto, no alto-falante) ou 'play-and-record'. */
export function audioMode(type) {
  try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* iOS antigo: segue o padrão */ }
}

/** Captura fora da linha principal, para não perder pedaços; aparelho antigo usa o jeito antigo. */
async function tap(source, onData) {
  if (await worklet) {
    const node = new AudioWorkletNode(ctx, 'ea-tap', { numberOfOutputs: 1 });
    node.port.onmessage = (event) => onData(event.data);
    source.connect(node);
    node.connect(ctx.destination);
    return () => { node.port.onmessage = null; node.disconnect(); };
  }
  const node = ctx.createScriptProcessor(2048, 1, 1);
  node.onaudioprocess = (event) => onData(new Float32Array(event.inputBuffer.getChannelData(0)));
  source.connect(node);
  node.connect(ctx.destination);
  return () => { node.onaudioprocess = null; node.disconnect(); };
}

/** Bip curto: "pode falar". */
function beep() {
  const tone = ctx.createOscillator();
  const volume = ctx.createGain();
  tone.frequency.value = 880;
  volume.gain.setValueAtTime(0.08, ctx.currentTime);
  volume.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.12);
  tone.connect(volume).connect(ctx.destination);
  tone.start();
  tone.stop(ctx.currentTime + 0.12);
}

/**
 * Ouve até o aluno terminar. onLevel: volume (0 a 1). onPause(wav): primeira pausa, com o que já foi dito;
 * onResume: o aluno continuou, o adiantado não vale.
 * Devolve { done, finish, cancel }: done entrega { audio, seconds }, com audio '' se não houve fala; null se cancelado.
 */
export function listen({ onReady, onLevel, onPause, onResume } = {}) {
  let end;
  let stream = null, source = null, untap = null, dog = null, over = false;
  const chunks = [];
  let firstVoice = -1, lastVoice = 0;
  // Corta o silêncio das pontas: menos para enviar. Folga larga no começo para não comer a primeira palavra.
  const spoken = () => {
    const per = chunks[0].length / ctx.sampleRate;
    return chunks.slice(Math.max(0, firstVoice - Math.ceil(1 / per)), lastVoice + Math.ceil(0.4 / per));
  };
  const pack = () => base64(toWav(spoken(), ctx.sampleRate));
  const done = new Promise((resolve, reject) => {
    end = (result, error) => {
      if (over) return;
      over = true;
      clearTimeout(dog);
      untap?.();
      source?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      if (error) reject(error);
      else if (result === 'cancelado') resolve(null);
      else if (result === 'nada' || !chunks.length) resolve({ audio: '', seconds: 0 });
      else {
        if (firstVoice < 0) { firstVoice = 0; lastVoice = chunks.length; } // tocou em "terminei" e a voz era muito baixa: manda tudo
        resolve({ audio: pack(), seconds: (spoken().length * chunks[0].length) / ctx.sampleRate });
      }
    };
  });
  (async () => {
    wakeMic();
    audioMode('play-and-record');
    // Sem cancelamento de eco nem filtro de ruído: nesta hora o John está calado, e os filtros abafam a voz
    const granted = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
    if (over) { granted.getTracks().forEach((t) => t.stop()); return; }
    stream = granted;
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
    if (over) return;
    source = ctx.createMediaStreamSource(stream);
    const check = speechDetector();
    let skip = 200; // o bip entra na gravação, mas não conta como voz
    // Microfone liberado mas sem entregar som: avisa em vez de ficar esperando
    dog = setTimeout(() => end(null, new Error('mudo')), 4000);
    const stopTap = await tap(source, (data) => {
      if (over) return;
      if (!chunks.length) { clearTimeout(dog); beep(); onReady?.(); }
      chunks.push(data);
      const ms = (data.length / ctx.sampleRate) * 1000;
      if (skip > 0) { skip -= ms; return; }
      let sum = 0;
      for (const v of data) sum += v * v;
      const level = Math.sqrt(sum / data.length);
      onLevel?.(Math.min(1, level * 8));
      const verdict = check(level, ms);
      if (check.voice()) { if (firstVoice < 0) firstVoice = chunks.length - 1; lastVoice = chunks.length; }
      if (verdict === 'pausa') onPause?.(pack());
      else if (verdict === 'voltou') onResume?.();
      else if (verdict) end(verdict);
    });
    if (over) stopTap(); else untap = stopTap;
  })().catch((error) => end(null, error));
  return { done, finish: () => end('fim'), cancel: () => end('cancelado') };
}
