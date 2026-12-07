import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import { mensagemErro } from "../../services/api";
import {
  abrirConversaAdmin,
  atendenteDigitando,
  encerrarConversa,
  listarConversas,
  ouvirEventos,
  responderConversa,
  testarIA,
} from "../../services/SuporteService";
import TextoComLinks from "../ui/TextoComLinks";
import "./ChatSuporte.css";

const STATUS = {
  aguardando: ["Aguardando", "aguardando"],
  humano: ["Em atendimento", "humano"],
  email: ["Pedindo e-mail", "email"],
  oferta: ["Oferta de transferência", "oferta"],
  bot: ["Com a assistente", "bot"],
  encerrada: ["Encerrada", "encerrada"],
};

function quando(data) {
  try {
    const d = new Date(data);
    const hoje = new Date().toDateString() === d.toDateString();
    return d.toLocaleString("pt-BR", hoje ? { hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// Painel do atendente: conversas do chat de suporte em tempo real.
export default function AdminSuporte() {
  const [parametros, setParametros] = useSearchParams();
  const selecionada = Number(parametros.get("c")) || null;

  const [lista, setLista] = useState(null);
  const [filtro, setFiltro] = useState("abertas");
  const [conversaCarregada, setConversa] = useState(null);
  const [resposta, setResposta] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [conexao, setConexao] = useState("conectando");
  const [digitando, setDigitando] = useState(false);
  const [teste, setTeste] = useState(null);
  const [permissao, setPermissao] = useState(() =>
    "Notification" in window ? Notification.permission : "indisponivel"
  );

  const listaRef = useRef(null);
  const selecionadaRef = useRef(selecionada);
  const recarregarLista = useRef(null);
  const ultimoDigitando = useRef(0);

  useEffect(() => {
    selecionadaRef.current = selecionada;
  }, [selecionada]);

  const atualizarLista = useCallback(() => {
    listarConversas(filtro).then(setLista).catch((e) => setErro(mensagemErro(e)));
  }, [filtro]);

  useEffect(() => {
    atualizarLista();
  }, [atualizarLista]);

  const abrir = useCallback((id) => {
    abrirConversaAdmin(id).then(setConversa).catch((e) => setErro(mensagemErro(e)));
  }, []);

  useEffect(() => {
    if (selecionada) abrir(selecionada);
  }, [selecionada, abrir]);

  // Tempo real.
  useEffect(() => {
    let espera = null;
    const pare = ouvirEventos("/admin/suporte/eventos", {
      aoEstado: setConexao,
      aoReconectar: () => {
        atualizarLista();
        if (selecionadaRef.current) abrir(selecionadaRef.current);
      },
      aoEvento: (evento) => {
        if (evento.conversaId === selecionadaRef.current) {
          if (evento.tipo === "mensagem") {
            setDigitando(false);
            setConversa((c) =>
              c && !c.mensagens.some((m) => m.id === evento.mensagem.id)
                ? { ...c, mensagens: [...c.mensagens, evento.mensagem] }
                : c
            );
          } else if (evento.tipo === "status") {
            setConversa((c) => (c ? { ...c, status: evento.status } : c));
          } else if (evento.tipo === "digitando" && evento.quem === "usuario") {
            setDigitando(true);
            window.setTimeout(() => setDigitando(false), 6000);
          }
        }
        if (evento.tipo !== "digitando") {
          window.clearTimeout(espera);
          espera = window.setTimeout(() => recarregarLista.current?.(), 400);
        }
      },
    });
    return () => {
      window.clearTimeout(espera);
      pare();
    };
  }, [abrir, atualizarLista]);

  useEffect(() => {
    recarregarLista.current = atualizarLista;
  }, [atualizarLista]);

  useEffect(() => {
    const el = listaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [conversaCarregada?.mensagens.length, digitando]);

  async function enviar(e) {
    e.preventDefault();
    const texto = resposta.trim();
    if (!texto || !conversa) return;
    setErro("");
    setAviso("");
    try {
      const r = await responderConversa(conversa.id, texto);
      setResposta("");
      if (r?.porEmail) setAviso("A pessoa não está com o chat aberto: a resposta também foi enviada por e-mail.");
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  async function encerrar() {
    if (!conversa) return;
    try {
      await encerrarConversa(conversa.id);
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  const conversa = selecionada && conversaCarregada?.id === selecionada ? conversaCarregada : null;
  const conversas = lista?.conversas ?? [];
  const aguardando = conversas.filter((c) => c.status === "aguardando").length;

  return (
    <section className="gs-painel">
      <h2>Suporte (chat)</h2>
      <p>
        {lista?.online ? "🟢 Dentro do horário de atendimento" : "⚪ Fora do horário"} ({lista?.horario ?? "…"}).{" "}
        <span className="as-conexao">Tempo real: {conexao === "conectado" ? "conectado" : "reconectando…"}</span>
      </p>
      {lista && (
        <div className="as-ia">
          <p>
            <strong>Assistente:</strong> {lista.iaProvedor}
            {lista.ia && lista.iaModelos ? ` · modelos: ${lista.iaModelos}` : ""}
            {!lista.ia && (
              <> — para a IA gratuita, crie uma chave no Google AI Studio e cole em <code>Suporte__ChaveIA</code> no Render.</>
            )}
          </p>
          {lista.iaErro && <p className="gs-erro">Último erro da IA: {lista.iaErro}</p>}
          {permissao === "default" && (
            <button
              type="button"
              className="botao-secundario"
              onClick={() => Notification.requestPermission().then(setPermissao)}
            >
              Ativar notificações de novos atendimentos
            </button>
          )}
          <button
            type="button"
            className="botao-secundario"
            disabled={teste === "testando"}
            onClick={async () => {
              setTeste("testando");
              try {
                setTeste(await testarIA());
              } catch (error) {
                setTeste({ ok: false, detalhe: mensagemErro(error) });
              }
            }}
          >
            {teste === "testando" ? "Testando…" : "Testar IA"}
          </button>
          {teste && teste !== "testando" && (
            <p className={teste.ok ? "gs-sucesso" : "gs-erro"} role="status">
              {teste.ok ? `Funcionando (${teste.provedor}): ` : "Falhou: "}
              {teste.detalhe}
            </p>
          )}
        </div>
      )}
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {aviso && <p className="gs-sucesso" role="status">{aviso}</p>}

      <div className="as-grade">
        <div className="as-lista">
          <div className="as-filtros" role="group" aria-label="Filtro">
            <button type="button" aria-pressed={filtro === "abertas"} onClick={() => setFiltro("abertas")}>
              Abertas{aguardando ? ` (${aguardando} aguardando)` : ""}
            </button>
            <button type="button" aria-pressed={filtro === "todas"} onClick={() => setFiltro("todas")}>Todas</button>
          </div>
          {conversas.length === 0 && <p className="rk2-ajuda">Nenhuma conversa por aqui.</p>}
          <ul>
            {conversas.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="as-item"
                  aria-current={c.id === selecionada ? "true" : undefined}
                  onClick={() => setParametros({ aba: "suporte", c: String(c.id) })}
                >
                  <span className="as-item-topo">
                    <strong>{c.nome ?? "Visitante"} #{c.id}</strong>
                    <span className={`as-status ${STATUS[c.status]?.[1] ?? ""}`}>{STATUS[c.status]?.[0] ?? c.status}</span>
                  </span>
                  <small>{c.ultima ? `${c.ultima.autor === "usuario" ? "Pessoa" : c.ultima.autor === "bot" ? "IA" : c.ultima.autor === "atendente" ? "Você" : "Sistema"}: ${c.ultima.texto}` : "—"}</small>
                  <small className="as-quando">{quando(c.atualizadoEm)}</small>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="as-conversa">
          {!conversa ? (
            <p className="rk2-ajuda">Escolha uma conversa à esquerda.</p>
          ) : (
            <>
              <div className="as-cabeca">
                <div>
                  <strong>{conversa.nome ?? "Visitante"}</strong>
                  <small>
                    {conversa.email ?? "sem e-mail"} · {STATUS[conversa.status]?.[0] ?? conversa.status}
                    {conversa.emailEnviado ? " · enviada por e-mail" : ""}
                  </small>
                </div>
                {conversa.status !== "encerrada" && (
                  <button type="button" className="botao-secundario" onClick={encerrar}>Encerrar atendimento</button>
                )}
              </div>

              <div className="cs-mensagens as-mensagens" ref={listaRef} role="log" aria-live="polite">
                {conversa.mensagens.map((m) => (
                  <div key={m.id} className={`cs-msg ${m.autor === "usuario" ? "bot" : m.autor === "atendente" ? "usuario" : m.autor}`}>
                    <span className="cs-autor">
                      {m.autor === "usuario" ? conversa.nome ?? "Pessoa" : m.autor === "bot" ? "Assistente (IA)" : m.autor === "atendente" ? m.autorNome ?? "Suporte" : ""}
                    </span>
                    <p><TextoComLinks texto={m.texto} /></p>
                    <time dateTime={m.criadoEm}>{quando(m.criadoEm)}</time>
                  </div>
                ))}
                {digitando && <div className="cs-digitando" role="status"><span aria-hidden="true"><i /><i /><i /></span>A pessoa está digitando…</div>}
              </div>

              {conversa.status !== "encerrada" && (
                <form className="cs-envio" onSubmit={enviar}>
                  <label htmlFor="as-resposta" className="sr-only">Resposta</label>
                  <textarea
                    id="as-resposta"
                    rows={2}
                    maxLength={2000}
                    value={resposta}
                    placeholder="Responder… (Enter envia, Shift+Enter quebra linha)"
                    onChange={(e) => {
                      setResposta(e.target.value);
                      if (Date.now() - ultimoDigitando.current > 4000) {
                        ultimoDigitando.current = Date.now();
                        atendenteDigitando(conversa.id);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        enviar(e);
                      }
                    }}
                  />
                  <button type="submit" disabled={!resposta.trim()} title="Enviar">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6l-.1 6.5L15 12l-11.7 1.9z" /></svg>
                    <span className="sr-only">Enviar</span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
