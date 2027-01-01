// =============================================================
//  answers.js — Corrige respostas digitadas (lacunas e ditados)
//  Ignora maiúsculas, acentos e pontuação, entende contrações
//  ("I'm" = "I am") e tolera 1 erro de digitação em palavras longas.
// =============================================================

const CONTRACTIONS = {
  "i'm": 'i am', "you're": 'you are', "we're": 'we are', "they're": 'they are',
  "he's": 'he is', "she's": 'she is', "it's": 'it is', "that's": 'that is',
  "there's": 'there is', "what's": 'what is', "let's": 'let us',
  "don't": 'do not', "doesn't": 'does not', "didn't": 'did not',
  "can't": 'cannot', "couldn't": 'could not', "won't": 'will not', "wouldn't": 'would not',
  "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
  "haven't": 'have not', "hasn't": 'has not', "hadn't": 'had not',
  "i'll": 'i will', "you'll": 'you will', "we'll": 'we will', "they'll": 'they will',
  "i've": 'i have', "you've": 'you have', "we've": 'we have', "they've": 'they have',
  "i'd": 'i would', "we'd": 'we would',
};

/** Minúsculas, sem acentos, sem pontuação, espaços simples. */
export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Forma canônica: normalizada e com contrações expandidas. */
export function canonical(text) {
  return normalize(text)
    .split(' ')
    .map((word) => CONTRACTIONS[word] ?? word)
    .join(' ')
    .replace(/\bcan not\b/g, 'cannot')
    .replace(/'/g, '');
}

/** Distância de Levenshtein (quantas letras trocar, incluir ou apagar). */
export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * Confere uma resposta digitada.
 * Devolve { correct, typo, expected }:
 * - correct: resposta aceita
 * - typo: aceita, mas com 1 erro de digitação (o app avisa a grafia certa)
 * - expected: a forma certa para mostrar no feedback
 */
export function checkTyped(input, answers) {
  const given = canonical(input);
  if (!given) return { correct: false, typo: false, expected: answers[0] };
  for (const answer of answers) {
    if (given === canonical(answer)) return { correct: true, typo: false, expected: answer };
  }
  let best = { answer: answers[0], distance: Infinity };
  for (const answer of answers) {
    const distance = levenshtein(given, canonical(answer));
    if (distance < best.distance) best = { answer, distance };
  }
  const typo = best.distance === 1 && canonical(best.answer).length >= 6;
  return { correct: typo, typo, expected: best.answer };
}

/** Confere uma frase montada com blocos (ordem das palavras). */
export function checkOrder(chosenWords, answer) {
  return canonical(chosenWords.join(' ')) === canonical(answer);
}
