// =============================================================
//  content.js — Lê o conteúdo didático (arquivos JSON do app)
//  Cada arquivo é lido uma vez e guardado em memória.
//  Offline: o Service Worker entrega os JSON do cache do iPhone.
// =============================================================

const cache = new Map();

/** Lê um JSON do app (caminho relativo ao index.html). */
export function loadJSON(path) {
  if (!cache.has(path)) {
    const promise = fetch(path).then((response) => {
      if (!response.ok) throw new Error(`Não foi possível ler ${path} (${response.status})`);
      return response.json();
    });
    // Se falhar, permite tentar de novo depois
    promise.catch(() => cache.delete(path));
    cache.set(path, promise);
  }
  return cache.get(path);
}

export const getWords = () => loadJSON('content/dictionary/words.json');
export const getUnits = () => loadJSON('content/path/units.json');

/** Uma palavra do Dicionário pelo ID (ex.: 'w.schedule'). */
export async function getWord(id) {
  const words = await getWords();
  return words.find((word) => word.id === id) ?? null;
}

/** Todas as fases da Trilha em ordem, com a unidade de cada uma. */
export async function getPhasesInOrder() {
  const units = await getUnits();
  const list = [];
  for (const unit of units) {
    for (const phase of unit.phases) list.push({ unit, phase });
  }
  return list;
}

/** Uma fase pelo ID (ex.: 'path.b1.u01.p1'), com a unidade e a posição. */
export async function getPhase(id) {
  const list = await getPhasesInOrder();
  const index = list.findIndex((item) => item.phase.id === id);
  if (index < 0) return null;
  return { ...list[index], index, next: list[index + 1]?.phase ?? null };
}
