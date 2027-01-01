// =============================================================
//  audio.js — Toca o áudio em inglês
//  1) Se o áudio natural (gerado na Fase 5) já foi baixado para o
//     iPhone, toca ele.
//  2) Senão, usa a voz do próprio iOS (tts.js).
//  Os áudios chegam em pacotes (.pack) e ficam no IndexedDB.
//  A chave de cada áudio é um hash do texto em inglês, igual ao
//  que o script tools/generate_audio.py calcula.
// =============================================================

import { db } from './db.js';
import { toast } from '../ui.js';
import { speak as ttsSpeak, stop as ttsStop, getRate } from './tts.js';

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;

/** Texto canônico do áudio: sem espaços nas pontas e com espaços simples. */
export function audioText(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ');
}

/** Chave do áudio: FNV-1a 64 bits do texto em UTF-8, em hexadecimal (16 caracteres). */
export function audioKey(text) {
  let hash = FNV_OFFSET;
  for (const byte of new TextEncoder().encode(audioText(text))) {
    hash ^= BigInt(byte);
    hash = (hash * FNV_PRIME) & MASK;
  }
  return hash.toString(16).padStart(16, '0');
}

// Chaves dos áudios já baixados (em memória, para decidir na hora do toque)
let installed = new Set();
let player = null;
let unlocked = false;

/** Carrega a lista de áudios instalados (chamado ao abrir o app e após baixar pacotes). */
export async function refreshInstalled() {
  try {
    installed = new Set(await db.keys('audio'));
  } catch {
    installed = new Set();
  }
  return installed.size;
}

export function installedCount() {
  return installed.size;
}

/** O iPhone só libera som depois de um toque: "destrava" o player no primeiro toque do usuário. */
function unlock() {
  if (unlocked) return;
  unlocked = true;
  player = new Audio();
  player.preload = 'auto';
  // 0,1 s de silêncio (WAV mínimo) só para liberar o elemento de áudio
  player.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
  player.play().catch(() => {});
}
document.addEventListener('touchstart', unlock, { once: true, passive: true });
document.addEventListener('click', unlock, { once: true });

let currentUrl = null;
let turn = 0; // muda a cada play/stop: descarta áudio que terminou de carregar tarde demais
let fallbackWarned = false;

/** Avisa uma vez por sessão que está tocando a voz do iPhone (provisória). */
function warnFallback() {
  if (fallbackWarned || installed.size > 100) return; // pacotes já instalados: falta só esta frase
  fallbackWarned = true;
  toast('Voz do iPhone (provisória). Baixe as vozes naturais em Perfil.');
}

/** Toca um texto em inglês. Devolve true se algo vai tocar. */
export function play(text, { onEnd } = {}) {
  stop();
  const mine = turn;
  const key = audioKey(text);
  if (!installed.has(key) || !player) {
    warnFallback();
    return ttsSpeak(audioText(text), { onEnd });
  }

  db.get('audio', key).then((record) => {
    if (mine !== turn) return; // parou ou trocou de áudio enquanto este carregava
    if (!record?.blob) {
      ttsSpeak(audioText(text), { onEnd });
      return;
    }
    currentUrl = URL.createObjectURL(record.blob);
    player.src = currentUrl;
    player.playbackRate = getRate();
    player.preservesPitch = true;
    player.onended = () => {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = null;
      onEnd?.();
    };
    player.play().catch(() => { if (mine === turn) ttsSpeak(audioText(text), { onEnd }); });
  }).catch(() => { if (mine === turn) ttsSpeak(audioText(text), { onEnd }); });
  return true;
}

/** Toca uma gravação do aluno (Falar), no mesmo player já liberado pelo toque. */
export function playBlob(blob, { onEnd } = {}) {
  stop();
  if (!player) return false;
  const mine = turn;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(blob);
  player.src = currentUrl;
  player.playbackRate = 1;
  player.onended = () => onEnd?.();
  player.play().catch(() => {
    if (mine !== turn) return;
    toast('Não foi possível tocar a gravação.');
    onEnd?.();
  });
  return true;
}

export function stop() {
  turn += 1;
  ttsStop();
  if (player && !player.paused) player.pause();
}

// -------------------------------------------------------------
// Pacotes de áudio (baixados uma vez, com Wi-Fi)
// -------------------------------------------------------------

/** Lê o manifesto e diz quantos pacotes existem e quantos já estão no iPhone. */
export async function packStatus() {
  const manifest = await fetch('content/manifest.json').then((r) => r.json()).catch(() => ({ audioPacks: [] }));
  const done = (await db.get('meta', 'audioPacks'))?.packs ?? {};
  const packs = manifest.audioPacks ?? [];
  const pending = packs.filter((p) => done[p.id] !== p.version);
  const pendingBytes = pending.reduce((sum, p) => sum + (p.bytes ?? 0), 0);
  return { total: packs.length, installed: packs.length - pending.length, pending, pendingBytes };
}

/**
 * Baixa os pacotes que faltam e guarda cada áudio no IndexedDB.
 * onProgress(feito, total) é chamado a cada pacote.
 */
export function downloadPacks(onProgress = () => {}) {
  // Um download por vez: quem pedir de novo acompanha o que já está em andamento
  listeners.add(onProgress);
  downloading ??= runDownload((...args) => listeners.forEach((fn) => fn(...args))).finally(() => {
    downloading = null;
    listeners.clear();
  });
  return downloading;
}
let downloading = null;
const listeners = new Set();

async function runDownload(onProgress) {
  try {
    return await fetchPending(onProgress);
  } finally {
    await refreshInstalled(); // se parar no meio, o que já baixou passa a valer
  }
}

async function fetchPending(onProgress) {
  const { pending } = await packStatus();
  const doneRecord = (await db.get('meta', 'audioPacks')) ?? { key: 'audioPacks', packs: {} };
  let count = 0;
  for (const pack of pending) {
    const [index, buffer] = await Promise.all([
      fetch(pack.index).then((r) => { if (!r.ok) throw new Error(`Falha em ${pack.index}`); return r.json(); }),
      fetch(pack.pack).then((r) => { if (!r.ok) throw new Error(`Falha em ${pack.pack}`); return r.arrayBuffer(); }),
    ]);
    const records = Object.entries(index.entries).map(([key, [offset, length]]) => ({
      key,
      pack: pack.id,
      blob: new Blob([buffer.slice(offset, offset + length)], { type: index.mime ?? 'audio/mp4' }),
    }));
    await db.putMany('audio', records);
    doneRecord.packs[pack.id] = pack.version;
    await db.put('meta', doneRecord);
    count += 1;
    onProgress(count, pending.length);
  }
  return count;
}
