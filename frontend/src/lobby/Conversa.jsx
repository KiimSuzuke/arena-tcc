import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import TextoComLinks from "../components/ui/TextoComLinks";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import { lobby } from "./LobbyService";
import { EMOJIS, EMOJIS_RAPIDOS, dataHora, hora, rotuloDia } from "./utils";

const AGRUPAR_MS = 7 * 60 * 1000;

// Uma conversa (canal de texto ou mensagem direta): histórico com rolagem
// infinita, mensagens agrupadas por autor, respostas, reações, edição,
// "digitando" e a caixa de texto.
export default function Conversa({ chave, titulo, icone, topico, app, podeModerar, nomes, acoesCabecalho }) {
  const { estado, mensagens, abrirConversa, carregarAntigas, digitando } = app;
  const eu = estado.eu;
  const conversa = mensagens[chave];
  const listaRef = useRef(null);
  const noFimRef = useRef(true);
  const alturaAntes = useRef(0);
  const [respondendo, setRespondendo] = useState(null);
  const [editando, setEditando] = useState(null);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    abrirConversa(chave);
    return () => abrirConversa(null);
  }, [chave, abrirConversa]);

  // Mantém a rolagem no fim (ou no lugar, ao carregar mensagens antigas).
  useLayoutEffect(() => {
    const lista = listaRef.current;
    if (!lista) return;
    if (alturaAntes.current) {
      lista.scrollTop = lista.scrollHeight - alturaAntes.current;
      alturaAntes.current = 0;
    } else if (noFimRef.current) {
      lista.scrollTop = lista.scrollHeight;
    }
  }, [conversa?.lista]);

  async function aoRolar() {
    const lista = listaRef.current;
    noFimRef.current = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
    if (lista.scrollTop < 60 && conversa && !conversa.fim && !conversa.carregando) {
      alturaAntes.current = lista.scrollHeight;
      await carregarAntigas(chave).catch(() => (alturaAntes.current = 0));
    }
  }

  const quemDigita = Object.keys(digitando[chave] ?? {})
    .map((id) => nomes[id])
    .filter(Boolean);

  const blocos = useMemo(() => {
    const lista = conversa?.lista ?? [];
    return lista.map((m, i) => {
      const anterior = lista[i - 1];
      const novoDia = !anterior || new Date(anterior.criadaEm).toDateString() !== new Date(m.criadaEm).toDateString();
      const agrupada =
        !novoDia &&
        anterior &&
        anterior.autor.id === m.autor.id &&
        !m.respondeA &&
        new Date(m.criadaEm) - new Date(anterior.criadaEm) < AGRUPAR_MS;
      return { m, novoDia, agrupada };
    });
  }, [conversa?.lista]);

  async function reagir(mensagem, emoji) {
    try {
      await lobby.reagir(mensagem.id, emoji);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  async function excluir(mensagem) {
    try {
      await lobby.excluir(mensagem.id);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  return (
    <section className="lb-conversa" aria-label={titulo}>
      <header className="lb-topo">
        <span className="lb-topo-icone" aria-hidden="true">{icone}</span>
        <h1>{titulo}</h1>
        {topico && <p className="lb-topo-topico">{topico}</p>}
        <div className="lb-topo-acoes">{acoesCabecalho}</div>
      </header>

      <div className="lb-mensagens" ref={listaRef} onScroll={aoRolar} role="log" aria-live="polite" aria-relevant="additions">
        {!conversa && <p className="lb-vazio" role="status">Carregando mensagens…</p>}
        {conversa?.erro && <p className="lb-vazio" role="alert">{conversa.erro}</p>}
        {conversa?.fim && (
          <div className="lb-inicio">
            <span className="lb-inicio-icone" aria-hidden="true">{icone}</span>
            <h2>{chave.startsWith("d") ? titulo : `Bem-vindo a ${titulo}!`}</h2>
            <p>
              {chave.startsWith("d")
                ? `Este é o começo da sua conversa com ${titulo}.`
                : "Este é o começo do canal. Mande a primeira mensagem!"}
            </p>
          </div>
        )}

        {blocos.map(({ m, novoDia, agrupada }) => (
          <Fragment key={m.id}>
            {novoDia && (
              <div className="lb-dia" role="separator">
                <span>{rotuloDia(m.criadaEm)}</span>
              </div>
            )}
            <Mensagem
              mensagem={m}
              agrupada={agrupada}
              eu={eu}
              podeExcluir={m.autor.id === eu.id || podeModerar}
              editando={editando?.id === m.id}
              onResponder={() => {
                setEditando(null);
                setRespondendo(m);
              }}
              onEditar={() => {
                setRespondendo(null);
                setEditando(m);
              }}
              onCancelarEdicao={() => setEditando(null)}
              onExcluir={() => excluir(m)}
              onReagir={(emoji) => reagir(m, emoji)}
              onAviso={setAviso}
            />
          </Fragment>
        ))}
      </div>

      <div className="lb-digitando" aria-live="polite">
        {quemDigita.length > 0 && (
          <>
            <span className="lb-pontinhos" aria-hidden="true"><i /><i /><i /></span>
            <strong>{quemDigita.slice(0, 3).join(", ")}</strong>
            {quemDigita.length > 1 ? " estão digitando…" : " está digitando…"}
          </>
        )}
      </div>

      <Compositor
        chave={chave}
        destino={chave.startsWith("d") ? `@${titulo}` : `#${titulo}`}
        respondendo={respondendo}
        onCancelarResposta={() => setRespondendo(null)}
        onEnviado={() => {
          setRespondendo(null);
          noFimRef.current = true;
        }}
        onAviso={setAviso}
      />
      {aviso && (
        <p className="lb-aviso" role="alert">
          {aviso}
          <button type="button" onClick={() => setAviso("")} aria-label="Fechar aviso">×</button>
        </p>
      )}
    </section>
  );
}

function Mensagem({ mensagem, agrupada, eu, podeExcluir, editando, onResponder, onEditar, onCancelarEdicao, onExcluir, onReagir, onAviso }) {
  const [paleta, setPaleta] = useState(false);
  const mencao = mensagem.texto.toLowerCase().includes(`@${eu.nome.toLowerCase()}`);
  const minha = mensagem.autor.id === eu.id;

  return (
    <article
      className="lb-mensagem"
      data-agrupada={agrupada || undefined}
      data-mencao={mencao || undefined}
      aria-label={`${mensagem.autor.nome}, ${dataHora(mensagem.criadaEm)}`}
    >
      {mensagem.respondeA && (
        <p className="lb-citacao">
          <span aria-hidden="true">↪</span> <strong>@{mensagem.respondeA.autor}</strong> {mensagem.respondeA.texto}
        </p>
      )}

      <div className="lb-mensagem-linha">
        {agrupada ? (
          <time className="lb-hora-lateral" dateTime={mensagem.criadaEm}>{hora(mensagem.criadaEm)}</time>
        ) : (
          <Avatar usuario={mensagem.autor} tamanho={40} />
        )}

        <div className="lb-mensagem-corpo">
          {!agrupada && (
            <p className="lb-mensagem-cabecalho">
              <strong>{mensagem.autor.nome}</strong>
              <time dateTime={mensagem.criadaEm}>{dataHora(mensagem.criadaEm)}</time>
            </p>
          )}

          {editando ? (
            <EditarMensagem mensagem={mensagem} onFim={onCancelarEdicao} onAviso={onAviso} />
          ) : (
            <p className="lb-texto">
              <TextoComLinks texto={mensagem.texto} />
              {mensagem.editadaEm && <span className="lb-editada"> (editada)</span>}
            </p>
          )}

          {mensagem.reacoes.length > 0 && (
            <div className="lb-reacoes">
              {mensagem.reacoes.map((r) => {
                const minhaReacao = r.usuarios.includes(eu.id);
                return (
                  <button
                    key={r.emoji}
                    type="button"
                    className="lb-reacao"
                    aria-pressed={minhaReacao}
                    onClick={() => onReagir(r.emoji)}
                    aria-label={`${r.emoji} ${r.usuarios.length} ${minhaReacao ? "(sua reação, clique para tirar)" : ""}`}
                  >
                    {r.emoji} <span>{r.usuarios.length}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="lb-acoes-mensagem" role="toolbar" aria-label="Ações da mensagem">
        {EMOJIS_RAPIDOS.slice(0, 3).map((e) => (
          <button key={e} type="button" onClick={() => onReagir(e)} aria-label={`Reagir com ${e}`}>{e}</button>
        ))}
        <button type="button" onClick={() => setPaleta((v) => !v)} aria-label="Mais reações" aria-expanded={paleta}>☺</button>
        <button type="button" onClick={onResponder} aria-label="Responder">↩</button>
        {minha && <button type="button" onClick={onEditar} aria-label="Editar">✎</button>}
        {podeExcluir && <button type="button" onClick={onExcluir} aria-label="Excluir" className="lb-perigo">🗑</button>}
        {paleta && (
          <div className="lb-paleta">
            {EMOJIS_RAPIDOS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  onReagir(e);
                  setPaleta(false);
                }}
                aria-label={`Reagir com ${e}`}
              >
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

function EditarMensagem({ mensagem, onFim, onAviso }) {
  const [texto, setTexto] = useState(mensagem.texto);
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);

  async function salvar() {
    const valor = texto.trim();
    if (!valor || valor === mensagem.texto) return onFim();
    try {
      await lobby.editar(mensagem.id, valor);
      onFim();
    } catch (error) {
      onAviso(mensagemErro(error));
    }
  }

  return (
    <div className="lb-editar">
      <label className="sr-only" htmlFor={`editar-${mensagem.id}`}>Editar mensagem</label>
      <textarea
        id={`editar-${mensagem.id}`}
        ref={ref}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onFim();
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            salvar();
          }
        }}
        rows={Math.min(6, texto.split("\n").length)}
        maxLength={2000}
      />
      <small>Esc para cancelar · Enter para salvar</small>
    </div>
  );
}

function Compositor({ chave, destino, respondendo, onCancelarResposta, onEnviado, onAviso }) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const ultimoAviso = useRef(0);
  const campoRef = useRef(null);

  useEffect(() => {
    if (respondendo) campoRef.current?.focus();
  }, [respondendo]);

  function mudar(valor) {
    setTexto(valor);
    const agora = Date.now();
    if (valor.trim() && agora - ultimoAviso.current > 3000) {
      ultimoAviso.current = agora;
      lobby.digitando(chave);
    }
  }

  async function enviar() {
    const valor = texto.trim();
    if (!valor || enviando) return;
    setEnviando(true);
    try {
      await lobby.enviar(chave, valor, respondendo?.id ?? null);
      setTexto("");
      onEnviado();
    } catch (error) {
      onAviso(mensagemErro(error));
    } finally {
      setEnviando(false);
      campoRef.current?.focus();
    }
  }

  return (
    <div className="lb-compositor">
      {respondendo && (
        <div className="lb-respondendo">
          Respondendo a <strong>{respondendo.autor.nome}</strong>
          <button type="button" onClick={onCancelarResposta} aria-label="Cancelar resposta">×</button>
        </div>
      )}
      <div className="lb-caixa">
        <label className="sr-only" htmlFor={`compositor-${chave}`}>Mensagem para {destino}</label>
        <textarea
          id={`compositor-${chave}`}
          ref={campoRef}
          value={texto}
          rows={Math.min(8, Math.max(1, texto.split("\n").length))}
          maxLength={2000}
          placeholder={`Conversar em ${destino}`}
          onChange={(e) => mudar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviar();
            }
            if (e.key === "Escape") onCancelarResposta();
          }}
        />
        <button type="button" className="lb-botao-emoji" onClick={() => setEmojis((v) => !v)} aria-label="Emojis" aria-expanded={emojis}>
          😊
        </button>
        <button type="button" className="lb-botao-enviar" onClick={enviar} disabled={!texto.trim() || enviando} aria-label="Enviar">
          ➤
        </button>
        {emojis && (
          <div className="lb-seletor-emoji" role="dialog" aria-label="Escolher emoji">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  setTexto((t) => t + e);
                  setEmojis(false);
                  campoRef.current?.focus();
                }}
              >
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
