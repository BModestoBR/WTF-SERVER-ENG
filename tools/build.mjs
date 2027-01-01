// Monta o index.html publicado a partir de src/.
// Uso: node tools/build.mjs          → grava index.html
//      node tools/build.mjs --check  → só confere se o index.html está em dia
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');

/** Arquivos de uma pasta de src/, em ordem fixa, com caminho no formato "js/core/db.js". */
function listFiles(dir, ext) {
  return fs.readdirSync(path.join(SRC, dir), { recursive: true })
    .map((f) => path.posix.join(dir, f.split(path.sep).join('/')))
    .filter((f) => f.endsWith(ext))
    .sort();
}
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

/** Troca cada import relativo pela marca que o carregador do app entende. */
function bundleModule(file, known) {
  return read(file).replace(/(\bfrom ')(\.{1,2}\/[^']+)(')/g, (_, a, dep, b) => {
    const target = path.posix.join(path.posix.dirname(file), dep);
    if (!known.has(target)) throw new Error(`${file}: import não encontrado (${dep})`);
    return `${a}__EA_MOD__${target}__${b}`;
  });
}

/** JSON embutido numa tag <script>: "</" precisa de escape para não fechar a tag. */
const embed = (entries) => `{${entries.map(([k, v]) => `${JSON.stringify(k)}: ${v}`).join(', ')}}`.replaceAll('</', '<\\/');

export function build() {
  const data = listFiles('content', '.json').map((f) => {
    const text = read(f);
    JSON.parse(text); // conteúdo inválido interrompe aqui, e não no iPhone
    return [f, JSON.stringify(text)];
  });
  const files = listFiles('js', '.js');
  const known = new Set(files);
  const modules = files.map((f) => [f, `{"src": ${JSON.stringify(bundleModule(f, known))}}`]);
  return read('index.template.html')
    .replace('{{DATA}}', () => embed(data))
    .replace('{{MODULES}}', () => embed(modules));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(ROOT, 'index.html');
  const html = build();
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(out, 'utf8') !== html) {
      console.error('index.html está desatualizado: rode "npm run build".');
      process.exit(1);
    }
    console.log('index.html em dia.');
  } else {
    fs.writeFileSync(out, html);
    console.log(`index.html gerado (${(Buffer.byteLength(html) / 1048576).toFixed(1)} MB).`);
  }
}
