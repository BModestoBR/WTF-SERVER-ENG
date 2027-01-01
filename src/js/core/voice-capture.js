// =============================================================
//  voice-capture.js — Ouve uma fala pelo microfone (v1.29)
//  Começa a gravar, percebe quando o aluno terminou e devolve um WAV
//  mono de 16 kHz. O áudio fica só na memória.
// =============================================================

const RATE = 16000;
const SILENCE_MS = 2000;  // pausa que encerra a fala (folgada: quem aprende pensa no meio da frase)
const NO_SPEECH_MS = 12000;
const MAX_MS = 45000;

export const canListen = () => Boolean(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));

/** Decide, a cada pedaço de som, se a fala terminou: null | 'fim' | 'nada'. */
export function speechDetector() {
  let floor = 0.01, voiced = 0, started = false, quiet = 0, total = 0;
  return (level, ms) => {
    total += ms;
    const loud = level > Math.max(0.012, floor * 2.5);
    if (!loud) floor += (level - floor) * 0.1;
    voiced = loud ? voiced + ms : 0;
    if (voiced >= 150) started = true;
    quiet = loud ? 0 : quiet + ms;
    if (!started) return total >= NO_SPEECH_MS ? 'nada' : null;
    return quiet >= SILENCE_MS || total >= MAX_MS ? 'fim' : null;
  };
}

/** Junta os pedaços e reduz para 16 kHz pela média das amostras. */
export function toWav(chunks, rate) {
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  const step = Math.max(1, rate / RATE);
  const count = Math.floor(all.length / step);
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
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 32767, true);
  }
  return new Uint8Array(view.buffer);
}

export function base64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

let ctx = null;
/** Chamar dentro do toque: o iPhone só libera o som depois de um gesto. */
export function wakeMic() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume().catch(() => {});
}

/**
 * Ouve até o aluno terminar. onLevel recebe o volume (0 a 1).
 * Devolve { done, finish, cancel }: done entrega o WAV em base64, '' sem fala, null se cancelado.
 */
export function listen({ onReady, onLevel } = {}) {
  let end;
  let stream = null, source = null, node = null, dog = null, over = false;
  const chunks = [];
  const done = new Promise((resolve, reject) => {
    end = (result, error) => {
      if (over) return;
      over = true;
      clearTimeout(dog);
      if (node) { node.onaudioprocess = null; node.disconnect(); }
      source?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      if (error) reject(error);
      else resolve(result === 'fim' ? (chunks.length ? base64(toWav(chunks, ctx.sampleRate)) : '') : result === 'nada' ? '' : null);
    };
  });
  (async () => {
    wakeMic();
    const granted = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (over) { granted.getTracks().forEach((t) => t.stop()); return; }
    stream = granted;
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
    if (over) return;
    source = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(4096, 1, 1);
    const check = speechDetector();
    // Microfone liberado mas sem entregar som: avisa em vez de ficar esperando
    dog = setTimeout(() => end(null, new Error('mudo')), 4000);
    node.onaudioprocess = (event) => {
      const data = new Float32Array(event.inputBuffer.getChannelData(0));
      if (!chunks.length) { clearTimeout(dog); onReady?.(); }
      chunks.push(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const level = Math.sqrt(sum / data.length);
      onLevel?.(Math.min(1, level * 8));
      const verdict = check(level, (data.length / ctx.sampleRate) * 1000);
      if (verdict) end(verdict);
    };
    source.connect(node);
    node.connect(ctx.destination);
  })().catch((error) => end(null, error));
  return { done, finish: () => end('fim'), cancel: () => end('cancelado') };
}
