import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { aoMudarInstalacao, instalar, jaInstalado, podeInstalar } from "../../services/Instalacao";
import "./Aplicativo.css";

// Instaladores gerados pelo GitHub Actions (workflow "Aplicativos") e
// publicados na versão "aplicativos" do repositório.
const DOWNLOADS = "https://github.com/KiimSuzuke/arena-tcc/releases/download/aplicativos";
const WINDOWS = `${DOWNLOADS}/ARENA-Setup.exe`;
const ANDROID = `${DOWNLOADS}/ARENA.apk`;
const LOBBY_WINDOWS = `${DOWNLOADS}/ARENA-Lobby-Setup.exe`;
const LOBBY_ANDROID = `${DOWNLOADS}/ARENA-Lobby.apk`;
const LOBBY_LINUX = `${DOWNLOADS}/ARENA-Lobby.AppImage`;

function sistema() {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/windows/i.test(ua)) return "windows";
  if (/macintosh|mac os/i.test(ua)) return "mac";
  return "outro";
}

export default function Aplicativo() {
  const instalavel = useSyncExternalStore(aoMudarInstalacao, podeInstalar, () => false);
  const [resultado, setResultado] = useState("");
  const [meu] = useState(sistema);
  const instalado = jaInstalado();

  useEffect(() => {
    document.title = "Aplicativo ARENA — computador e celular";
  }, []);

  async function instalarAgora() {
    const r = await instalar();
    setResultado(r === "accepted" ? "Pronto! O ARENA foi instalado." : r === "dismissed" ? "Instalação cancelada." : "");
  }

  const cartoes = [
    {
      id: "windows",
      titulo: "Windows",
      icone: "🖥️",
      texto: "Aplicativo para computador: transmissão de tela em até 1920×1080 a 60 fps (com o som do computador, se quiser), notificações e atualização automática.",
      acao: (
        <a className="ap-botao" href={WINDOWS} rel="noopener">
          Baixar para Windows <small>(.exe)</small>
        </a>
      ),
      nota: "Na primeira vez o Windows pode mostrar “O Windows protegeu o computador”: clique em Mais informações → Executar assim mesmo (o instalador não tem assinatura paga).",
    },
    {
      id: "android",
      titulo: "Android",
      icone: "📱",
      texto: "Aplicativo para celular com chat, voz, câmera e transmissão da tela do celular no Lobby. Avisa quando há versão nova e atualiza por cima.",
      acao: (
        <a className="ap-botao" href={ANDROID} rel="noopener">
          Baixar para Android <small>(.apk)</small>
        </a>
      ),
      nota: "Ao abrir o arquivo, permita “instalar apps desta fonte”. Prefere sem arquivo? Use “Instalar pelo navegador” no Chrome.",
    },
    {
      id: "ios",
      titulo: "iPhone e iPad",
      icone: "📲",
      texto: "Instale direto pelo Safari, sem App Store:",
      acao: (
        <ol className="ap-passos">
          <li>Abra o ARENA no <strong>Safari</strong>.</li>
          <li>Toque em <strong>Compartilhar</strong> (quadrado com a seta).</li>
          <li>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
        </ol>
      ),
    },
    {
      id: "navegador",
      titulo: "Mac, Linux e Chromebook",
      icone: "🌐",
      texto: "No Chrome ou no Edge, o ARENA vira um aplicativo com janela própria e atualiza sozinho.",
      acao: instalavel ? (
        <button type="button" className="ap-botao" onClick={instalarAgora}>
          Instalar pelo navegador
        </button>
      ) : (
        <p className="ap-dica">
          {instalado
            ? "Você já está usando o ARENA instalado."
            : "Use o ícone de instalar na barra de endereço (⊕) ou o menu do navegador → Instalar ARENA."}
        </p>
      ),
    },
  ];

  const recomendado = meu === "mac" || meu === "outro" ? "navegador" : meu;

  return (
    <main className="conteudo ap-pagina">
      <section className="ap-topo">
        <img src="/icone-192.png" alt="" width="112" height="112" />
        <div>
          <h1>ARENA no computador e no celular</h1>
          <p>
            Campeonatos, rankings, draft, TFT e o <Link to="/lobby">ARENA Lobby</Link> (bate-papo, chamadas e
            transmissão de tela com os amigos) num aplicativo de verdade. Mesma conta, tudo sincronizado.
          </p>
          {instalavel && (
            <button type="button" className="ap-botao ap-botao-grande" onClick={instalarAgora}>
              Instalar agora
            </button>
          )}
          {resultado && <p role="status" className="ap-resultado">{resultado}</p>}
        </div>
      </section>

      <ul className="ap-cartoes">
        {cartoes.map((c) => (
          <li key={c.id} className="ap-cartao" data-recomendado={c.id === recomendado || undefined}>
            {c.id === recomendado && <span className="ap-selo">Recomendado para você</span>}
            <h2>
              {c.icone && <span aria-hidden="true">{c.icone} </span>}
              {c.titulo}
            </h2>
            <p>{c.texto}</p>
            {c.acao}
            {c.nota && <p className="ap-dica">{c.nota}</p>}
          </li>
        ))}
      </ul>

      <section className="ap-lobby" id="lobby" aria-labelledby="ap-lobby-titulo">
        <img src="/icones-lobby/icone-192.png" alt="" width="88" height="88" />
        <div>
          <h2 id="ap-lobby-titulo">ARENA Lobby: o bate-papo em um app separado</h2>
          <p>
            Só o Lobby (amigos, servidores, chamadas e transmissões), com ícone próprio e abrindo direto nas
            conversas. O ícone do ARENA dentro dele abre o ARENA.
          </p>
          <div className="ap-lobby-botoes">
            <a className="ap-botao" href={LOBBY_WINDOWS} rel="noopener">
              Windows <small>(.exe)</small>
            </a>
            <a className="ap-botao" href={LOBBY_ANDROID} rel="noopener">
              Android <small>(.apk)</small>
            </a>
            <a className="ap-botao ap-botao-secundario" href={LOBBY_LINUX} rel="noopener">
              Linux <small>(.AppImage)</small>
            </a>
          </div>
          <p className="ap-dica">
            No iPhone, Mac ou Chromebook: abra <Link to="/lobby">arena-tcc.onrender.com/lobby</Link> e use “Adicionar à
            Tela de Início” ou “Instalar ARENA Lobby” no navegador.
          </p>
        </div>
      </section>

      <section className="ap-detalhes" aria-labelledby="ap-detalhes-titulo">
        <h2 id="ap-detalhes-titulo">O que muda no aplicativo</h2>
        <ul>
          <li>Abre direto, em janela própria, sem abas nem barra de endereço.</li>
          <li>Notificações de mensagens e chamadas do Lobby.</li>
          <li>Atualiza sozinho: toda melhoria do site já chega no aplicativo, e versões novas do app instalam por cima, sem desinstalar.</li>
          <li>Sem internet, abre a última versão vista em vez de uma tela de erro.</li>
        </ul>
        <p className="ap-dica">
          A transmissão de tela funciona no app do computador, no navegador do computador e no app do Android.
          No iPhone, o sistema não permite transmitir a tela; dá para conversar, falar e assistir.
        </p>
      </section>
    </main>
  );
}
