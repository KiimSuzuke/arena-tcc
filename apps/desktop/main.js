// ARENA para computador (Windows e Linux): janela própria do site, com o
// ARENA Lobby funcionando por completo (notificações, voz, câmera e
// transmissão de tela) e ícone na bandeja para continuar recebendo mensagens.
const { app, BrowserWindow, Menu, Tray, desktopCapturer, dialog, ipcMain, nativeImage, session, shell } = require("electron");
const path = require("node:path");

// Atualização automática (Windows e Linux): baixa a versão nova publicada no
// GitHub e instala ao reiniciar, sem desinstalar nada.
let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch {
  autoUpdater = null;
}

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

  // Transmissão de tela do Lobby: seletor próprio (telas e janelas com
  // miniatura e, no Windows, a opção de enviar o som do computador).
  s.setDisplayMediaRequestHandler((pedido, responder) => {
    // O Electron aceita uma única resposta: null recusa, { video } transmite.
    let respondido = false;
    const responder1 = (streams) => {
      if (respondido) return;
      respondido = true;
      try {
        responder(streams);
      } catch (erro) {
        console.error("Transmissão de tela:", erro);
      }
    };
    const origem = pedido.frame?.url || pedido.securityOrigin || "";
    if (!doSite(origem)) {
      responder1(null);
      return;
    }
    escolherFonte(Boolean(pedido.audioRequested))
      .then((escolha) => {
        if (!escolha) return responder1(null);
        const streams = { video: escolha.fonte };
        if (escolha.som && process.platform === "win32") streams.audio = "loopback";
        responder1(streams);
      })
      .catch(() => responder1(null));
  });
}

// Abre o seletor de tela e espera a escolha (null = cancelou).
let seletorAberto = null;
function escolherFonte(somPedido) {
  if (seletorAberto) {
    seletorAberto.focus();
    return Promise.resolve(null);
  }
  return new Promise((resolver) => {
    let fontes = [];
    let terminou = false;
    const janelaSeletor = new BrowserWindow({
      parent: janela ?? undefined,
      modal: Boolean(janela),
      width: 780,
      height: 560,
      minWidth: 520,
      minHeight: 420,
      title: "Transmitir no ARENA Lobby",
      icon: ICONE,
      backgroundColor: "#14121d",
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, "preload-seletor.js"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    seletorAberto = janelaSeletor;
    janelaSeletor.setMenu(null);

    const concluir = (valor) => {
      if (terminou) return;
      terminou = true;
      ipcMain.removeHandler("seletor:fontes");
      ipcMain.removeAllListeners("seletor:escolher");
      ipcMain.removeAllListeners("seletor:cancelar");
      seletorAberto = null;
      if (!janelaSeletor.isDestroyed()) janelaSeletor.close();
      resolver(valor);
    };

    ipcMain.removeHandler("seletor:fontes");
    ipcMain.handle("seletor:fontes", async (evento) => {
      if (evento.sender !== janelaSeletor.webContents) return { fontes: [], somDisponivel: false };
      fontes = await desktopCapturer.getSources({
        types: ["screen", "window"],
        thumbnailSize: { width: 384, height: 216 },
      });
      const telas = fontes.filter((f) => f.id.startsWith("screen:"));
      return {
        somDisponivel: process.platform === "win32" && somPedido,
        fontes: fontes
          .filter((f) => f.id.startsWith("screen:") || (f.name && f.name !== "ARENA" && f.name !== "Transmitir no ARENA Lobby"))
          .map((f) => ({
            id: f.id,
            tipo: f.id.startsWith("screen:") ? "screen" : "window",
            nome: f.id.startsWith("screen:")
              ? telas.length > 1
                ? `Tela ${telas.indexOf(f) + 1}`
                : "Tela inteira"
              : f.name.slice(0, 80),
            miniatura: f.thumbnail && !f.thumbnail.isEmpty() ? f.thumbnail.toDataURL() : "",
          })),
      };
    });
    ipcMain.on("seletor:escolher", (evento, escolha) => {
      if (evento.sender !== janelaSeletor.webContents) return;
      const fonte = fontes.find((f) => f.id === escolha?.id);
      concluir(fonte ? { fonte, som: Boolean(escolha.som) } : null);
    });
    ipcMain.on("seletor:cancelar", (evento) => {
      if (evento.sender === janelaSeletor.webContents) concluir(null);
    });

    janelaSeletor.on("closed", () => concluir(null));
    janelaSeletor.once("ready-to-show", () => janelaSeletor.show());
    janelaSeletor.loadFile(path.join(__dirname, "seletor.html"));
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

function verificarAtualizacoes() {
  if (!app.isPackaged || !autoUpdater) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("error", () => null);
  autoUpdater.on("update-downloaded", async (info) => {
    const { response } = await dialog.showMessageBox(janela && !janela.isDestroyed() ? janela : undefined, {
      type: "info",
      title: "Atualização do ARENA",
      message: `A versão ${info.version} do ARENA está pronta.`,
      detail: "Reinicie para usar agora. Se preferir, ela é instalada sozinha quando você fechar o ARENA.",
      buttons: ["Reiniciar agora", "Depois"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) {
      saindo = true;
      autoUpdater.quitAndInstall(true, true);
    }
  });
  const procurar = () => autoUpdater.checkForUpdates().catch(() => null);
  procurar();
  setInterval(procurar, 4 * 60 * 60 * 1000);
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
    verificarAtualizacoes();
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
