import test from 'node:test';
import assert from 'node:assert/strict';
import { pickStudyWords } from '../src/js/core/talk-words.js';
import { speechDetector, toWav, base64 } from '../src/js/core/voice-capture.js';
import { partial, pickModels, system, turns } from '../src/js/core/john.js';
test('leva primeiro as palavras mais esquecidas, sem repetir', () => {
  const words = [{ id: 'a', word: 'Deadline' }, { id: 'b', word: 'schedule' }, { id: 'c', word: 'new' }, { id: 'd', word: 'follow up' }];
  const card = (contentId, lapses, state = 'review') => ({ contentId, lapses, state, lastReview: 1 });
  assert.deepEqual(pickStudyWords([card('a', 0), card('b', 3), card('b', 1), card('c', 9, 'new'), card('d', 7), card('zz', 5)], words), ['schedule', 'deadline']);
});
// Cada passo: [volume, duração]; a voz alterna sílabas fortes e vales, como na fala real
const feed = (steps, noise = 0.003) => {
  const d = speechDetector(); const seen = []; let t = 0;
  for (const [level, ms] of steps) for (let i = 0; i < ms; i += 50) {
    t += 50;
    const r = d(Math.max(noise, i % 400 < 300 ? level : level * 0.2), 50);
    if (r) seen.push([r, t]);
    if (r === 'fim' || r === 'nada') return seen;
  }
  return seen;
};
const names = (seen) => seen.map(([n]) => n);
test('adianta na pausa, volta atrás se o aluno continua e termina no silêncio', () => {
  const seen = feed([[0, 1000], [0.1, 2000], [0, 1200], [0.1, 1000], [0, 5000]]);
  assert.deepEqual(names(seen), ['pausa', 'voltou', 'pausa', 'fim']);
  assert.ok(seen.at(-1)[1] <= 7200, `terminou em ${seen.at(-1)[1]}`);
  assert.deepEqual(feed([[0, 20000]]), [['nada', 12000]]);
});
test('voz baixa é ouvida, e barulho constante não prende a gravação', () => {
  assert.deepEqual(names(feed([[0, 500], [0.015, 2000], [0, 3000]])), ['pausa', 'fim']);
  const noisy = feed([[0, 800], [0.2, 3000], [0, 4000]], 0.03);
  assert.equal(noisy.at(-1)[0], 'fim');
  assert.ok(noisy.at(-1)[1] < 6000, `terminou em ${noisy.at(-1)[1]}`);
  assert.equal(feed([[0, 300], [0.1, 60000]]).at(-1)[1], 45000);
  assert.deepEqual(names(feed([[0.1, 1500], [0, 3000]])), ['pausa', 'fim']); // começou a falar na hora
});
test('lê a resposta enquanto ela chega', () => {
  assert.equal(partial('{"heard":"I have', 'heard'), 'I have');
  assert.equal(partial('{"heard":"a \\"b\\" c","reply":"It\\u00', 'reply'), 'It');
  assert.equal(partial('{"heard":"x","reply":"Hi!\\', 'reply'), 'Hi!');
  assert.equal(partial('{"hea', 'heard'), '');
});
test('WAV mono de 16 kHz', () => {
  const wav = toWav([new Float32Array(48000).fill(0.5)], 48000);
  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(wav.length, 44 + 32000);
  assert.ok(Math.abs(view.getInt16(100, true) - 0.8 * 32767) < 3); // volume ajustado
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
