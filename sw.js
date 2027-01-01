// =============================================================
//  sw.js — Service Worker: guarda o app inteiro no iPhone
//  No primeiro acesso (com internet) baixa todos os arquivos.
//  Depois, abre direto do cache, mesmo em modo avião.
//  Ao publicar uma versão nova, mude VERSION para o iPhone
//  baixar os arquivos novos na próxima abertura com internet.
// =============================================================

const VERSION = 'ea-v1.34.0';
const VOICE = 'ea-voz-1'; // voz do John: fica guardada entre as versões do app

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icone-180.png',
  './icone-192.png',
  './icone-512.png',
];

// Instalação: baixa tudo de uma vez. Se algum arquivo falhar, a versão não é instalada pela metade.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

// Ativação: apaga caches de versões antigas.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION && key !== VOICE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Pedidos: primeiro o cache do iPhone; só usa a internet para o que não estiver guardado.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Pacotes de áudio vão direto para o IndexedDB (audio.js): não duplicar no cache
  if (/\/audio-[^/]+$/.test(url.pathname)) return;

  // Voz do John: os arquivos grandes são guardados por voz/voz.js; os pequenos, aqui
  if (/\/voz\/[^/]+$/.test(url.pathname)) {
    if (/\.(onnx|wasm|json)$/.test(url.pathname)) return;
    event.respondWith(caches.open(VOICE).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    }));
    return;
  }

  // Abrir o app (qualquer endereço) sempre entrega o index.html guardado
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => cached || fetch(request)),
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
