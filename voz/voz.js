// =============================================================
//  voz.js — Gera a voz do John dentro do aparelho (Web Worker)
//  Recebe { id, text, slow } e devolve um WAV. Uma frase por vez, na ordem.
//  { clear: true } esvazia a fila (o aluno interrompeu).
// =============================================================
import * as ort from './ort.wasm.min.mjs';
import { phonemize } from './phonemizer.js';

const CACHE = 'ea-voz-1';
const MODEL_BYTES = 18583492;
const RATE = 22050;
const here = (name) => new URL(name, import.meta.url).href;

/** Arquivo grande: baixa uma vez e guarda no aparelho. */
async function file(name, onProgress) {
  const cache = await caches.open(CACHE).catch(() => null);
  const saved = await cache?.match(here(name));
  if (saved) return saved.arrayBuffer();
  const res = await fetch(here(name));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress?.(got);
  }
  const blob = new Blob(parts);
  await cache?.put(here(name), new Response(blob)).catch(() => {}); // sem espaço: usa mesmo assim
  return blob.arrayBuffer();
}

const ready = (async () => {
  const [model, wasm, map] = await Promise.all([
    file('john.onnx', (got) => postMessage({ progress: Math.min(0.99, got / MODEL_BYTES) })),
    file('ort-wasm-simd-threaded.wasm'),
    file('fonemas.json').then((b) => JSON.parse(new TextDecoder().decode(b))),
  ]);
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.wasm.wasmPaths = here('./');
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
  await phonemize('hi', 'en-us');
  return { session, map };
})();
ready.then(() => postMessage({ ready: true }), (error) => postMessage({ failed: String(error) }));

/** Texto → números dos fonemas, mantendo a pontuação, que dá a entonação. */
async function toIds(text, map) {
  const ids = [map['^'], map._];
  const add = (s) => { for (const ch of s.normalize('NFD')) if (ch in map) ids.push(map[ch], map._); };
  for (const part of text.split(/([,;:.!?]+(?=\s|$))/)) {
    if (/^[,;:.!?]+$/.test(part)) add(part[0]);
    else if (part.trim()) { add(ids.length > 2 ? ' ' : ''); add((await phonemize(part.trim(), 'en-us')).join(' ')); }
  }
  if (!/[.!?]\s*$/.test(text)) add('.');
  ids.push(map.$);
  return ids;
}

/** Amostras → WAV de 16 bits, com volume cheio e uma respiração curta no fim. */
function toWav(data) {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  const gain = peak > 0.01 ? Math.min(6, 0.9 / peak) : 1;
  const count = data.length + Math.round(RATE * 0.12);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const tag = (pos, s) => [...s].forEach((ch, i) => view.setUint8(pos + i, ch.charCodeAt(0)));
  tag(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); tag(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, count * 2, true);
  for (let i = 0; i < data.length; i++) view.setInt16(44 + i * 2, data[i] * gain * 32767, true);
  return view.buffer;
}

let queue = [];
let busy = false;
async function work() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const { id, text, slow } = queue.shift();
    try {
      const { session, map } = await ready;
      const ids = await toIds(text, map);
      const big = (list) => BigInt64Array.from(list, BigInt);
      const out = await session.run({
        input: new ort.Tensor('int64', big(ids), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', big([ids.length]), [1]),
        scales: new ort.Tensor('float32', Float32Array.of(0.6, slow ? 1.15 : 1, 0.7), [3]),
      });
      const wav = toWav(Object.values(out)[0].data);
      postMessage({ id, wav }, [wav]);
    } catch (error) { postMessage({ id, error: String(error) }); }
  }
  busy = false;
}
onmessage = ({ data }) => { if (data.clear) queue = []; else { queue.push(data); work(); } };
