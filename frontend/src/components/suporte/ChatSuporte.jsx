import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import TextoComLinks from "../ui/TextoComLinks";

import {
  avisarDigitando,
  conversaAtual,
  enviarAcao,
  enviarMensagem,
  guardarToken,
  lerToken,
  novaConversa,
  ouvirEventos,
  statusSuporte,
} from "../../services/SuporteService";
import "./ChatSuporte.css";

const SUGESTOES = [
  "Quais times estão na Divisão S?",
  "O que há de novo no blog?",
  "Quero fazer uma parceria",
  "Como inscrevo meu time num campeonato?",
  "Quero falar com o suporte",
];

const ROTULOS_ACAO = {
  resolveu: "Resolveu ✓",
  nao_resolveu: "Não resolveu",
  transferir_sim: "Sim, transferir",
  transferir_nao: "Não, obrigado",
};

const STATUS_ACAO = {
  resolveu: "bot",
  nao_resolveu: "bot",
  transferir_sim: "oferta",
  transferir_nao: "oferta",
};

function Envelope() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
    </svg>
  );
}

function hora(data) {
  try {
    return new Date(data).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function legendaStatus(status, online) {
  switch (status) {
    case "aguardando":
      return online ? "Aguardando um atendente…" : "Suporte offline — responderemos por e-mail";
    case "humano":
      return "Você está falando com o suporte";
    case "email":
      return "Informe seu e-mail para resposta";
    case "encerrada":
      return "Conversa encerrada";
    default:
      return "Assistente virtual (IA)";
  }
}

export default function ChatSuporte() {
  const { pathname } = useLocation();
  const [aberto, setAberto] = useState(false);
  const [conversa, setConversa] = useState(null); // { id, status, online, horario }
  const [mensagens, setMensagens] = useState([]);
  const [token, setToken] = useState(lerToken);
  const [texto, setTexto] = useState("");
  const [digitando, setDigitando] = useState(null); // "bot" | "atendente" | null
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [naoLidas, setNaoLidas] = useState(0);
  const [statusGeral, setStatusGeral] = useState(null);

  const listaRef = useRef(null);
  const campoRef = useRef(null);
  const botaoRef = useRef(null);
  const abertoRef = useRef(false);
  const mensagensRef = useRef([]);
  const ultimoDigitando = useRef(0);
  const temporizadorDigitando = useRef(null);

  useEffect(() => {
    abertoRef.current = aberto;
    mensagensRef.current = mensagens;
  }, [aberto, mensagens]);

  // A página do chamado (link do e-mail) entrega a chave de acesso: o chat
  // passa a usar essa conversa.
  useEffect(() => {
    const trocar = (evento) => {
      const novo = evento.detail?.token;
      if (!novo) return;
      setToken(novo);
      setConversa(null);
      setMensagens([]);
    };
    window.addEventListener("arena:suporte-token", trocar);
    return () => window.removeEventListener("arena:suporte-token", trocar);
  }, []);

  // Status do atendimento (online/offline) para o cabeçalho.
  useEffect(() => {
    const controle = new AbortController();
    statusSuporte(controle.signal).then(setStatusGeral).catch(() => null);
    return () => controle.abort();
  }, []);

  const carregar = useCallback(async (tk) => {
    try {
      const dados = await conversaAtual(tk);
      setConversa({ id: dados.id, status: dados.status, online: dados.online, horario: dados.horario });
      setMensagens(dados.mensagens);
      if (dados.mensagens.at(-1)?.autor !== "usuario") setDigitando(null);
      return dados;
    } catch (error) {
      if (error.status === 404) {
        guardarToken(null);
        setToken(null);
        setConversa(null);
        setMensagens([]);
      }
      return null;
    }
  }, []);

  // Retoma a conversa deste navegador (se houver).
  useEffect(() => {
    if (!token) return undefined;
    const controle = new AbortController();
    conversaAtual(token, controle.signal)
      .then((dados) => {
        setConversa({ id: dados.id, status: dados.status, online: dados.online, horario: dados.horario });
        setMensagens(dados.mensagens);
      })
      .catch((error) => {
        if (error.status === 404) {
          guardarToken(null);
          setToken(null);
          setConversa(null);
          setMensagens([]);
        }
      });
    return () => controle.abort();
  }, [token]);

  // Tempo real: mensagens, status e "digitando".
  const ativa = Boolean(token && conversa && conversa.status !== "encerrada");
  useEffect(() => {
    if (!ativa) return undefined;

    return ouvirEventos("/suporte/eventos", {
      cabecalhos: { "X-Suporte-Token": token },
      aoReconectar: () => carregar(token),
      aoEvento: (evento) => {
        if (evento.tipo === "mensagem") {
          const m = evento.mensagem;
          setMensagens((atuais) => {
            if (atuais.some((x) => x.id === m.id)) return atuais;
            const semPendente = m.autor === "usuario"
              ? atuais.filter((x) => !(x.pendente && x.texto === m.texto))
              : atuais;
            return [...semPendente, m];
          });
          if (m.autor !== "usuario") {
            setDigitando(null);
            if (!abertoRef.current) setNaoLidas((n) => n + 1);
          }
        } else if (evento.tipo === "status") {
          setConversa((c) => (c ? { ...c, status: evento.status } : c));
        } else if (evento.tipo === "digitando" && evento.quem !== "usuario") {
          setDigitando(evento.quem);
          window.clearTimeout(temporizadorDigitando.current);
          temporizadorDigitando.current = window.setTimeout(
            () => setDigitando(null),
            evento.quem === "bot" ? 50000 : 6000
          );
        }
      },
    });
  }, [ativa, token, carregar]);

  // Rede de segurança: enquanto a assistente "escreve", confere a conversa a
  // cada 3 s (se algum evento em tempo real se perder no caminho, a resposta
  // aparece do mesmo jeito).
  useEffect(() => {
    if (digitando !== "bot" || !token) return undefined;
    const intervalo = window.setInterval(() => carregar(token), 3000);
    return () => window.clearInterval(intervalo);
  }, [digitando, token, carregar]);

  // Rola para a última mensagem.
  useEffect(() => {
    const lista = listaRef.current;
    if (lista) lista.scrollTop = lista.scrollHeight;
  }, [mensagens, digitando, aberto]);

  async function abrir() {
    setAberto(true);
    setNaoLidas(0);
    setErro("");

    if (!token || !conversa || conversa.status === "encerrada") {
      if (token && !conversa) return;
      await comecar();
    }

    window.setTimeout(() => campoRef.current?.focus(), 50);
  }

  async function comecar() {
    try {
      const dados = await novaConversa(pathname);
      guardarToken(dados.token);
      setToken(dados.token);
      setConversa({ id: dados.id, status: dados.status, online: dados.online, horario: dados.horario });
      setMensagens(dados.mensagens);
    } catch (error) {
      setErro(error.message);
    }
  }

  function fechar() {
    setAberto(false);
    botaoRef.current?.focus();
  }

  async function enviar(conteudo) {
    const valor = (conteudo ?? texto).trim();
    if (!valor || !token || enviando) return;

    setEnviando(true);
    setErro("");
    const temporario = { id: `p-${Date.now()}`, autor: "usuario", texto: valor, pendente: true, criadoEm: new Date().toISOString() };
    setMensagens((atuais) => [...atuais, temporario]);
    if (conteudo === undefined) setTexto("");

    try {
      await enviarMensagem(token, valor);
      // A assistente vai responder: já mostra "escrevendo…" (isso também liga
      // a conferência periódica, caso o tempo real atrase).
      if (conversa?.status === "bot" || conversa?.status === "oferta") {
        setDigitando("bot");
        window.clearTimeout(temporizadorDigitando.current);
        temporizadorDigitando.current = window.setTimeout(() => setDigitando(null), 50000);
      }
      // Se o tempo real estiver fora do ar, busca a conversa.
      window.setTimeout(() => {
        if (mensagensRef.current.some((x) => x.id === temporario.id)) carregar(token);
      }, 2500);
    } catch (error) {
      setMensagens((atuais) => atuais.filter((x) => x.id !== temporario.id));
      if (error.status === 409) await carregar(token);
      setErro(error.message);
      if (conteudo === undefined) setTexto(valor);
    } finally {
      setEnviando(false);
      campoRef.current?.focus();
    }
  }

  async function agir(acao) {
    if (!token) return;
    setErro("");
    try {
      await enviarAcao(token, acao);
      if (acao === "nao_resolveu") {
        setDigitando("bot");
        window.clearTimeout(temporizadorDigitando.current);
        temporizadorDigitando.current = window.setTimeout(() => setDigitando(null), 50000);
      } else {
        // Rede de segurança caso o evento em tempo real se perca.
        window.setTimeout(() => carregar(token), 1500);
      }
    } catch (error) {
      setErro(error.message);
      carregar(token);
    }
  }

  function aoDigitar(valor) {
    setTexto(valor);
    if (conversa && ["aguardando", "humano"].includes(conversa.status) && Date.now() - ultimoDigitando.current > 4000) {
      ultimoDigitando.current = Date.now();
      avisarDigitando(token);
    }
  }

  if (pathname.startsWith("/admin")) return null;

  const status = conversa?.status;
  const online = conversa?.online ?? statusGeral?.online ?? false;
  const horario = conversa?.horario ?? statusGeral?.horario ?? "";
  const ultima = mensagens[mensagens.length - 1];
  const soSaudacao = mensagens.length === 1 && mensagens[0].autor === "bot";
  const encerrada = status === "encerrada";

  return (
    <div className="cs-raiz">
      {aberto && (
        <section
          className="cs-painel"
          role="dialog"
          aria-label="Chat de suporte"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              fechar();
            }
          }}
        >
          <header className="cs-topo">
            <span className="cs-avatar" aria-hidden="true"><Envelope /></span>
            <div className="cs-titulo">
              <h2>Suporte ARENA</h2>
              <p>
                <span className={`cs-ponto ${online ? "on" : ""}`} aria-hidden="true" />
                {legendaStatus(status, online)}
              </p>
            </div>
            {status && !encerrada && (
              <button type="button" className="cs-icone" title="Encerrar conversa" onClick={() => agir("encerrar")}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14" /></svg>
                <span className="sr-only">Encerrar conversa</span>
              </button>
            )}
            <button type="button" className="cs-icone" title="Fechar o chat" onClick={fechar}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
              <span className="sr-only">Fechar o chat</span>
            </button>
          </header>

          <p className="cs-horario">
            Atendimento humano: {horario || "dias úteis, das 10h às 15h"}
            {online ? " · online agora" : " · fora do horário"}
          </p>

          <div className="cs-mensagens" ref={listaRef} role="log" aria-live="polite" aria-label="Mensagens">
            {mensagens.map((m) => (
              <div key={m.id} className={`cs-msg ${m.autor}${m.pendente ? " pendente" : ""}`}>
                {m.autor === "bot" && <span className="cs-autor">Assistente ARENA · IA</span>}
                {m.autor === "atendente" && <span className="cs-autor">{m.autorNome ?? "Atendente"} · Suporte</span>}
                <p>
                  <TextoComLinks texto={m.texto} />
                </p>
                {m.autor !== "sistema" && <time dateTime={m.criadoEm}>{m.pendente ? "enviando…" : hora(m.criadoEm)}</time>}
                {m === ultima && m.acoes && STATUS_ACAO[m.acoes[0]] === status && (
                  <div className="cs-acoes">
                    {m.acoes.map((acao) => (
                      <button key={acao} type="button" className={acao.endsWith("sim") || acao === "resolveu" ? "principal" : ""} onClick={() => agir(acao)}>
                        {ROTULOS_ACAO[acao] ?? acao}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {soSaudacao && (
              <div className="cs-sugestoes" aria-label="Sugestões">
                {SUGESTOES.map((s) => (
                  <button key={s} type="button" onClick={() => enviar(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}

            {digitando && (
              <div className="cs-digitando" role="status">
                <span aria-hidden="true"><i /><i /><i /></span>
                {digitando === "bot" ? "A assistente está escrevendo…" : "O suporte está digitando…"}
              </div>
            )}
          </div>

          {erro && <p className="cs-erro" role="alert">{erro}</p>}

          {encerrada ? (
            <div className="cs-novo">
              <button type="button" onClick={comecar}>Começar nova conversa</button>
            </div>
          ) : (
            <form
              className="cs-envio"
              onSubmit={(e) => {
                e.preventDefault();
                enviar();
              }}
            >
              <label htmlFor="cs-campo" className="sr-only">Sua mensagem</label>
              <textarea
                id="cs-campo"
                ref={campoRef}
                rows={1}
                maxLength={1000}
                value={texto}
                disabled={!conversa}
                placeholder={status === "email" ? "Digite seu e-mail…" : "Escreva sua mensagem…"}
                onChange={(e) => aoDigitar(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    enviar();
                  }
                }}
              />
              <button type="submit" disabled={!texto.trim() || enviando || !conversa} title="Enviar">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l-.1 6.5L15 12l-11.7 1.9z" /></svg>
                <span className="sr-only">Enviar</span>
              </button>
            </form>
          )}
          <p className="cs-aviso">Não envie senhas no chat. As mensagens podem ser processadas por IA.</p>
        </section>
      )}

      <button
        ref={botaoRef}
        type="button"
        className="cs-botao"
        aria-expanded={aberto}
        aria-haspopup="dialog"
        onClick={() => (aberto ? fechar() : abrir())}
      >
        <Envelope />
        <span className="cs-dica" aria-hidden="true">Suporte Online</span>
        <span className="sr-only">Suporte Online — {aberto ? "fechar" : "abrir"} chat</span>
        {naoLidas > 0 && !aberto && (
          <span className="cs-contador" aria-label={`${naoLidas} nova(s) mensagem(ns)`}>{naoLidas}</span>
        )}
      </button>
    </div>
  );
}
