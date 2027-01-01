// =============================================================
//  answers.js — Corrige respostas digitadas (lacunas e ditados)
//  Ignora maiúsculas, acentos e pontuação, entende contrações
//  ("I'm" = "I am") e tolera 1 erro de digitação, desde que não
//  vire outra palavra nem mude a gramática ("work" por "works").
// =============================================================

// Contrações com uma única leitura
const CONTRACTIONS = {
  "i'm": 'i am', "let's": 'let us', "can't": 'cannot', "won't": 'will not', "shan't": 'shall not',
};
// Palavras em que 's, 'll, 'd... são contração (em "Ana's" é posse, então não expande)
const HOSTS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they', 'that', 'there', 'here', 'this', 'who', 'what', 'where', 'when', 'how', 'why']);
const MODALS = new Set(['should', 'could', 'would', 'might', 'must']);
// Palavras que podem ficar entre o auxiliar e o verbo: "he's already been"
const SKIP = new Set(['not', 'never', 'already', 'just', 'always', 'also', 'only', 'ever', 'probably', 'really', 'recently']);
// Depois destas, 's só pode ser "has" e 'd só pode ser "had"
const PERFECT = new Set(['been', 'had', 'got', 'gotten', 'become']);
const PARTICIPLES = new Set(['begun', 'bought', 'broken', 'brought', 'built', 'chosen', 'done', 'driven', 'eaten', 'fallen', 'forgotten', 'found', 'given', 'gone', 'grown', 'heard', 'held', 'kept', 'known', 'left', 'lost', 'made', 'met', 'paid', 'said', 'seen', 'sent', 'sold', 'spent', 'spoken', 'taken', 'taught', 'thought', 'told', 'understood', 'won', 'written']);
const isParticiple = (word) => PARTICIPLES.has(word) || /[^e]ed$/.test(word);

/** Leituras possíveis de uma palavra, olhando a próxima: "he's" + "been" → só "he has". */
function expand(word, next) {
  if (CONTRACTIONS[word]) return [CONTRACTIONS[word]];
  const m = word.match(/^([a-z]+)('s|'re|'ll|'ve|'d|n't)$/);
  if (!m) return [word];
  const [, host, ending] = m;
  if (ending === "n't") return host === 'ai' ? [word] : [`${host} not`];
  if (ending === "'ve" && MODALS.has(host)) return [`${host} have`];
  if (!HOSTS.has(host)) return [word];
  if (ending === "'re") return [`${host} are`];
  if (ending === "'ll") return [`${host} will`];
  if (ending === "'ve") return [`${host} have`];
  if (ending === "'d") return PERFECT.has(next) || next === 'better' || isParticiple(next) ? [`${host} had`] : [`${host} would`];
  if (PERFECT.has(next)) return [`${host} has`];
  return isParticiple(next) ? [`${host} is`, `${host} has`] : [`${host} is`];
}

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

/** Todas as formas canônicas: normalizadas e com contrações expandidas (quase sempre uma só). */
function variants(text) {
  const words = normalize(text).split(' ');
  let forms = [''];
  words.forEach((word, i) => {
    const next = words.slice(i + 1).find((w) => !SKIP.has(w)) ?? '';
    const options = expand(word, next);
    forms = forms.flatMap((form) => options.map((option) => `${form} ${option}`));
  });
  return forms.map((form) => form.trim().replace(/\bcan not\b/g, 'cannot').replace(/'/g, ''));
}

/** Forma canônica principal. */
export function canonical(text) {
  return variants(text)[0];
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

// Terminações que mudam a gramática: work/works, watch/watches, use/used, approve/approved
const ENDINGS = ['s', 'es', 'd', 'ed'];
const sameStem = (a, b) => ENDINGS.some((end) => a + end === b || b + end === a);

/**
 * Diz se a diferença é só um deslize de digitação.
 * Uma letra trocada que forma OUTRA palavra (job/jab, make/made) ou que muda a
 * terminação (work/works) é erro de inglês, não de digitação.
 */
function isTypo(given, expected, isWord) {
  const a = given.split(' ');
  const b = expected.split(' ');
  if (a.length !== b.length) return a.join('') === b.join('') && expected.length >= 6; // espaço a mais ou a menos
  const wrong = b.map((word, i) => [a[i], word]).filter(([x, y]) => x !== y);
  if (wrong.length !== 1) return false;
  const [[typed, right]] = wrong;
  return right.length >= 4 && levenshtein(typed, right) === 1 && !sameStem(typed, right) && !isWord(typed);
}

/**
 * Confere uma resposta digitada.
 * `isWord(palavra)`: diz se a palavra existe em inglês (ver vocabulary.js).
 * Devolve { correct, typo, expected }:
 * - correct: resposta aceita
 * - typo: aceita, mas com 1 erro de digitação (o app avisa a grafia certa)
 * - expected: a forma certa para mostrar no feedback
 */
export function checkTyped(input, answers, isWord = () => false) {
  const given = variants(input);
  if (!given[0]) return { correct: false, typo: false, expected: answers[0] };
  for (const answer of answers) {
    if (variants(answer).some((form) => given.includes(form))) return { correct: true, typo: false, expected: answer };
  }
  for (const answer of answers) {
    if (variants(answer).some((form) => given.some((g) => isTypo(g, form, isWord)))) return { correct: true, typo: true, expected: answer };
  }
  // Errou: mostra a resposta aceita mais parecida com a que foi escrita
  let best = { answer: answers[0], distance: Infinity };
  for (const answer of answers) {
    const distance = levenshtein(given[0], canonical(answer));
    if (distance < best.distance) best = { answer, distance };
  }
  return { correct: false, typo: false, expected: best.answer };
}

/** Confere uma frase montada com blocos (ordem das palavras). */
export function checkOrder(chosenWords, answer) {
  return canonical(chosenWords.join(' ')) === canonical(answer);
}
