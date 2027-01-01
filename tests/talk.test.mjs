import test from 'node:test';
import assert from 'node:assert/strict';
import { pickStudyWords } from '../src/js/core/talk-words.js';
import { speechDetector, toWav, base64 } from '../src/js/core/voice-capture.js';
import { pickModels, system, turns } from '../src/js/core/john.js';
test('leva primeiro as palavras mais esquecidas, sem repetir', () => {
  const words = [{ id: 'a', word: 'Deadline' }, { id: 'b', word: 'schedule' }, { id: 'c', word: 'new' }, { id: 'd', word: 'follow up' }];
  const card = (contentId, lapses, state = 'review') => ({ contentId, lapses, state, lastReview: 1 });
  assert.deepEqual(pickStudyWords([card('a', 0), card('b', 3), card('b', 1), card('c', 9, 'new'), card('d', 7), card('zz', 5)], words), ['schedule', 'deadline']);
});
const feed = (steps) => { const d = speechDetector(); let t = 0; for (const [level, ms] of steps) for (let i = 0; i < ms; i += 100) { t += 100; const r = d(level, 100); if (r) return [r, t]; } return [null, t]; };
test('percebe o fim da fala, tolera pausa curta e desiste no silêncio', () => {
  assert.deepEqual(feed([[0.004, 1000], [0.1, 2000], [0.004, 1500], [0.1, 1000], [0.004, 5000]]), ['fim', 7500]);
  assert.deepEqual(feed([[0.004, 20000]]), ['nada', 12000]);
  assert.equal(feed([[0.1, 60000]])[1], 45000);
});
test('WAV mono de 16 kHz', () => {
  const wav = toWav([new Float32Array(48000).fill(0.5)], 48000);
  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(wav.length, 44 + 32000);
  assert.ok(Math.abs(view.getInt16(100, true) - 16383) < 3);
  assert.match(base64(wav), /^UklGR/);
});
test('escolhe modelos estáveis, novos e com cota folgada primeiro', () => {
  const m = (name, method = 'generateContent') => ({ name: `models/${name}`, supportedGenerationMethods: [method] });
  assert.deepEqual(pickModels([m('gemini-2.5-flash'), m('gemini-3.5-flash-lite'), m('gemini-3.8-flash'), m('gemini-3.1-flash-lite'), m('gemini-3.9-flash-preview'), m('gemini-3.8-flash-lite-tts'), m('gemini-2.5-flash-lite'), m('gemini-9-flash', 'embed')]),
    ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash']);
});
test('a conversa enviada começa pelo aluno e respeita nível e situação', () => {
  assert.deepEqual(turns([{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'Hello' }]).map((t) => t.role), ['user', 'model', 'user']);
  assert.match(system({ level: 'B1', scene: 'hotel', words: ['deadline'] }), /B1[\s\S]*receptionist[\s\S]*deadline/);
});
