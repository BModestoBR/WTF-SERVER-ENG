// =============================================================
//  db.js — Banco de dados local do app (IndexedDB)
//  English Accelerator
//
//  Guarda SOMENTE os dados do usuário (progresso, flashcards,
//  histórico) e os áudios extraídos dos pacotes.
//  O conteúdo didático vem dos arquivos JSON e não fica aqui.
//  Sem bibliotecas externas: usa a API IndexedDB do navegador.
// =============================================================

const DB_NAME = 'english-accelerator';
const DB_VERSION = 2; // v2 (app 1.14): tabela attempts, base dos Pontos de reforço

// -------------------------------------------------------------
// Constantes de apoio (fazem o papel dos "enums")
// -------------------------------------------------------------

/** Níveis CEFR em ordem. Posição + 1 = rank (A1 = 1 … C2 = 6). */
export const CEFR = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

/** Converte um valor numérico (ex.: 3,4) para o nível CEFR (arredonda para baixo). */
export function cefrFromRank(value) {
  const index = Math.min(Math.max(Math.floor(value), 1), 6) - 1;
  return CEFR[index];
}

// A fala (features/speak.js) é autoavaliada e não entra no teste de nível.
export const SKILLS = Object.freeze(['grammar', 'listening', 'reading']);

export const CONTENT_KIND = Object.freeze({
  GRAMMAR_TOPIC: 'grammarTopic',
  PHRASE: 'phrase',
  PHRASE_THEME: 'phraseTheme',
  QUESTION: 'question',
  READING_TEXT: 'readingText',
  SPEAKING: 'speaking',
  WORD: 'word',
});

export const CARD_STATE = Object.freeze({
  NEW: 'new',
  LEARNING: 'learning',
  REVIEW: 'review',
  RELEARNING: 'relearning',
});

export const CARD_MODE = Object.freeze({
  AUDIO_TO_MEANING: 'audioToMeaning',
  EN_TO_PT: 'enToPt',
  PT_TO_EN: 'ptToEn',
});

/** Botões de autoavaliação: Errei, Difícil, Bom, Fácil. */
export const RATING = Object.freeze({ AGAIN: 1, HARD: 2, GOOD: 3, EASY: 4 });


// -------------------------------------------------------------
// Tabelas ("object stores")
// keyPath = campo que identifica cada registro
// indexes = campos usados em buscas e filtros
// dailyActivity, trophyProgress e xpEvents são tabelas antigas (da
// pontuação que saiu na v1.8). Ficam no banco só para não exigir
// migração; o app não grava mais nada nelas.
// -------------------------------------------------------------
const STORES = {
  attempts:         { keyPath: 'id', autoIncrement: true, indexes: ['date', 'area'] }, // cada resposta dada nos exercícios
  audio:            { keyPath: 'key' },
  contentProgress:  { keyPath: 'contentId', indexes: ['kind'] },
  dailyActivity:    { keyPath: 'day' },
  favorites:        { keyPath: 'contentId', indexes: ['kind'] },
  flashcards:       { keyPath: 'id', indexes: ['due', 'deckId', 'contentId'] },
  meta:             { keyPath: 'key' },
  phaseProgress:    { keyPath: 'phaseId' },
  placementResults: { keyPath: 'id', autoIncrement: true, indexes: ['date'] },
  reviewLogs:       { keyPath: 'id', autoIncrement: true, indexes: ['cardId', 'date'] },
  trophyProgress:   { keyPath: 'trophyId' },
  xpEvents:         { keyPath: 'id', autoIncrement: true, indexes: ['date'] },
};

/** Tabelas que entram no backup (os áudios ficam de fora: são baixados de novo). */
const BACKUP_STORES = Object.keys(STORES).filter((name) => name !== 'audio');

// -------------------------------------------------------------
// Abertura do banco e migrações
// -------------------------------------------------------------
let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const database = request.result;
      // v1: todas as tabelas; v2: + attempts.
      // Cria só as tabelas que ainda não existem (instalação nova ou atualização), sem apagar nada.
      for (const [name, def] of Object.entries(STORES)) {
        if (database.objectStoreNames.contains(name)) continue;
        const store = database.createObjectStore(name, {
          keyPath: def.keyPath,
          autoIncrement: Boolean(def.autoIncrement),
        });
        for (const field of def.indexes ?? []) store.createIndex(field, field);
      }
    };

    request.onsuccess = () => {
      const database = request.result;
      // Se uma versão mais nova do app abrir o banco, esta conexão fecha com segurança.
      database.onversionchange = () => database.close();
      resolve(database);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };

    request.onblocked = () => {
      console.warn('[db] Atualização do banco aguardando outra janela do app fechar.');
    };
  });

  return dbPromise;
}

/** Transforma uma requisição do IndexedDB em Promise. */
function asPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Executa um trabalho dentro de uma transação e só termina quando a
 * transação é concluída de fato (garante que os dados foram gravados).
 */
async function withStore(storeNames, mode, work) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeNames, mode);
    let result;

    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Transação cancelada.'));

    try {
      // O trabalho é iniciado imediatamente, enquanto a transação está ativa.
      Promise.resolve(work(transaction))
        .then((value) => { result = value; })
        .catch((error) => {
          try { transaction.abort(); } catch { /* transação já encerrada */ }
          reject(error);
        });
    } catch (error) {
      try { transaction.abort(); } catch { /* transação já encerrada */ }
      reject(error);
    }
  });
}

// -------------------------------------------------------------
// Operações genéricas usadas por todo o app
// -------------------------------------------------------------
export const db = {
  get: (store, key) =>
    withStore(store, 'readonly', (t) => asPromise(t.objectStore(store).get(key))),

  getAll: (store) =>
    withStore(store, 'readonly', (t) => asPromise(t.objectStore(store).getAll())),

  /** Busca por índice. Ex.: cartões vencidos até agora: getAllByIndex('flashcards', 'due', IDBKeyRange.upperBound(Date.now())) */
  getAllByIndex: (store, index, query) =>
    withStore(store, 'readonly', (t) => asPromise(t.objectStore(store).index(index).getAll(query))),

  count: (store) =>
    withStore(store, 'readonly', (t) => asPromise(t.objectStore(store).count())),

  /** Só as chaves (rápido: não lê o conteúdo, útil para os áudios). */
  keys: (store) =>
    withStore(store, 'readonly', (t) => asPromise(t.objectStore(store).getAllKeys())),

  put: (store, value) =>
    withStore(store, 'readwrite', (t) => asPromise(t.objectStore(store).put(value))),

  /** Grava vários registros de uma vez, numa única transação (rápido e seguro). */
  putMany: (store, values) =>
    withStore(store, 'readwrite', (t) => {
      const objectStore = t.objectStore(store);
      for (const value of values) objectStore.put(value);
    }),

  delete: (store, key) =>
    withStore(store, 'readwrite', (t) => asPromise(t.objectStore(store).delete(key))),

  clear: (store) =>
    withStore(store, 'readwrite', (t) => asPromise(t.objectStore(store).clear())),
};

// -------------------------------------------------------------
// Datas
// -------------------------------------------------------------

/** Data local no formato 'AAAA-MM-DD' (chave do dia, no fuso do iPhone). */
export function dayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// -------------------------------------------------------------
// Formatos dos registros (cada função cria um registro novo)
// Datas são gravadas como número (milissegundos), para filtrar por período.
// -------------------------------------------------------------

export function newProfile() {
  return {
    key: 'profile',
    createdAt: Date.now(),
    displayName: '',
    startingLevel: null,         // ponto de partida definido pelo Teste de Nível
    hasCompletedOnboarding: false,
  };
}

/** Lê o perfil; se ainda não existir (primeiro uso), cria e grava. */
export async function getProfile() {
  const existing = await db.get('meta', 'profile');
  if (existing) return existing;
  const profile = newProfile();
  await db.put('meta', profile);
  return profile;
}

/** Ajustes do app (velocidade do áudio, modo dos flashcards). */
export async function getSettings() {
  const existing = await db.get('meta', 'settings');
  return { key: 'settings', audioRate: 1, cardMode: CARD_MODE.EN_TO_PT, ...(existing ?? {}) };
}

export async function saveSettings(changes) {
  const settings = { ...(await getSettings()), ...changes };
  await db.put('meta', settings);
  return settings;
}

export function newPlacementResult({ scores, levels, overall, strengthsPt, improvementsPt, testVersion = null, items = null, durationSec = null, selfStart = null, review = null }) {
  return {
    review,                      // v1.22: gabarito [{ skill, id, level, prompt, given, right, ok, topic, ... }]
    testVersion,                 // v1.18: versão do teste (para comparar resultados com a mesma régua)
    items,                       // questões por parte, ex.: { vocabulary: 10, grammar: 14, ... }
    durationSec,                 // tempo total do teste, em segundos
    selfStart,                   // ponto de partida escolhido na autoavaliação (1–6)
    date: Date.now(),
    scores,                      // { grammar: 0–100, listening, reading }
    levels,                      // { grammar: 'B1', listening: 'A2', ... }
    overall,                     // nível CEFR geral, ex.: 'B1'
    strengthsPt,                 // pontos fortes, em português
    improvementsPt,              // pontos a desenvolver, em português
  };
}

export function newFlashcard({ contentId, kind, mode, deckId, front, back, audio = null, extra = null }) {
  return {
    id: `fc.${contentId}.${mode}`, // ex.: 'fc.w.schedule.enToPt'
    contentId,                     // ID do item no JSON
    kind,
    mode,
    deckId,                        // ex.: 'deck.b1', 'deck.favorites', 'deck.mistakes'
    front,
    back,
    audio,                         // chave do áudio
    extra,                         // dados de apoio (IPA, exemplo)
    createdAt: Date.now(),
    // Campos do algoritmo FSRS
    due: Date.now(),
    stability: 0,
    difficulty: 0,
    reps: 0,
    lapses: 0,
    state: CARD_STATE.NEW,
    lastReview: null,
  };
}

/** Cartão "dominado": em revisão e com estabilidade de pelo menos 21 dias. */
export function isMastered(card) {
  return card.state === CARD_STATE.REVIEW && card.stability >= 21;
}

export function newReviewLog({ cardId, rating, elapsedDays, scheduledDays }) {
  return { cardId, date: Date.now(), rating, elapsedDays, scheduledDays };
}

export function newFavorite({ contentId, kind }) {
  return { contentId, kind, createdAt: Date.now() };
}

export function newContentProgress({ contentId, kind }) {
  return { contentId, kind, completed: false, bestScore: 0, timesStudied: 0, completedAt: null };
}

export function newPhaseProgress({ phaseId, unlocked = false }) {
  return {
    phaseId,                     // ex.: 'path.b1.u04.p1'
    unlocked,
    passed: false,
    bestScore: 0,                // 0 a 1; aprovação a partir de 0,8
    attempts: 0,
    lastAttemptAt: null,
    needsReview: false,          // revisão obrigatória por desempenho fraco
    reviewDueAt: null,
  };
}

// -------------------------------------------------------------
// Armazenamento persistente e backup
// -------------------------------------------------------------

/** Pede ao iOS para não apagar os dados do app quando faltar espaço. */
export async function requestPersistentStorage() {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

/** Espaço usado e disponível, em MB (para a tela de diagnóstico). */
export async function storageEstimate() {
  if (!navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { usageMB: usage / 1048576, quotaMB: quota / 1048576 };
}

// -------------------------------------------------------------
// Backup do progresso (v1.17)
// - O arquivo leva tudo, menos os áudios (são baixados de novo) e os registros
//   que dizem respeito só a ESTE aparelho (DEVICE_META_KEYS).
// - Antes de restaurar, o arquivo é lido e validado por inteiro (readBackup) e o
//   app mostra o que ele contém. A troca acontece numa transação única: se algo
//   falhar, nada muda.
// -------------------------------------------------------------

/** Registros de "meta" que são do aparelho, não do aluno: nunca vão no backup nem são sobrescritos. */
const DEVICE_META_KEYS = new Set(['audioPacks', 'audioChoice', 'backupInfo']);

/** Resumo legível de um conjunto de dados (para a confirmação e para o Perfil). */
function summarize(data) {
  const count = (name, filter = () => true) => (data[name] ?? []).filter(filter).length;
  return {
    phasesPassed: count('phaseProgress', (r) => r.passed),
    cards: count('flashcards'),
    favorites: count('favorites'),
    completed: count('contentProgress', (r) => r.completed),
    answers: count('attempts'),
  };
}

/** Gera o arquivo de backup (.json) com o progresso do aluno. */
export async function exportBackup() {
  const data = {};
  for (const name of BACKUP_STORES) data[name] = await db.getAll(name);
  data.meta = (data.meta ?? []).filter((r) => !DEVICE_META_KEYS.has(r.key));
  const payload = {
    app: DB_NAME,
    dbVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    summary: summarize(data),
    data,
  };
  return new Blob([JSON.stringify(payload)], { type: 'application/json' });
}

/** Marca que o backup foi salvo agora (alimenta "Último backup" e o lembrete). */
export async function markBackupSaved() {
  await db.put('meta', { key: 'backupInfo', lastExportAt: new Date().toISOString() });
}

/** Data do último backup salvo neste aparelho (ou null). */
export async function lastBackupAt() {
  return (await db.get('meta', 'backupInfo'))?.lastExportAt ?? null;
}

/**
 * Lê e valida um arquivo de backup SEM alterar nada.
 * Devolve { payload, summary, exportedAt } ou lança um erro com mensagem clara.
 */
export async function readBackup(file) {
  let payload;
  try {
    payload = JSON.parse(await file.text());
  } catch {
    throw new Error('Este arquivo não é um backup do English Accelerator.');
  }
  if (payload?.app !== DB_NAME || !payload.data || typeof payload.data !== 'object') {
    throw new Error('Este arquivo não é um backup do English Accelerator.');
  }
  if (Number(payload.dbVersion) > DB_VERSION) {
    throw new Error('Backup de uma versão mais nova do app. Atualize o app (feche e abra) e tente de novo.');
  }
  for (const name of BACKUP_STORES) {
    const rows = payload.data[name];
    if (rows === undefined) continue; // tabela que não existia na versão do backup
    if (!Array.isArray(rows)) throw new Error('Backup danificado: dados em formato inesperado.');
    const key = STORES[name].keyPath;
    const auto = STORES[name].autoIncrement;
    for (const row of rows) {
      if (!row || typeof row !== 'object' || (!auto && (row[key] === undefined || row[key] === null))) {
        throw new Error('Backup danificado: há registros incompletos.');
      }
    }
  }
  return { payload, summary: summarize(payload.data), exportedAt: payload.exportedAt ?? null };
}

/** Restaura um backup já validado: substitui o progresso, mantendo o que é do aparelho. */
export async function importBackup(payload) {
  const deviceMeta = (await db.getAll('meta')).filter((r) => DEVICE_META_KEYS.has(r.key));
  await withStore(BACKUP_STORES, 'readwrite', (t) => {
    for (const name of BACKUP_STORES) {
      const store = t.objectStore(name);
      store.clear();
      for (const record of payload.data[name] ?? []) {
        if (name === 'meta' && DEVICE_META_KEYS.has(record.key)) continue; // backups antigos traziam isso
        store.put(record);
      }
    }
    for (const record of deviceMeta) t.objectStore('meta').put(record);
  });
}

/** Resumo do progresso atual (para o Perfil). */
export async function progressSummary() {
  const data = {};
  for (const name of ['phaseProgress', 'flashcards', 'favorites', 'contentProgress', 'attempts']) data[name] = await db.getAll(name);
  return summarize(data);
}
