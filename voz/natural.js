// =============================================================
//  natural.js — Voz natural do John, gerada no aparelho (Web Worker)
//  Recebe { id, text, slow, quick, voice } e devolve um WAV, na ordem.
//  { clear: true } esvazia a fila (o aluno interrompeu).
// =============================================================
import * as ort from './ort.wasm.min.mjs';

const CACHE = 'ea-voz-1';
const RATE = 44100;
const CHUNK = 512 * 6; // amostras por passo do som
const DIM = 144;
const STEPS = 8; // mais passos = som mais limpo e mais demorado
const QUICK_STEPS = 5; // primeira frase: começa a falar antes
const PARTS = { duration_predictor: 0, text_encoder: 0, vector_estimator: 0, vocoder: 0 };
const TOTAL = 96e6; // download completo, para a porcentagem
const here = (name) => new URL(name, import.meta.url).href;

let got = 0;
/** Arquivo grande: baixa uma vez e guarda no aparelho. */
async function file(name) {
  const cache = await caches.open(CACHE).catch(() => null);
  const saved = await cache?.match(here(name));
  if (saved) return saved.arrayBuffer();
  const res = await fetch(here(name));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const reader = res.body.getReader();
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    postMessage({ progress: Math.min(0.99, got / TOTAL) });
  }
  const blob = new Blob(parts);
  await cache?.put(here(name), new Response(blob)).catch(() => {}); // sem espaço: usa mesmo assim
  return blob.arrayBuffer();
}

const ready = (async () => {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await file('ort-wasm-simd-threaded.wasm');
  ort.env.wasm.wasmPaths = here('./');
  const letters = JSON.parse(new TextDecoder().decode(await file('natural/letras.json')));
  const styles = new Float32Array(await file('natural/vozes.bin'));
  for (const name of Object.keys(PARTS)) await file(`natural/${name}.onnx`);
  postMessage({ opening: true }); // daqui em diante é memória, não internet
  // Uma parte por vez: gasta menos memória no iPhone
  for (const name of Object.keys(PARTS)) {
    PARTS[name] = await ort.InferenceSession.create(new Uint8Array(await file(`natural/${name}.onnx`)), { executionProviders: ['wasm'] });
  }
  return { letters, styles };
})();
ready.then(() => postMessage({ ready: true }), (error) => postMessage({ failed: String(error) }));

const float = (data, dims) => new ort.Tensor('float32', data, dims);

async function generate(text, voice, speed, steps) {
  const { letters, styles } = await ready;
  const clean = text.normalize('NFKD').replace(/[–—‑]/g, '-').replace(/[“”]/g, '"').replace(/[‘’´`]/g, "'").replace(/\s+/g, ' ').trim();
  const ids = [...`<en>${/[.!?;:,'")]$/.test(clean) ? clean : `${clean}.`}</en>`].map((ch) => letters[ch]).filter((n) => n !== undefined);
  const text_ids = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
  const text_mask = float(new Float32Array(ids.length).fill(1), [1, 1, ids.length]);
  const at = voice * (50 * 256 + 8 * 16);
  const style_ttl = float(styles.slice(at, at + 12800), [1, 50, 256]);
  const style_dp = float(styles.slice(at + 12800, at + 12928), [1, 8, 16]);

  const { duration } = await PARTS.duration_predictor.run({ text_ids, style_dp, text_mask });
  const samples = Math.floor((duration.data[0] / speed) * RATE);
  const { text_emb } = await PARTS.text_encoder.run({ text_ids, style_ttl, text_mask });
  const len = Math.ceil(samples / CHUNK);
  const latent_mask = float(new Float32Array(len).fill(1), [1, 1, len]);
  const total_step = float(Float32Array.of(steps), [1]);
  let noisy_latent = float(Float32Array.from({ length: DIM * len }, () => Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random())), [1, DIM, len]);
  for (let step = 0; step < steps; step++) {
    const out = await PARTS.vector_estimator.run({ noisy_latent, text_emb, style_ttl, latent_mask, text_mask, current_step: float(Float32Array.of(step), [1]), total_step });
    noisy_latent = out.denoised_latent;
  }
  const { wav_tts } = await PARTS.vocoder.run({ latent: noisy_latent });
  return wav_tts.data.subarray(0, samples);
}

/** Amostras → WAV de 16 bits, com volume cheio e sem silêncio sobrando nas pontas. */
function toWav(data) {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0.01 ? Math.min(6, 0.9 / peak) : 1;
  let from = 0, to = data.length;
  while (from < to && Math.abs(data[from]) < peak * 0.02) from++;
  while (to > from && Math.abs(data[to - 1]) < peak * 0.02) to--;
  from = Math.max(0, from - Math.round(RATE * 0.04));
  to = Math.min(data.length, to + Math.round(RATE * 0.1));
  const count = to - from + Math.round(RATE * 0.15);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const tag = (pos, s) => [...s].forEach((ch, i) => view.setUint8(pos + i, ch.charCodeAt(0)));
  tag(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); tag(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, count * 2, true);
  for (let i = from; i < to; i++) view.setInt16(44 + (i - from) * 2, data[i] * gain * 32767, true);
  return view.buffer;
}

let queue = [];
let busy = false;
async function work() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const { id, text, slow, quick, voice = 0 } = queue.shift();
    try {
      await ready;
      const began = performance.now();
      const data = await generate(text, voice, slow ? 0.92 : 1.05, quick ? QUICK_STEPS : STEPS);
      const ms = performance.now() - began;
      const wav = toWav(data);
      postMessage({ id, wav, ms, seconds: data.length / RATE }, [wav]);
    } catch (error) { postMessage({ id, error: String(error) }); }
  }
  busy = false;
}
onmessage = ({ data }) => { if (data.clear) queue = []; else { queue.push(data); work(); } };
