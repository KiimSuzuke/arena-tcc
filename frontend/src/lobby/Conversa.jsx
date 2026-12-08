import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import TextoComLinks from "../components/ui/TextoComLinks";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import { imagemAnexo, imagemEmoji, lobby } from "./LobbyService";
import { SeloElite } from "./Perfil";
import { EMOJIS, EMOJIS_RAPIDOS, dataHora, hora, rotuloDia } from "./utils";

const EMOJI_PROPRIO = /<:([a-z0-9_]{2,32}):(\d{1,9})>/g;

// Texto da mensagem com links e emojis próprios dos servidores (<:nome:id>).
function TextoLobby({ texto }) {
  const partes = [];
  const re = new RegExp(EMOJI_PROPRIO.source, "g");
  const soEmojis = texto.replace(re, "").trim() === "";
  let ultimo = 0;
  let achado;
  re.lastIndex = 0;
  while ((achado = re.exec(texto))) {
    if (achado.index > ultimo) partes.push(<TextoComLinks key={`t${ultimo}`} texto={texto.slice(ultimo, achado.index)} />);
    partes.push(
      <img
        key={`e${achado.index}`}
        className="lb-emoji-proprio"
        data-grande={soEmojis || undefined}
        src={imagemEmoji(achado[2])}
        alt={`:${achado[1]}:`}
        title={`:${achado[1]}:`}
        loading="lazy"
      />
    );
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) partes.push(<TextoComLinks key={`t${ultimo}`} texto={texto.slice(ultimo)} />);
  return partes;
}

// Reduz fotos muito grandes antes de enviar (mantém GIFs como estão).
async function prepararImagem(arquivo) {
  const medir = (url) =>
    new Promise((resolver) => {
      const img = new Image();
      img.onload = () => resolver(img);
      img.onerror = () => resolver(null);
      img.src = url;
    });
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await medir(url);
    if (!img) return { arquivo, largura: null, altura: null };
    let largura = img.naturalWidth;
    let altura = img.naturalHeight;
    const grande = Math.max(largura, altura) > 2560 || arquivo.size > 1_500_000;
    if (arquivo.type === "image/gif" || !grande) return { arquivo, largura, altura };
    const escala = Math.min(1, 2560 / Math.max(largura, altura));
    largura = Math.round(largura * escala);
    altura = Math.round(altura * escala);
    const tela = document.createElement("canvas");
    tela.width = largura;
    tela.height = altura;
    tela.getContext("2d").drawImage(img, 0, 0, largura, altura);
    const blob = await new Promise((resolver) => tela.toBlob(resolver, "image/webp", 0.9));
    if (!blob || blob.size >= arquivo.size) return { arquivo, largura: img.naturalWidth, altura: img.naturalHeight };
    const nome = arquivo.name.replace(/\.[^.]+$/, "") + ".webp";
    return { arquivo: new File([blob], nome, { type: "image/webp" }), largura, altura };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const AGRUPAR_MS = 7 * 60 * 1000;

// Uma conversa (canal de texto ou mensagem direta): histórico com rolagem
// infinita, mensagens agrupadas por autor, respostas, reações, edição,
// "digitando" e a caixa de texto.
export default function Conversa({ chave, titulo, icone, topico, app, podeModerar, nomes, acoesCabecalho, servidorId = null, onPerfil }) {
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
              onPerfil={onPerfil}
              limite={app.eliteInfo?.limites?.texto ?? 2000}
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
        app={app}
        servidorId={servidorId}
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

function Mensagem({ mensagem, agrupada, eu, podeExcluir, editando, onResponder, onEditar, onCancelarEdicao, onExcluir, onReagir, onAviso, onPerfil, limite }) {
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
          <button type="button" className="lb-avatar-botao" onClick={() => onPerfil?.(mensagem.autor.id)}>
            <Avatar usuario={mensagem.autor} tamanho={40} />
            <span className="sr-only">Perfil de {mensagem.autor.nome}</span>
          </button>
        )}

        <div className="lb-mensagem-corpo">
          {!agrupada && (
            <p className="lb-mensagem-cabecalho">
              <button type="button" className="lb-nome-autor" onClick={() => onPerfil?.(mensagem.autor.id)}>
                {mensagem.autor.nome}
              </button>
              {mensagem.autor.elite && <SeloElite />}
              <time dateTime={mensagem.criadaEm}>{dataHora(mensagem.criadaEm)}</time>
            </p>
          )}

          {editando ? (
            <EditarMensagem mensagem={mensagem} onFim={onCancelarEdicao} onAviso={onAviso} limite={limite} />
          ) : (
            mensagem.texto && (
              <p className="lb-texto">
                <TextoLobby texto={mensagem.texto} />
                {mensagem.editadaEm && <span className="lb-editada"> (editada)</span>}
              </p>
            )
          )}

          {mensagem.anexos?.length > 0 && (
            <div className="lb-anexos" data-quantidade={mensagem.anexos.length}>
              {mensagem.anexos.map((a) => (
                <a key={a.id} href={imagemAnexo(a.id)} target="_blank" rel="noopener noreferrer" className="lb-anexo" aria-label={`Abrir imagem ${a.nome}`}>
                  <img
                    src={imagemAnexo(a.id)}
                    alt={a.nome}
                    width={a.largura ?? undefined}
                    height={a.altura ?? undefined}
                    loading="lazy"
                  />
                </a>
              ))}
            </div>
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
        {minha && mensagem.texto && <button type="button" onClick={onEditar} aria-label="Editar">✎</button>}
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

function EditarMensagem({ mensagem, onFim, onAviso, limite = 2000 }) {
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
        maxLength={limite}
      />
      <small>Esc para cancelar · Enter para salvar</small>
    </div>
  );
}

function Compositor({ app, servidorId, chave, destino, respondendo, onCancelarResposta, onEnviado, onAviso }) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const [anexos, setAnexos] = useState([]); // { local, previa, id?, erro?, nome }
  const [arrastando, setArrastando] = useState(false);
  const ultimoAviso = useRef(0);
  const campoRef = useRef(null);
  const arquivoRef = useRef(null);
  const limite = app.eliteInfo?.limites?.texto ?? 2000;
  const limiteAnexo = app.eliteInfo?.limites?.anexo ?? 2 * 1024 * 1024;
  const elite = app.ehElite;
  const { meusEmojis, carregarEmojis } = app;

  useEffect(() => {
    if (respondendo) campoRef.current?.focus();
  }, [respondendo]);

  // Libera as prévias ao sair da conversa.
  const anexosRef = useRef(anexos);
  useEffect(() => {
    anexosRef.current = anexos;
  }, [anexos]);
  useEffect(() => () => anexosRef.current.forEach((a) => URL.revokeObjectURL(a.previa)), []);

  function mudar(valor) {
    setTexto(valor);
    const agora = Date.now();
    if (valor.trim() && agora - ultimoAviso.current > 3000) {
      ultimoAviso.current = agora;
      lobby.digitando(chave);
    }
  }

  async function adicionarArquivos(lista) {
    const imagens = [...lista].filter((f) => f.type.startsWith("image/"));
    if (imagens.length === 0) return;
    const vagas = 4 - anexos.length;
    if (vagas <= 0) return onAviso("Envie até 4 imagens por mensagem.");
    for (const original of imagens.slice(0, vagas)) {
      const local = `${Date.now()}-${Math.random()}`;
      const previa = URL.createObjectURL(original);
      setAnexos((a) => [...a, { local, previa, nome: original.name }]);
      try {
        const { arquivo, largura, altura } = await prepararImagem(original);
        if (arquivo.size > limiteAnexo) {
          throw new Error(
            elite
              ? "A imagem pode ter até 10 MB."
              : "A imagem pode ter até 2 MB. Com o ARENA Elite, até 10 MB."
          );
        }
        const { id } = await lobby.enviarAnexo(arquivo, largura, altura);
        setAnexos((a) => a.map((x) => (x.local === local ? { ...x, id } : x)));
      } catch (error) {
        URL.revokeObjectURL(previa);
        setAnexos((a) => a.filter((x) => x.local !== local));
        onAviso(mensagemErro(error));
      }
    }
  }

  function removerAnexo(local) {
    setAnexos((a) => {
      const alvo = a.find((x) => x.local === local);
      if (alvo) URL.revokeObjectURL(alvo.previa);
      return a.filter((x) => x.local !== local);
    });
  }

  const enviandoAnexo = anexos.some((a) => !a.id);
  const prontos = anexos.filter((a) => a.id).map((a) => a.id);

  async function enviar() {
    const valor = texto.trim();
    if ((!valor && prontos.length === 0) || enviando || enviandoAnexo) return;
    if (valor.length > limite) return onAviso(`A mensagem pode ter até ${limite} caracteres.`);
    setEnviando(true);
    try {
      await lobby.enviar(chave, valor, respondendo?.id ?? null, prontos.length ? prontos : undefined);
      setTexto("");
      anexos.forEach((a) => URL.revokeObjectURL(a.previa));
      setAnexos([]);
      onEnviado();
    } catch (error) {
      onAviso(mensagemErro(error));
    } finally {
      setEnviando(false);
      campoRef.current?.focus();
    }
  }

  function abrirEmojis() {
    setEmojis((v) => !v);
    if (!meusEmojis) carregarEmojis();
  }

  function inserir(trecho) {
    setTexto((t) => t + trecho);
    setEmojis(false);
    campoRef.current?.focus();
  }

  // Emojis próprios: do servidor atual para todos; dos outros, só Elite.
  const grupos = useMemo(() => {
    const mapa = new Map();
    for (const e of meusEmojis ?? []) {
      if (!mapa.has(e.servidorId)) mapa.set(e.servidorId, { nome: e.servidor, lista: [] });
      mapa.get(e.servidorId).lista.push(e);
    }
    return [...mapa.entries()].sort(([a], [b]) => (a === servidorId ? -1 : b === servidorId ? 1 : 0));
  }, [meusEmojis, servidorId]);

  const restantes = limite - texto.length;

  return (
    <div
      className="lb-compositor"
      data-arrastando={arrastando || undefined}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes("Files")) {
          e.preventDefault();
          setArrastando(true);
        }
      }}
      onDragLeave={() => setArrastando(false)}
      onDrop={(e) => {
        e.preventDefault();
        setArrastando(false);
        adicionarArquivos(e.dataTransfer.files);
      }}
    >
      {respondendo && (
        <div className="lb-respondendo">
          Respondendo a <strong>{respondendo.autor.nome}</strong>
          <button type="button" onClick={onCancelarResposta} aria-label="Cancelar resposta">×</button>
        </div>
      )}
      {anexos.length > 0 && (
        <ul className="lb-anexos-pendentes" aria-label="Imagens para enviar">
          {anexos.map((a) => (
            <li key={a.local} data-enviando={!a.id || undefined}>
              <img src={a.previa} alt={a.nome} />
              {!a.id && <span className="lb-anexo-carregando" role="status">Enviando…</span>}
              <button type="button" onClick={() => removerAnexo(a.local)} aria-label={`Tirar ${a.nome}`}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="lb-caixa">
        <button type="button" className="lb-botao-emoji lb-botao-anexo" onClick={() => arquivoRef.current?.click()} aria-label="Enviar imagem">
          ＋
        </button>
        <input
          ref={arquivoRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          hidden
          onChange={(e) => {
            adicionarArquivos(e.target.files);
            e.target.value = "";
          }}
        />
        <label className="sr-only" htmlFor={`compositor-${chave}`}>Mensagem para {destino}</label>
        <textarea
          id={`compositor-${chave}`}
          ref={campoRef}
          value={texto}
          rows={Math.min(8, Math.max(1, texto.split("\n").length))}
          maxLength={limite}
          placeholder={`Conversar em ${destino}`}
          onChange={(e) => mudar(e.target.value)}
          onPaste={(e) => {
            const arquivos = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
            if (arquivos.length) {
              e.preventDefault();
              adicionarArquivos(arquivos);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviar();
            }
            if (e.key === "Escape") onCancelarResposta();
          }}
        />
        {restantes < 200 && (
          <span className="lb-contador-texto" data-acabando={restantes < 50 || undefined} aria-live="polite">
            {restantes}
          </span>
        )}
        <button type="button" className="lb-botao-emoji" onClick={abrirEmojis} aria-label="Emojis" aria-expanded={emojis}>
          😊
        </button>
        <button
          type="button"
          className="lb-botao-enviar"
          onClick={enviar}
          disabled={(!texto.trim() && prontos.length === 0) || enviando || enviandoAnexo}
          aria-label="Enviar"
        >
          ➤
        </button>
        {emojis && (
          <div className="lb-seletor-emoji" role="dialog" aria-label="Escolher emoji">
            {grupos.map(([id, grupo]) => {
              const liberado = elite || id === servidorId;
              return (
                <section key={id} className="lb-emojis-grupo" aria-label={`Emojis de ${grupo.nome}`}>
                  <h3>
                    {grupo.nome}
                    {!liberado && <span title="Use emojis de outros servidores com o ARENA Elite"> ◆ Elite</span>}
                  </h3>
                  <div className="lb-emojis-grade">
                    {grupo.lista.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        disabled={!liberado}
                        title={liberado ? `:${e.nome}:` : `:${e.nome}: (ARENA Elite)`}
                        aria-label={`:${e.nome}:${liberado ? "" : " (precisa do ARENA Elite)"}`}
                        onClick={() => inserir(`<:${e.nome}:${e.id}>`)}
                      >
                        <img src={imagemEmoji(e.id)} alt="" />
                      </button>
                    ))}
                  </div>
                </section>
              );
            })}
            <section className="lb-emojis-grupo" aria-label="Emojis">
              {grupos.length > 0 && <h3>Emojis</h3>}
              <div className="lb-emojis-grade">
                {EMOJIS.map((e) => (
                  <button key={e} type="button" onClick={() => inserir(e)}>
                    {e}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}
      </div>
      {arrastando && <p className="lb-soltar" aria-hidden="true">Solte para enviar a imagem</p>}
    </div>
  );
}
