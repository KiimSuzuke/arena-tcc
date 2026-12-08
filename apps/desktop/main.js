// ARENA para computador (Windows e Linux): janela própria do site, com o
// ARENA Lobby funcionando por completo (notificações, voz, câmera e
// transmissão de tela) e ícone na bandeja para continuar recebendo mensagens.
const { app, BrowserWindow, Menu, Tray, desktopCapturer, dialog, nativeImage, session, shell } = require("electron");
const path = require("node:path");

const SITE = new URL(process.env.ARENA_URL || "https://arena-tcc.onrender.com");

// Páginas de login externas que precisam abrir dentro do aplicativo para a
// sessão ficar nele (Google e Riot).
const LOGIN_EXTERNO = new Set(["accounts.google.com", "auth.riotgames.com", "authenticate.riotgames.com"]);

// Permissões que o site pode pedir (e só o site do ARENA).
const PERMITIDAS = new Set(["media", "notifications", "fullscreen", "clipboard-sanitized-write", "display-capture"]);

const ICONE = path.join(__dirname, "build", "icon.png");

let janela = null;
let bandeja = null;
let saindo = false;

const doSite = (endereco) => {
  try {
    return new URL(endereco).origin === SITE.origin;
  } catch {
    return false;
  }
};

const podeNavegar = (endereco) => {
  try {
    const url = new URL(endereco);
    return url.origin === SITE.origin || (url.protocol === "https:" && LOGIN_EXTERNO.has(url.hostname));
  } catch {
    return false;
  }
};

const abrirFora = (endereco) => {
  try {
    const url = new URL(endereco);
    if (url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:") shell.openExternal(url.href);
  } catch {
    // endereço inválido: ignora
  }
};

function irPara(caminho) {
  if (!janela) criarJanela();
  janela.show();
  janela.focus();
  janela.loadURL(new URL(caminho, SITE).href);
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 380,
    minHeight: 520,
    title: "ARENA",
    icon: ICONE,
    backgroundColor: "#101117",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  janela.once("ready-to-show", () => janela.show());
  // O servidor gratuito pode levar alguns segundos para acordar: mostra a
  // janela mesmo antes de a página terminar.
  setTimeout(() => janela && !janela.isVisible() && janela.show(), 2500);

  const wc = janela.webContents;

  // Links: o próprio ARENA abre aqui; o resto, no navegador.
  wc.setWindowOpenHandler(({ url }) => {
    if (doSite(url)) wc.loadURL(url);
    else abrirFora(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (evento, url) => {
    if (!podeNavegar(url)) {
      evento.preventDefault();
      abrirFora(url);
    }
  });
  wc.on("will-redirect", (evento, url) => {
    if (!podeNavegar(url)) {
      evento.preventDefault();
      abrirFora(url);
    }
  });

  // Sem internet (ou site fora do ar): tela simples com "Tentar de novo".
  wc.on("did-fail-load", (_evento, codigo, _descricao, url, principal) => {
    if (!principal || codigo === -3) return; // -3: navegação cancelada
    const tentar = JSON.stringify(url || SITE.href);
    const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>ARENA</title>
      <body style="margin:0;display:grid;place-items:center;height:100vh;background:#101117;color:#f3f4fa;font:16px Arial,sans-serif;text-align:center">
      <div><h1 style="font-size:22px">Não foi possível abrir o ARENA</h1>
      <p style="color:#b5b7c5">Confira a sua internet. O servidor também pode estar acordando (leva alguns segundos).</p>
      <button onclick='location.href=${tentar}' style="padding:12px 22px;border:0;border-radius:10px;background:#6b4ef0;color:#fff;font-weight:700;cursor:pointer">Tentar de novo</button></div></body></html>`;
    wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  });

  // Fechar a janela deixa o ARENA na bandeja (mensagens e chamadas continuam
  // chegando), como o Discord. "Sair" no menu da bandeja encerra de vez.
  janela.on("close", (evento) => {
    if (!saindo && bandeja) {
      evento.preventDefault();
      janela.hide();
    }
  });
  janela.on("closed", () => {
    janela = null;
  });

  janela.loadURL(SITE.href);
}

function configurarSessao() {
  const s = session.defaultSession;

  // Sem "Electron" no identificador do navegador (alguns logins recusam).
  s.setUserAgent(s.getUserAgent().replace(/\s?(Electron|arena-desktop|ARENA)\/\S+/g, ""));

  s.setPermissionRequestHandler((wc, permissao, responder, detalhes) => {
    const origem = detalhes.requestingUrl || wc.getURL();
    responder(doSite(origem) && PERMITIDAS.has(permissao));
  });
  s.setPermissionCheckHandler((_wc, permissao, origem) => doSite(origem) && PERMITIDAS.has(permissao));

  // Transmissão de tela do Lobby: a pessoa escolhe a tela ou a janela.
  s.setDisplayMediaRequestHandler(async (pedido, responder) => {
    if (!doSite(pedido.frame?.url || pedido.securityOrigin || "")) return responder({});
    try {
      const fontes = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 0, height: 0 } });
      const telas = fontes.filter((f) => f.id.startsWith("screen:"));
      const janelas = fontes.filter((f) => f.id.startsWith("window:") && f.name && f.name !== "ARENA").slice(0, 8);
      const opcoes = [
        ...telas.map((f, i) => ({ fonte: f, nome: telas.length > 1 ? `Tela inteira ${i + 1}` : "Tela inteira" })),
        ...janelas.map((f) => ({ fonte: f, nome: `Janela: ${f.name.slice(0, 60)}` })),
      ];
      if (opcoes.length === 0) return responder({});

      const { response } = await dialog.showMessageBox(janela, {
        type: "question",
        title: "Transmitir no ARENA Lobby",
        message: "O que você quer transmitir?",
        buttons: [...opcoes.map((o) => o.nome), "Cancelar"],
        cancelId: opcoes.length,
        defaultId: 0,
        noLink: true,
      });
      responder(response < opcoes.length ? { video: opcoes[response].fonte } : {});
    } catch {
      responder({});
    }
  });
}

function criarMenus() {
  const modelo = [
    {
      label: "ARENA",
      submenu: [
        { label: "Início", accelerator: "Alt+Home", click: () => irPara("/") },
        { label: "ARENA Lobby", accelerator: "CmdOrCtrl+L", click: () => irPara("/lobby") },
        { type: "separator" },
        { label: "Voltar", accelerator: "Alt+Left", click: () => janela?.webContents.navigationHistory.goBack() },
        { label: "Avançar", accelerator: "Alt+Right", click: () => janela?.webContents.navigationHistory.goForward() },
        { role: "reload", label: "Recarregar" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Tela cheia" },
        { role: "zoomIn", label: "Aumentar" },
        { role: "zoomOut", label: "Diminuir" },
        { role: "resetZoom", label: "Tamanho normal" },
        { type: "separator" },
        { label: "Sair", accelerator: "CmdOrCtrl+Q", click: () => sair() },
      ],
    },
    {
      label: "Editar",
      submenu: [
        { role: "undo", label: "Desfazer" },
        { role: "redo", label: "Refazer" },
        { type: "separator" },
        { role: "cut", label: "Recortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Colar" },
        { role: "selectAll", label: "Selecionar tudo" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(modelo));

  try {
    const imagem = nativeImage.createFromPath(ICONE).resize({ width: 32, height: 32 });
    bandeja = new Tray(imagem);
    bandeja.setToolTip("ARENA");
    bandeja.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Abrir o ARENA", click: () => irPara("/") },
        { label: "Abrir o Lobby", click: () => irPara("/lobby") },
        { type: "separator" },
        { label: "Sair", click: () => sair() },
      ])
    );
    bandeja.on("click", () => {
      if (!janela) criarJanela();
      janela.show();
      janela.focus();
    });
  } catch {
    bandeja = null; // sistema sem bandeja: fechar a janela encerra o app
  }
}

function sair() {
  saindo = true;
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!janela) criarJanela();
    if (janela.isMinimized()) janela.restore();
    janela.show();
    janela.focus();
  });

  if (process.platform === "win32") app.setAppUserModelId("gg.arena.app");

  app.whenReady().then(() => {
    configurarSessao();
    criarMenus();
    criarJanela();
  });

  app.on("before-quit", () => {
    saindo = true;
  });
  app.on("window-all-closed", () => {
    if (!bandeja) app.quit();
  });
  app.on("activate", () => {
    if (!janela) criarJanela();
    else janela.show();
  });

  // Nenhuma outra janela ou webview fora do controle acima.
  app.on("web-contents-created", (_evento, conteudo) => {
    conteudo.on("will-attach-webview", (evento) => evento.preventDefault());
  });
}
