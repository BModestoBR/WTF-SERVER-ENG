# WTF-SERVER-ENG

English Accelerator: app de inglês para brasileiros, instalável no iPhone e com uso offline.

## Como está organizado

- `src/js/`: código do app, um arquivo por tela ou assunto
- `src/content/`: conteúdo didático (trilha, gramática, leitura, frases, gírias, dicionário, teste de nível)
- `src/index.template.html`: página base, com os estilos
- `tools/build.mjs`: junta tudo no `index.html`
- `tests/`: testes automáticos
- `index.html`: **arquivo gerado**, é o que vai ao ar. Não edite direto.
- `audio-*.bin` e `audio-*.json`: pacotes de áudio

## Como alterar

Precisa só do Node 20 ou mais novo, sem instalar mais nada.

1. Edite os arquivos em `src/`.
2. Para publicar uma versão nova, mude o número em `sw.js` (`VERSION`) e em `src/js/features/profile.js` (`APP_VERSION`). Sem isso, o iPhone não baixa a atualização.
3. Rode `npm run build` e depois `npm test`.

O código em `src/` foi recuperado do `index.html` da v1.23.0. O gerador de áudio (`tools/generate_audio.py`, citado no código) não estava no repositório.
