import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
globalThis.fetch = async (p) => new Response(fs.readFileSync(new URL(`../src/${p}`, import.meta.url)));
const { checkTyped, checkOrder } = await import('../src/js/core/answers.js');
const { loadIsWord } = await import('../src/js/core/vocabulary.js');
const isWord = await loadIsWord();
const check = (given, ...answers) => checkTyped(given, answers, isWord);
const J = (f) => JSON.parse(fs.readFileSync(new URL(`../src/content/${f}`, import.meta.url)));
const questions = [...J('path/units.json').flatMap((u) => u.phases.flatMap((p) => p.test.questions)), ...J('grammar/topics.json').flatMap((t) => t.exercises), ...J('reading/texts.json').flatMap((t) => t.questions)];

test('contrações equivalem à forma completa', () => {
  for (const [a, b] of [["He'll call", 'He will call'], ["You'd better go", 'You had better go'], ["He's been here", 'He has been here'], ["He's already been here", 'He has already been here'], ["She'd like it", 'She would like it'], ["I'd never seen it", 'I had never seen it'], ["It's broken", 'It is broken'], ["It's broken down", 'It has broken down'], ["Who's that?", 'Who is that?'], ["You shouldn't go", 'You should not go'], ["I can't go", 'I can not go'], ["I'd need help", 'I would need help'], ['I’m fine', 'I am fine']]) {
    assert.deepEqual([check(a, b).correct, check(a, b).typo], [true, false], `${a} = ${b}`);
    assert.deepEqual([check(b, a).correct, check(b, a).typo], [true, false], `${b} = ${a}`);
  }
});
test('contração não esconde erro de gramática', () => {
  for (const [a, b] of [['He is been here', "He's been here"], ['You would better go', "You'd better go"], ['I had like it', "I'd like it"]]) assert.equal(check(a, b).correct, false, a);
});
test('erro de gramática não passa como digitação', () => {
  for (const [a, b] of [['She work here', 'She works here'], ['I want cat', 'I want cats'], ['use to live', 'used to live'], ['If he approve it', 'If he approves it'], ['I make it yesterday', 'I made it yesterday'], ['I love my new jab', 'I love my new job']]) assert.equal(check(a, b).correct, false, a);
});
test('deslize de digitação continua aceito, com aviso', () => {
  for (const [a, b] of [['tomorow', 'tomorrow'], ['I have a meetimg', 'I have a meeting'], ['The documnt is ready', 'The document is ready']]) assert.deepEqual(check(a, b), { correct: true, typo: true, expected: b });
});
test('todas as respostas do conteúdo são aceitas como estão', () => {
  for (const q of questions) {
    for (const a of q.answers ?? []) assert.deepEqual([checkTyped(a, q.answers, isWord).correct, checkTyped(a, q.answers, isWord).typo], [true, false], q.id);
    if (q.type === 'reorder') assert.ok(checkOrder(q.answer.split(' '), q.answer), q.id);
  }
});
test('nenhum ditado aceita a falta do "s" no fim de uma palavra', () => {
  const accepted = [];
  for (const q of questions.filter((x) => x.type === 'dictation')) {
    const words = q.answers[0].split(' ');
    words.forEach((w, i) => {
      if (!/^[a-z]{3,}s[.,?!]?$/i.test(w)) return;
      const given = words.with(i, w.replace(/s([.,?!]?)$/i, '$1')).join(' ');
      if (checkTyped(given, q.answers, isWord).correct) accepted.push(given);
    });
  }
  assert.deepEqual(accepted, []);
});
