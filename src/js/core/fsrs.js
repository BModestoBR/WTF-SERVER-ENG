// =============================================================
//  fsrs.js — Repetição espaçada (algoritmo FSRS, versão 4.5)
//
//  Ideia: cada cartão tem "estabilidade" (quantos dias você
//  lembra dele com 90% de chance) e "dificuldade" (1 a 10).
//  Cada resposta ajusta os dois e marca a próxima revisão para
//  quando a chance de lembrar cair a 90%.
//  Parâmetros padrão públicos do FSRS-4.5; sem biblioteca externa.
// =============================================================

const W = [
  0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031,
  1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755,
];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const RETENTION = 0.9;      // chance desejada de lembrar
const MAX_INTERVAL = 36500; // dias
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Passos curtos enquanto o cartão está sendo aprendido. */
const LEARNING_STEP = { 1: 1 * MINUTE, 2: 6 * MINUTE, 3: 10 * MINUTE };

const clampDifficulty = (d) => Math.min(10, Math.max(1, d));
const initialStability = (grade) => Math.max(W[grade - 1], 0.1);
const initialDifficulty = (grade) => clampDifficulty(W[4] - (grade - 3) * W[5]);

/** Chance de lembrar depois de t dias com estabilidade s. */
export function retrievability(elapsedDays, stability) {
  return Math.pow(1 + (FACTOR * elapsedDays) / stability, DECAY);
}

/** Intervalo em dias para a chance cair a 90%. */
function intervalFromStability(stability) {
  const days = (stability / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1);
  return Math.min(MAX_INTERVAL, Math.max(1, Math.round(days)));
}

function nextDifficulty(d, grade) {
  const updated = d - W[6] * (grade - 3);
  return clampDifficulty(W[7] * initialDifficulty(3) + (1 - W[7]) * updated);
}

function recallStability(d, s, r, grade) {
  const hardPenalty = grade === 2 ? W[15] : 1;
  const easyBonus = grade === 4 ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hardPenalty * easyBonus + 1);
}

function forgetStability(d, s, r) {
  const next = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
  return Math.min(s, next);
}

/**
 * Aplica uma resposta (1 Errei, 2 Difícil, 3 Bom, 4 Fácil) a um cartão.
 * Devolve { card, scheduledDays, elapsedDays } sem alterar o cartão original.
 */
export function schedule(card, grade, now = Date.now()) {
  const c = { ...card };
  const elapsedDays = c.lastReview ? Math.max(0, (now - c.lastReview) / DAY) : 0;
  let dueIn;

  if (c.state === 'new') {
    c.stability = initialStability(grade);
    c.difficulty = initialDifficulty(grade);
    if (grade === 4) {
      c.state = 'review';
      dueIn = intervalFromStability(c.stability) * DAY;
    } else {
      c.state = 'learning';
      dueIn = LEARNING_STEP[grade];
    }
  } else if (c.state === 'learning' || c.state === 'relearning') {
    c.difficulty = nextDifficulty(c.difficulty, grade);
    if (grade === 1 || grade === 2) {
      dueIn = LEARNING_STEP[grade];
    } else {
      c.state = 'review';
      const interval = intervalFromStability(c.stability);
      dueIn = (grade === 4 ? Math.max(interval + 1, 2) : interval) * DAY;
    }
  } else {
    // Cartão em revisão
    const r = retrievability(elapsedDays, c.stability);
    if (grade === 1) {
      c.difficulty = nextDifficulty(c.difficulty, 1);
      c.stability = forgetStability(c.difficulty, c.stability, r);
      c.lapses += 1;
      c.state = 'relearning';
      dueIn = LEARNING_STEP[3];
    } else {
      // Calcula os três caminhos para garantir Difícil < Bom < Fácil
      const s = {};
      const ivl = {};
      for (const g of [2, 3, 4]) {
        s[g] = recallStability(nextDifficulty(c.difficulty, g), c.stability, r, g);
        ivl[g] = intervalFromStability(s[g]);
      }
      ivl[2] = Math.min(ivl[2], ivl[3]);
      ivl[3] = Math.max(ivl[3], ivl[2] + 1);
      ivl[4] = Math.max(ivl[4], ivl[3] + 1);
      c.difficulty = nextDifficulty(c.difficulty, grade);
      c.stability = s[grade];
      dueIn = ivl[grade] * DAY;
    }
  }

  c.reps += 1;
  c.lastReview = now;
  c.due = now + dueIn;
  return { card: c, scheduledDays: dueIn / DAY, elapsedDays };
}

/** Texto curto de um intervalo: "1 min", "6 min", "1 dia", "4 dias", "2 meses". */
export function formatInterval(days) {
  const minutes = Math.round(days * 24 * 60);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h`;
  const d = Math.round(days);
  if (d < 30) return `${d} ${d === 1 ? 'dia' : 'dias'}`;
  const months = Math.round(d / 30);
  if (months < 12) return `${months} ${months === 1 ? 'mês' : 'meses'}`;
  const years = Math.round(d / 365);
  return `${years} ${years === 1 ? 'ano' : 'anos'}`;
}

/** Prévia dos 4 botões: { 1: '1 min', 2: '6 min', 3: '10 min', 4: '14 dias' }. */
export function previewIntervals(card, now = Date.now()) {
  const out = {};
  for (const grade of [1, 2, 3, 4]) out[grade] = formatInterval(schedule(card, grade, now).scheduledDays);
  return out;
}
