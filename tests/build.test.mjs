import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build } from '../tools/build.mjs';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
test('index.html corresponde ao código em src/', () => assert.ok(read('index.html') === build(), 'rode "npm run build"'));
test('a versão é a mesma no Service Worker e no Perfil', () => {
  assert.equal(read('sw.js').match(/ea-v([\d.]+)/)[1], read('src/js/features/profile.js').match(/APP_VERSION = '([\d.]+)'/)[1]);
});
