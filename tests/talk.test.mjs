import test from 'node:test';
import assert from 'node:assert/strict';
import { pickStudyWords, talkUrl } from '../src/js/core/talk-link.js';
test('leva primeiro as palavras mais esquecidas, sem repetir nem quebrar o link', () => {
  const words = [{ id: 'a', word: 'Deadline' }, { id: 'b', word: 'schedule' }, { id: 'c', word: 'new' }, { id: 'd', word: 'follow up' }];
  const card = (contentId, lapses, state = 'review') => ({ contentId, lapses, state, lastReview: 1 });
  assert.deepEqual(pickStudyWords([card('a', 0), card('b', 3), card('b', 1), card('c', 9, 'new'), card('d', 7), card('zz', 5)], words), ['schedule', 'deadline']);
});
test('o link leva nível e palavras só com letras, números e hífens', () => {
  assert.match(talkUrl('B1', ['schedule', 'deadline']), /#b1-schedule-deadline$/);
  assert.match(talkUrl(null), /#a1$/);
});
