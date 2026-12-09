import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import TextoComLinks from "../components/ui/TextoComLinks";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import { imagemAnexo, imagemEmoji, lobby } from "./LobbyService";
import Enquete, { CriarEnquete } from "./Enquete";
import Icone from "./Icones";
import { abrirMenu, copiarTexto } from "./menuContexto";
import TextoFormatado from "./Formatacao";
import { NomeEstilizado, SeloElite } from "./Perfil";
import { EMOJIS, EMOJIS_RAPIDOS, dataCompleta, dataHora, hora, rotuloDia, textoSimples } from "./utils";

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
export default function Conversa({
  chave,
  titulo,
  icone,
  topico,
  app,
  podeModerar,
  podeFixar = false,
  nomes,
  acoesCabecalho,
  servidorId = null,
  onPerfil,
  alvoMensagem = null,
  onAlvoAlcancado,
  onIrPara,
  bloqueioDireta = null,
}) {
  const { estado, mensagens, abrirConversa, carregarAntigas, digitando, bloqueados } = app;
  const eu = estado.eu;
  const conversa = mensagens[chave];
  const listaRef = useRef(null);
  const noFimRef = useRef(true);
  const alturaAntes = useRef(0);
  const [respondendo, setRespondendo] = useState(null);
  const [editando, setEditando] = useState(null);
  const [aviso, setAviso] = useState("");
  const [painel, setPainel] = useState(null); // "busca" | "fixadas"
  const [destaque, setDestaque] = useState(null);
  const [revelados, setRevelados] = useState(() => new Set());
  const [longeDoFim, setLongeDoFim] = useState(false);
  // Quantas mensagens não lidas havia ao abrir: marca onde começam as "novas".
  const [naoLidasAoAbrir] = useState(() => {
    if (chave.startsWith("d")) return estado.diretas.find((d) => d.chave === chave)?.naoLidas ?? 0;
    for (const s of Object.values(app.servidores)) {
      const c = s.servidor.canais.find((x) => x.chave === chave);
      if (c) return c.naoLidas ?? 0;
    }
    return 0;
  });
  const silenciado = app.estaSilenciado(chave, servidorId);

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

  // Vai até uma mensagem (carrega as mais antigas até achar) e a destaca.
  async function irPara(id) {
    setPainel((p) => (window.innerWidth < 900 ? null : p));
    noFimRef.current = false;
    let achou = (mensagens[chave]?.lista ?? []).some((m) => m.id === id);
    for (let i = 0; !achou && i < 40; i++) {
      const antigas = await carregarAntigas(chave).catch(() => []);
      if (!antigas.length) break;
      achou = antigas.some((m) => m.id === id);
    }
    if (!achou) {
      setAviso("Não foi possível encontrar essa mensagem (ela pode ter sido apagada).");
      return;
    }
    setDestaque(id);
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => document.getElementById(`lb-msg-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" }))
    );
  }

  // O destaque some depois de alguns segundos.
  useEffect(() => {
    if (!destaque) return undefined;
    const t = window.setTimeout(() => setDestaque(null), 2600);
    return () => window.clearTimeout(t);
  }, [destaque]);

  // Chegou aqui vindo da busca do servidor: pula para a mensagem.
  const carregada = Boolean(conversa && !conversa.erro);
  useEffect(() => {
    if (!alvoMensagem || alvoMensagem.chave !== chave || !carregada) return undefined;
    const t = window.setTimeout(() => {
      irPara(alvoMensagem.id);
      onAlvoAlcancado?.();
    }, 0);
    return () => window.clearTimeout(t);
    // irPara muda a cada render; o alvo é o que importa aqui.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alvoMensagem, chave, carregada]);

  async function silenciar() {
    try {
      await lobby.silenciar(servidorId && silenciado && !estado.silenciados?.includes(chave) ? `s${servidorId}` : chave, !silenciado);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  async function fixar(mensagem) {
    try {
      await lobby.fixar(mensagem.id);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  async function aoRolar() {
    const lista = listaRef.current;
    noFimRef.current = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
    const longe = lista.scrollHeight - lista.scrollTop - lista.clientHeight > lista.clientHeight * 1.5;
    if (longe !== longeDoFim) setLongeDoFim(longe);
    if (lista.scrollTop < 60 && conversa && !conversa.fim && !conversa.carregando) {
      alturaAntes.current = lista.scrollHeight;
      await carregarAntigas(chave).catch(() => (alturaAntes.current = 0));
    }
  }

  const primeiraNova = useMemo(() => {
    if (!naoLidasAoAbrir) return null;
    const lista = conversa?.lista ?? [];
    let faltam = naoLidasAoAbrir;
    for (let i = lista.length - 1; i >= 0; i--) {
      if (lista[i].autor.id !== eu.id && --faltam === 0) return lista[i].id;
    }
    return null;
  }, [conversa, naoLidasAoAbrir, eu.id]);

  // Link direto para uma mensagem (#m123): vai até ela ao abrir a conversa.
  useEffect(() => {
    const achado = /^#m(\d+)$/.exec(window.location.hash);
    if (!achado || !carregada) return undefined;
    const t = window.setTimeout(() => {
      window.history.replaceState(null, "", window.location.pathname);
      irPara(Number(achado[1]));
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregada]);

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
        <div className="lb-topo-acoes">
          <button
            type="button"
            className="lb-icone"
            onClick={silenciar}
            aria-pressed={silenciado}
            data-dica={silenciado ? "Ativar notificações" : "Silenciar notificações"}
            data-dica-lado="baixo"
            aria-label={silenciado ? "Ativar notificações desta conversa" : "Silenciar notificações desta conversa"}
          >
            <Icone nome={silenciado ? "sinoMudo" : "sino"} tamanho={22} />
          </button>
          <button
            type="button"
            className="lb-icone"
            onClick={() => setPainel((p) => (p === "fixadas" ? null : "fixadas"))}
            aria-pressed={painel === "fixadas"}
            data-dica="Mensagens fixadas"
            data-dica-lado="baixo"
            aria-label="Mensagens fixadas"
          >
            <Icone nome="pin" tamanho={22} />
          </button>
          {acoesCabecalho}
          <button
            type="button"
            className="lb-busca-topo"
            onClick={() => setPainel((p) => (p === "busca" ? null : "busca"))}
            aria-pressed={painel === "busca"}
            aria-label="Buscar mensagens"
          >
            <span>Buscar</span>
            <Icone nome="busca" tamanho={16} />
          </button>
        </div>
      </header>

      {painel === "fixadas" && (
        <PainelFixadas
          chave={chave}
          versao={app.fixadasVersao[chave] ?? 0}
          podeFixar={podeFixar}
          onIr={irPara}
          onFechar={() => setPainel(null)}
          onAviso={setAviso}
        />
      )}
      {painel === "busca" && (
        <PainelBusca
          chave={chave}
          titulo={titulo}
          servidorId={servidorId}
          onIr={(r) => (r.chave === chave ? irPara(r.id) : onIrPara?.(r.chave, r.id))}
          onFechar={() => setPainel(null)}
        />
      )}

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
            {m.id === primeiraNova && (
              <div className="lb-novas" role="separator" aria-label="Mensagens novas">
                <span>Novas</span>
              </div>
            )}
            <Mensagem
              mensagem={m}
              agrupada={agrupada}
              eu={eu}
              destaque={destaque === m.id}
              bloqueada={bloqueados.has(m.autor.id) && !revelados.has(m.id)}
              onRevelar={() => setRevelados((r) => new Set(r).add(m.id))}
              podeFixar={podeFixar}
              onFixar={() => fixar(m)}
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
              linkMensagem={`${window.location.origin}${window.location.pathname}#m${m.id}`}
              limite={app.eliteInfo?.limites?.texto ?? 2000}
            />
          </Fragment>
        ))}
      </div>

      {longeDoFim && (
        <div className="lb-presente">
          <span>Você está vendo mensagens mais antigas</span>
          <button
            type="button"
            onClick={() => {
              const lista = listaRef.current;
              lista?.scrollTo({ top: lista.scrollHeight, behavior: "smooth" });
              noFimRef.current = true;
              setLongeDoFim(false);
            }}
          >
            Pular para o presente
          </button>
        </div>
      )}

      <div className="lb-digitando" aria-live="polite">
        {quemDigita.length > 0 && (
          <>
            <span className="lb-pontinhos" aria-hidden="true"><i /><i /><i /></span>
            <strong>{quemDigita.slice(0, 3).join(", ")}</strong>
            {quemDigita.length > 1 ? " estão digitando…" : " está digitando…"}
          </>
        )}
      </div>

      {bloqueioDireta ? (
        <div className="lb-bloqueio-aviso" role="status">
          Você bloqueou <strong>{bloqueioDireta.nome}</strong>. Desbloqueie para voltar a conversar.
          <button
            type="button"
            className="lb-botao"
            onClick={() => lobby.desbloquear(bloqueioDireta.id).catch((error) => setAviso(mensagemErro(error)))}
          >
            Desbloquear
          </button>
        </div>
      ) : (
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
        onEditarUltima={() => {
          const minha = [...(conversa?.lista ?? [])].reverse().find((m) => m.autor.id === eu.id && m.texto);
          if (!minha) return false;
          setRespondendo(null);
          setEditando(minha);
          return true;
        }}
      />
      )}
      {aviso && (
        <p className="lb-aviso" role="alert">
          {aviso}
          <button type="button" onClick={() => setAviso("")} aria-label="Fechar aviso">
            <Icone nome="fechar" tamanho={16} />
          </button>
        </p>
      )}
    </section>
  );
}

function Mensagem({
  mensagem,
  agrupada,
  eu,
  destaque,
  bloqueada,
  onRevelar,
  podeFixar,
  onFixar,
  podeExcluir,
  editando,
  onResponder,
  onEditar,
  onCancelarEdicao,
  onExcluir,
  onReagir,
  onAviso,
  onPerfil,
  limite,
  linkMensagem,
}) {
  const [paleta, setPaleta] = useState(false);
  const mencao = mensagem.texto.toLowerCase().includes(`@${eu.nome.toLowerCase()}`);
  const minha = mensagem.autor.id === eu.id;

  if (bloqueada) {
    return (
      <article className="lb-mensagem lb-mensagem-bloqueada" id={`lb-msg-${mensagem.id}`} aria-label="Mensagem de alguém que você bloqueou">
        <p>
          <Icone nome="bloquear" tamanho={16} /> Mensagem de alguém que você bloqueou.{" "}
          <button type="button" className="lb-link" onClick={onRevelar}>Mostrar</button>
        </p>
      </article>
    );
  }

  // Menu do botão direito (e do botão "Mais"), como no Discord.
  function menu(e) {
    if (editando || window.getSelection()?.toString()) return;
    abrirMenu(e, [
      { rotulo: "Adicionar reação", icone: "reagir", acao: () => setPaleta(true) },
      ...(minha && mensagem.texto ? [{ rotulo: "Editar mensagem", icone: "editar", acao: onEditar }] : []),
      ...(podeFixar ? [{ rotulo: mensagem.fixada ? "Desafixar mensagem" : "Fixar mensagem", icone: "pin", acao: onFixar }] : []),
      { rotulo: "Responder", icone: "responder", acao: onResponder },
      { separador: true },
      ...(mensagem.texto ? [{ rotulo: "Copiar texto", icone: "copiar", acao: () => copiarTexto(mensagem.texto) }] : []),
      { rotulo: "Copiar link da mensagem", icone: "link", acao: () => copiarTexto(linkMensagem) },
      ...(podeExcluir ? [{ separador: true }, { rotulo: "Excluir mensagem", icone: "lixeira", perigo: true, acao: onExcluir }] : []),
      { separador: true },
      { rotulo: "Copiar ID da mensagem", icone: "copiar", acao: () => copiarTexto(String(mensagem.id)) },
    ]);
  }

  return (
    <article
      className="lb-mensagem"
      id={`lb-msg-${mensagem.id}`}
      onContextMenu={menu}
      data-agrupada={agrupada || undefined}
      data-mencao={mencao || undefined}
      data-destaque={destaque || undefined}
      aria-label={`${mensagem.autor.nome}, ${dataHora(mensagem.criadaEm)}${mensagem.fixada ? ", fixada" : ""}`}
    >
      {mensagem.respondeA && (
        <p className="lb-citacao">
          <span className="lb-citacao-linha" aria-hidden="true" />
          <strong>@{mensagem.respondeA.autor}</strong> <span className="lb-citacao-texto">{textoSimples(mensagem.respondeA.texto)}</span>
        </p>
      )}

      <div className="lb-mensagem-linha">
        {agrupada ? (
          <time className="lb-hora-lateral" dateTime={mensagem.criadaEm} data-dica={dataCompleta(mensagem.criadaEm)}>
            {hora(mensagem.criadaEm)}
          </time>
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
                <NomeEstilizado nome={mensagem.autor.nome} estilo={mensagem.autor.estiloNome} />
              </button>
              {mensagem.autor.elite && <SeloElite />}
              <time dateTime={mensagem.criadaEm} data-dica={dataCompleta(mensagem.criadaEm)}>
                {dataHora(mensagem.criadaEm)}
              </time>
              {mensagem.fixada && (
                <span className="lb-fixada" data-dica="Mensagem fixada">
                  <Icone nome="pin" tamanho={14} />
                </span>
              )}
            </p>
          )}
          {agrupada && mensagem.fixada && (
            <span className="lb-fixada lb-fixada-agrupada" data-dica="Mensagem fixada">
              <Icone nome="pin" tamanho={14} />
            </span>
          )}

          {editando ? (
            <EditarMensagem mensagem={mensagem} onFim={onCancelarEdicao} onAviso={onAviso} limite={limite} />
          ) : (
            mensagem.texto && (
              <div className="lb-texto">
                <TextoFormatado texto={mensagem.texto} Trecho={TextoLobby} />
                {mensagem.editadaEm && <span className="lb-editada"> (editada)</span>}
              </div>
            )
          )}

          {mensagem.enquete && <Enquete mensagem={mensagem} eu={eu} onAviso={onAviso} />}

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
          <button key={e} type="button" className="lb-acao-emoji" onClick={() => onReagir(e)} aria-label={`Reagir com ${e}`}>
            {e}
          </button>
        ))}
        <span className="lb-acoes-separador" aria-hidden="true" />
        <button type="button" onClick={() => setPaleta((v) => !v)} aria-label="Adicionar reação" data-dica="Adicionar reação" aria-expanded={paleta}>
          <Icone nome="reagir" tamanho={20} />
        </button>
        {minha && mensagem.texto && (
          <button type="button" onClick={onEditar} aria-label="Editar" data-dica="Editar">
            <Icone nome="editar" tamanho={20} />
          </button>
        )}
        <button type="button" onClick={onResponder} aria-label="Responder" data-dica="Responder">
          <Icone nome="responder" tamanho={20} />
        </button>
        <button type="button" onClick={menu} aria-label="Mais" data-dica="Mais" aria-haspopup="menu">
          <Icone nome="pontos" tamanho={20} />
        </button>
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

// Resumo de uma mensagem nas listas (fixadas e busca).
function MensagemResumo({ m, local, termo }) {
  const texto = textoSimples(m.texto) || (m.enquete ? `Enquete: ${m.enquete.pergunta}` : m.anexos?.length ? "Imagem" : "");
  return (
    <>
      <span className="lb-resumo-topo">
        <Avatar usuario={m.autor} tamanho={20} />
        <strong>{m.autor.nome}</strong>
        {local && <span className="lb-resumo-local">#{local}</span>}
        <time dateTime={m.criadaEm}>{dataHora(m.criadaEm)}</time>
      </span>
      <span className="lb-resumo-texto">{termo ? <Realce texto={texto} termo={termo} /> : texto}</span>
    </>
  );
}

function Realce({ texto, termo }) {
  const i = texto.toLowerCase().indexOf(termo.toLowerCase());
  if (i < 0) return texto;
  return (
    <>
      {texto.slice(0, i)}
      <mark>{texto.slice(i, i + termo.length)}</mark>
      {texto.slice(i + termo.length)}
    </>
  );
}

function PainelFixadas({ chave, versao, podeFixar, onIr, onFechar, onAviso }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controle = new AbortController();
    lobby
      .fixadas(chave, controle.signal)
      .then((dados) => {
        setLista(dados);
        setErro("");
      })
      .catch((error) => !controle.signal.aborted && setErro(mensagemErro(error)));
    return () => controle.abort();
  }, [chave, versao]);

  async function desafixar(id) {
    try {
      await lobby.fixar(id);
    } catch (error) {
      onAviso(mensagemErro(error));
    }
  }

  return (
    <aside className="lb-painel-conversa" aria-label="Mensagens fixadas">
      <header>
        <h2>
          <Icone nome="pin" tamanho={20} /> Mensagens fixadas
        </h2>
        <button type="button" className="lb-icone" onClick={onFechar} aria-label="Fechar mensagens fixadas">
          <Icone nome="fechar" tamanho={18} />
        </button>
      </header>
      {erro && <p className="lb-aviso-inline" role="alert">{erro}</p>}
      {!lista && !erro && <p className="lb-dica" role="status">Carregando…</p>}
      {lista?.length === 0 && (
        <p className="lb-dica">
          Nenhuma mensagem fixada.{" "}
          {podeFixar ? "Clique com o botão direito numa mensagem e escolha “Fixar mensagem”." : "A moderação do servidor fixa as mensagens importantes."}
        </p>
      )}
      <ul>
        {lista?.map((m) => (
          <li key={m.id}>
            <button type="button" className="lb-resumo" onClick={() => onIr(m.id)}>
              <MensagemResumo m={m} />
            </button>
            {podeFixar && (
              <button type="button" className="lb-link" onClick={() => desafixar(m.id)}>
                Desafixar
              </button>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}

function PainelBusca({ chave, titulo, servidorId, onIr, onFechar }) {
  const [termo, setTermo] = useState("");
  const [onde, setOnde] = useState("aqui");
  const [resultado, setResultado] = useState({ termo: "", lista: [], erro: "" });
  const [buscando, setBuscando] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  useEffect(() => {
    const busca = termo.trim();
    if (busca.length < 2) return undefined;
    const controle = new AbortController();
    const espera = window.setTimeout(() => {
      setBuscando(true);
      lobby
        .buscar(onde === "servidor" ? { q: busca, servidor: servidorId } : { q: busca, chave }, controle.signal)
        .then((lista) => setResultado({ termo: busca, lista, erro: "" }))
        .catch((error) => !controle.signal.aborted && setResultado({ termo: busca, lista: [], erro: mensagemErro(error) }))
        .finally(() => setBuscando(false));
    }, 350);
    return () => {
      controle.abort();
      window.clearTimeout(espera);
    };
  }, [termo, onde, chave, servidorId]);

  const valido = termo.trim().length >= 2;

  return (
    <aside className="lb-painel-conversa" aria-label="Buscar mensagens">
      <header>
        <h2>
          <Icone nome="busca" tamanho={20} /> Buscar
        </h2>
        <button type="button" className="lb-icone" onClick={onFechar} aria-label="Fechar busca">
          <Icone nome="fechar" tamanho={18} />
        </button>
      </header>
      <form className="lb-busca-form" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="sr-only" htmlFor={`lb-busca-${chave}`}>Buscar mensagens</label>
        <input
          id={`lb-busca-${chave}`}
          ref={ref}
          type="search"
          value={termo}
          maxLength={100}
          onChange={(e) => setTermo(e.target.value)}
          placeholder="Palavra ou frase"
          autoComplete="off"
        />
        {servidorId && (
          <select value={onde} onChange={(e) => setOnde(e.target.value)} aria-label="Onde buscar">
            <option value="aqui">Em #{titulo}</option>
            <option value="servidor">No servidor todo</option>
          </select>
        )}
      </form>
      {buscando && <p className="lb-dica" role="status">Buscando…</p>}
      {valido && resultado.erro && <p className="lb-aviso-inline" role="alert">{resultado.erro}</p>}
      {valido && !buscando && !resultado.erro && resultado.termo === termo.trim() && (
        <p className="lb-dica" role="status">
          {resultado.lista.length === 0
            ? "Nada encontrado."
            : `${resultado.lista.length === 25 ? "25 mais recentes" : resultado.lista.length} resultado(s)`}
        </p>
      )}
      <ul>
        {valido &&
          resultado.lista.map((m) => (
            <li key={m.id}>
              <button type="button" className="lb-resumo" onClick={() => onIr(m)}>
                <MensagemResumo m={m} local={onde === "servidor" ? m.local : null} termo={resultado.termo} />
              </button>
            </li>
          ))}
      </ul>
    </aside>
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

function Compositor({ app, servidorId, chave, destino, respondendo, onCancelarResposta, onEnviado, onAviso, onEditarUltima }) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const [anexos, setAnexos] = useState([]); // { local, previa, id?, erro?, nome }
  const [arrastando, setArrastando] = useState(false);
  const [criandoEnquete, setCriandoEnquete] = useState(false);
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

  async function publicarEnquete(enquete) {
    try {
      await lobby.enviar(chave, "", null, undefined, enquete);
      onEnviado();
      return true;
    } catch (error) {
      onAviso(mensagemErro(error));
      return false;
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
          <span>
            Respondendo a <strong>{respondendo.autor.nome}</strong>
          </span>
          <button type="button" onClick={onCancelarResposta} aria-label="Cancelar resposta">
            <Icone nome="fechar" tamanho={16} />
          </button>
        </div>
      )}
      {criandoEnquete && <CriarEnquete onCriar={publicarEnquete} onFechar={() => setCriandoEnquete(false)} />}
      {anexos.length > 0 && (
        <ul className="lb-anexos-pendentes" aria-label="Imagens para enviar">
          {anexos.map((a) => (
            <li key={a.local} data-enviando={!a.id || undefined}>
              <img src={a.previa} alt={a.nome} />
              {!a.id && <span className="lb-anexo-carregando" role="status">Enviando…</span>}
              <button type="button" onClick={() => removerAnexo(a.local)} aria-label={`Tirar ${a.nome}`}>
                <Icone nome="lixeira" tamanho={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="lb-caixa">
        <button type="button" className="lb-botao-emoji lb-botao-anexo" onClick={() => arquivoRef.current?.click()} aria-label="Enviar imagem" data-dica="Enviar imagem">
          <Icone nome="maisCirculo" tamanho={24} />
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
            // ↑ com a caixa vazia edita a sua última mensagem (como no Discord).
            if (e.key === "ArrowUp" && !texto && onEditarUltima?.()) e.preventDefault();
          }}
        />
        {restantes < 200 && (
          <span className="lb-contador-texto" data-acabando={restantes < 50 || undefined} aria-live="polite">
            {restantes}
          </span>
        )}
        <button
          type="button"
          className="lb-botao-emoji"
          onClick={() => setCriandoEnquete((v) => !v)}
          aria-label="Criar enquete"
          aria-expanded={criandoEnquete}
          data-dica="Criar enquete"
        >
          <Icone nome="enquete" tamanho={22} />
        </button>
        <button type="button" className="lb-botao-emoji" onClick={abrirEmojis} aria-label="Emojis" aria-expanded={emojis} data-dica="Escolher emoji">
          <Icone nome="emoji" tamanho={22} />
        </button>
        <button
          type="button"
          className="lb-botao-enviar"
          onClick={enviar}
          disabled={(!texto.trim() && prontos.length === 0) || enviando || enviandoAnexo}
          aria-label="Enviar"
          data-dica="Enviar"
        >
          <Icone nome="enviar" tamanho={20} />
        </button>
        {emojis && (
          <div className="lb-seletor-emoji" role="dialog" aria-label="Escolher emoji">
            {grupos.map(([id, grupo]) => {
              const liberado = elite || id === servidorId;
              return (
                <section key={id} className="lb-emojis-grupo" aria-label={`Emojis de ${grupo.nome}`}>
                  <h3>
                    {grupo.nome}
                    {!liberado && (
                      <span className="lb-emoji-bloqueado" data-dica="Use emojis de outros servidores com o ARENA Elite">
                        <Icone nome="cadeado" tamanho={12} /> Elite
                      </span>
                    )}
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
