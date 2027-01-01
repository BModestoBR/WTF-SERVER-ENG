import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFixes, pickStudyWords } from '../src/js/features/talk.js';
const fix = { said: 'I have 30 years', better: 'I am 30 years old', why: 'Idade usa "be".' };
test('lê as correções do John e descarta as incompletas', () => {
  assert.deepEqual(parseFixes(`\n${JSON.stringify({ ea: 'conversa', v: 1, fixes: [fix, { said: 'x' }, null] })} `), [fix]);
});
test('correção com aspas curvas dentro do texto não quebra', () => {
  const curly = { ...fix, why: 'Use “be” para idade.' };
  assert.deepEqual(parseFixes(JSON.stringify({ ea: 'conversa', fixes: [curly] })), [curly]);
});
test('recusa texto que não veio da conversa', () => {
  for (const t of ['', 'oi', '[]', 'null', '{"fixes":[]}']) assert.equal(parseFixes(t), null);
});
test('leva primeiro as palavras mais esquecidas, sem repetir', () => {
  const words = [{ id: 'a', word: 'deadline' }, { id: 'b', word: 'schedule' }, { id: 'c', word: 'new' }];
  const card = (contentId, lapses, state = 'review') => ({ contentId, lapses, state, lastReview: 1 });
  assert.deepEqual(pickStudyWords([card('a', 0), card('b', 3), card('b', 1), card('c', 9, 'new'), card('zz', 5)], words), ['schedule', 'deadline']);
});
