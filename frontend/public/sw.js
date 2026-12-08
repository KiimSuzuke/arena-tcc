// Service worker do ARENA: deixa o site instalável como aplicativo
// (computador e celular) e abre a última versão vista quando a internet cai.
//
// - Páginas: rede primeiro; sem rede, a última página inicial guardada.
// - /assets/* (nome com hash, nunca muda): cache primeiro.
// - Ícones e manifest: rede primeiro, com cópia de reserva.
// - API, eventos ao vivo e outros domínios: nunca passam pelo cache.

const VERSAO = "arena-v1";
const CASCA = "/";
const BASICOS = ["/", "/favicon.svg", "/icone-192.png", "/icone-512.png", "/manifest.webmanifest"];

self.addEventListener("install", (evento) => {
  // Guarda a casca do site e os arquivos que o index.html carrega, para a
  // página inicial abrir mesmo sem internet.
  evento.waitUntil(
    caches
      .open(VERSAO)
      .then(async (cache) => {
        await cache.addAll(BASICOS);
        const html = await (await cache.match(CASCA))?.text();
        const arquivos = [...new Set(html?.match(/\/assets\/[\w.-]+\.(?:js|css)/g) ?? [])];
        await cache.addAll(arquivos);
      })
      .catch(() => null)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Nova versão do site: guarda a página e os arquivos dela.
async function guardarCasca(resposta) {
  const cache = await caches.open(VERSAO);
  const html = await resposta.clone().text();
  await cache.put(CASCA, resposta);
  const arquivos = [...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css)/g) ?? [])];
  const faltando = [];
  for (const a of arquivos) if (!(await cache.match(a, { ignoreVary: true }))) faltando.push(a);
  if (faltando.length === 0) return;
  // Site atualizado: descarta os arquivos da versão anterior.
  for (const pedido of await cache.keys()) {
    const caminho = new URL(pedido.url).pathname;
    if (caminho.startsWith("/assets/") && !arquivos.includes(caminho)) await cache.delete(pedido);
  }
  await cache.addAll(faltando).catch(() => null);
}

self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  if (pedido.method !== "GET") return;

  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  if (pedido.mode === "navigate") {
    evento.respondWith(
      fetch(pedido)
        .then((resposta) => {
          if (resposta.ok && url.pathname === "/") guardarCasca(resposta.clone());
          return resposta;
        })
        .catch(async () => (await caches.match(CASCA, { ignoreVary: true })) ?? Response.error())
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    evento.respondWith(
      caches.match(pedido, { ignoreVary: true }).then(
        (guardada) =>
          guardada ??
          fetch(pedido).then((resposta) => {
            if (resposta.ok) {
              const copia = resposta.clone();
              caches.open(VERSAO).then((cache) => cache.put(pedido, copia));
            }
            return resposta;
          })
      )
    );
    return;
  }

  evento.respondWith(
    fetch(pedido)
      .then((resposta) => {
        if (resposta.ok && BASICOS.includes(url.pathname)) {
          const copia = resposta.clone();
          caches.open(VERSAO).then((cache) => cache.put(pedido, copia));
        }
        return resposta;
      })
      .catch(async () => (await caches.match(pedido, { ignoreVary: true })) ?? Response.error())
  );
});

// Toque numa notificação do Lobby: foca a janela aberta ou abre o Lobby.
self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const destino = evento.notification.data?.url ?? "/lobby";
  evento.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      const aberta = janelas.find((j) => new URL(j.url).origin === self.location.origin);
      if (aberta) {
        aberta.navigate?.(destino).catch(() => null);
        return aberta.focus();
      }
      return self.clients.openWindow(destino);
    })
  );
});
