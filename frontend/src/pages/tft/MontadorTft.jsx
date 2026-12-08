import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import CabecalhoTft from "../../components/tft/CabecalhoTft";
import UnidadeTft from "../../components/tft/UnidadeTft";
import useConjuntoTft from "../../components/tft/useConjuntoTft";
import { calcularTracos, NOME_ESTILO } from "../../components/tft/tracos";
import Compartilhar from "../../components/ui/Compartilhar";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import {
  consultarComposicao,
  excluirComposicao,
  listarComposicoesPublicas,
  listarMinhasComposicoes,
  salvarComposicao,
} from "../../services/TftService";
import "../../styles/LolArena.css";
import "../../styles/TftArena.css";

const LINHAS = 4;
const COLUNAS = 7;
const MAXIMO = 13;

const chave = (linha, coluna) => `${linha}-${coluna}`;
const normalizar = (texto) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Coloca uma unidade na casa pedida (se livre) ou na primeira casa livre,
// de trás para a frente.
function adicionar(lista, campeaoId, casa) {
  if (lista.length >= MAXIMO) return lista;
  let destino = casa && !lista.some((u) => chave(u.linha, u.coluna) === casa) ? casa : null;
  if (!destino) {
    const ocupadas = new Set(lista.map((u) => chave(u.linha, u.coluna)));
    for (let linha = LINHAS - 1; linha >= 0 && !destino; linha -= 1) {
      for (let coluna = 0; coluna < COLUNAS && !destino; coluna += 1) {
        if (!ocupadas.has(chave(linha, coluna))) destino = chave(linha, coluna);
      }
    }
  }
  if (!destino) return lista;
  const [linha, coluna] = destino.split("-").map(Number);
  return [...lista, { id: campeaoId, linha, coluna, estrelas: 1, itens: [] }];
}

// Montador de composições do TFT: tabuleiro 4×7, traços ativos em tempo
// real, estrelas e itens. Faz o papel que o Draft tem no LoL.
export default function MontadorTft() {
  const { id } = useParams();
  const [parametros, setParametros] = useSearchParams();
  const navigate = useNavigate();
  const { usuario } = useConta();
  const { dados, indices, erro, tentarDeNovo } = useConjuntoTft();

  const [unidades, setUnidades] = useState([]);
  const [selecionada, setSelecionada] = useState(null);
  const [nome, setNome] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [publica, setPublica] = useState(true);
  const [carregada, setCarregada] = useState(null);
  const [mensagem, setMensagem] = useState("");
  const [erroComposicao, setErroComposicao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [versaoListas, setVersaoListas] = useState(0);

  // Só vale a composição da rota atual (ao sair de /tft/composicoes/:id ela some).
  const carregadaAtual = id && carregada && String(carregada.id) === String(id) ? carregada : null;
  const minha = carregadaAtual && usuario && carregadaAtual.autor?.id === usuario.id;

  // Abre uma composição salva (/tft/composicoes/:id).
  useEffect(() => {
    if (!id) return undefined;
    const controle = new AbortController();
    consultarComposicao(id, controle.signal)
      .then((c) => {
        setCarregada(c);
        setUnidades(c.unidades);
        setNome(c.nome);
        setObservacoes(c.observacoes ?? "");
        setPublica(c.publica);
        setSelecionada(null);
        setErroComposicao("");
      })
      .catch((error) => {
        if (!controle.signal.aborted) setErroComposicao(mensagemErro(error));
      });
    return () => controle.abort();
  }, [id]);

  // /tft/montador?unidade=ID (vindo da biblioteca) já coloca a unidade.
  const pedida = parametros.get("unidade");
  const [pedidaUsada, setPedidaUsada] = useState(null);
  if (pedida && pedida !== pedidaUsada && indices?.campeoes.has(pedida)) {
    setPedidaUsada(pedida);
    setUnidades((atual) => (atual.some((u) => u.id === pedida) ? atual : adicionar(atual, pedida)));
  }
  useEffect(() => {
    if (!pedida || pedida !== pedidaUsada) return;
    const novos = new URLSearchParams(parametros);
    novos.delete("unidade");
    setParametros(novos, { replace: true });
  }, [pedida, pedidaUsada, parametros, setParametros]);

  const porCasa = useMemo(() => new Map(unidades.map((u) => [chave(u.linha, u.coluna), u])), [unidades]);
  const tracos = useMemo(() => calcularTracos(unidades, indices), [unidades, indices]);
  const unidadeSelecionada = selecionada ? porCasa.get(selecionada) : null;

  function colocar(campeaoId) {
    setMensagem("");
    if (unidades.length >= MAXIMO) {
      setMensagem(`O tabuleiro aceita até ${MAXIMO} unidades.`);
      return;
    }
    const casaLivre = selecionada && !porCasa.has(selecionada) ? selecionada : null;
    setUnidades((atual) => adicionar(atual, campeaoId, casaLivre));
    if (casaLivre) setSelecionada(casaLivre);
  }

  function clicarCasa(casa) {
    if (!selecionada) {
      setSelecionada(casa);
      return;
    }
    if (selecionada === casa) {
      setSelecionada(null);
      return;
    }

    const origem = porCasa.get(selecionada);
    const destino = porCasa.get(casa);

    if (!origem) {
      setSelecionada(casa);
      return;
    }

    // Move (ou troca) a unidade selecionada para a casa clicada.
    const [linha, coluna] = casa.split("-").map(Number);
    const [linhaOrigem, colunaOrigem] = selecionada.split("-").map(Number);
    setUnidades((atual) =>
      atual.map((u) => {
        if (u === origem) return { ...u, linha, coluna };
        if (destino && u === destino) return { ...u, linha: linhaOrigem, coluna: colunaOrigem };
        return u;
      })
    );
    setSelecionada(casa);
  }

  function alterarSelecionada(mudanca) {
    setUnidades((atual) => atual.map((u) => (u === unidadeSelecionada ? { ...u, ...mudanca(u) } : u)));
  }

  function remover() {
    setUnidades((atual) => atual.filter((u) => u !== unidadeSelecionada));
    setSelecionada(null);
  }

  function limpar() {
    setUnidades([]);
    setSelecionada(null);
    setMensagem("");
  }

  async function salvar(evento) {
    evento.preventDefault();
    setMensagem("");
    if (!usuario) {
      setMensagem("Entre na sua conta para salvar composições.");
      return;
    }
    if (unidades.length === 0) {
      setMensagem("Coloque pelo menos uma unidade no tabuleiro.");
      return;
    }
    setSalvando(true);
    try {
      const resposta = await salvarComposicao(minha ? carregadaAtual.id : null, {
        nome,
        observacoes,
        publica,
        unidades,
      });
      setMensagem(resposta.mensagem);
      setVersaoListas((v) => v + 1);
      if (!minha) navigate(`/tft/composicoes/${resposta.id}`);
      else setCarregada((c) => ({ ...c, nome, observacoes, publica, unidades }));
    } catch (error) {
      setMensagem(mensagemErro(error));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!minha) return;
    try {
      await excluirComposicao(carregadaAtual.id);
      setVersaoListas((v) => v + 1);
      limpar();
      setNome("");
      setObservacoes("");
      navigate("/tft/montador");
    } catch (error) {
      setMensagem(mensagemErro(error));
    }
  }

  const ativos = tracos.filter((t) => t.ativo);
  const desconhecidas = indices ? unidades.filter((u) => !indices.campeoes.has(u.id)).length : 0;

  return (
    <main className="lol-pagina">
      <CabecalhoTft
        titulo={carregadaAtual ? carregadaAtual.nome : "Montador de composições"}
        conjunto={dados?.conjunto}
        descricao={
          carregadaAtual
            ? `Composição de ${carregadaAtual.autor.nome}${carregadaAtual.publica ? "" : " (privada)"}.`
            : "Monte o tabuleiro, veja os traços ativos e salve para compartilhar com o seu time."
        }
      />

      {erroComposicao && <p className="lol-erro" role="alert">{erroComposicao}</p>}
      {!dados && !erro && <p role="status">Carregando o set atual…</p>}
      {erro && !dados && (
        <div className="lol-erro" role="alert">
          <p>{erro}</p>
          <button type="button" className="botao-secundario" onClick={tentarDeNovo}>Tentar novamente</button>
        </div>
      )}

      {dados && (
        <>
          {carregadaAtual && carregadaAtual.mutador !== dados.conjunto.mutador && (
            <p className="lol-erro" role="note">
              Esta composição foi montada em outro set; unidades que não existem mais aparecem vazias.
            </p>
          )}

          <div className="tft-montador">
            <div className="tft-coluna">
              <div className="tft-ordem-tabuleiro" style={{ display: "grid", gap: 12, minWidth: 0 }}>
              <Tabuleiro
                porCasa={porCasa}
                indices={indices}
                selecionada={selecionada}
                onClicar={clicarCasa}
              />

              <div className="lol-linha-acoes">
                <span className="tft-meta" role="status">
                  {unidades.length} unidade(s) no tabuleiro
                  {desconhecidas ? ` · ${desconhecidas} de outro set` : ""}
                  {selecionada ? " · clique em outra casa para mover" : " · clique numa casa para selecionar"}
                </span>
                {unidades.length > 0 && (
                  <button type="button" className="botao-secundario" onClick={limpar}>Limpar tabuleiro</button>
                )}
              </div>

              {mensagem && <p role="status" className="tft-meta" style={{ fontSize: "0.85rem" }}>{mensagem}</p>}
              </div>

              <div className="tft-ordem-escolha">
                <Escolha dados={dados} onEscolher={colocar} />
              </div>
            </div>

            <div className="tft-painel tft-coluna">
              {unidadeSelecionada && indices.campeoes.get(unidadeSelecionada.id) && (
                <Selecionada
                  unidade={unidadeSelecionada}
                  campeao={indices.campeoes.get(unidadeSelecionada.id)}
                  dados={dados}
                  indices={indices}
                  onAlterar={alterarSelecionada}
                  onRemover={remover}
                />
              )}

              <section className="tft-caixa tft-ordem-tracos" aria-labelledby="tft-titulo-tracos">
                <h2 id="tft-titulo-tracos">
                  Traços {ativos.length > 0 ? `(${ativos.length} ativos)` : ""}
                </h2>
                {tracos.length === 0 ? (
                  <p className="tft-meta">Coloque unidades para ver os traços.</p>
                ) : (
                  <ul className="tft-ativos">
                    {tracos.map(({ traco, quantidade, ativo, proximo }) => (
                      <li
                        key={traco.nome}
                        className="tft-ativo"
                        data-estilo={ativo?.estilo}
                        data-inativo={!ativo}
                      >
                        {traco.icone ? <img src={traco.icone} alt="" /> : <span />}
                        <span>
                          <strong>{traco.nome}</strong>{" "}
                          <small>
                            {ativo ? NOME_ESTILO[ativo.estilo] : "inativo"}
                            {proximo ? ` · próximo: ${proximo.minimo}` : ""}
                          </small>
                        </span>
                        <span aria-label={`${quantidade} unidades`}>{quantidade}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="tft-caixa tft-ordem-salvar" aria-labelledby="tft-titulo-salvar">
                <h2 id="tft-titulo-salvar">{minha ? "Editar composição" : "Salvar composição"}</h2>
                {usuario ? (
                  <form className="tft-formulario" onSubmit={salvar}>
                    <label htmlFor="tft-nome">Nome</label>
                    <input
                      id="tft-nome"
                      className="lol-busca"
                      value={nome}
                      onChange={(e) => setNome(e.target.value)}
                      minLength={3}
                      maxLength={60}
                      required
                      placeholder="Ex.: Caçadores reroll"
                    />
                    <label htmlFor="tft-obs">Observações (opcional)</label>
                    <textarea
                      id="tft-obs"
                      className="lol-busca"
                      rows={3}
                      maxLength={1000}
                      value={observacoes}
                      onChange={(e) => setObservacoes(e.target.value)}
                      placeholder="Quando montar, aumentos, posicionamento…"
                    />
                    <label style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 400 }}>
                      <input type="checkbox" checked={publica} onChange={(e) => setPublica(e.target.checked)} />
                      Pública (aparece para todos)
                    </label>
                    <div className="lol-linha-acoes">
                      <button type="submit" className="botao-primario" disabled={salvando}>
                        {salvando ? "Salvando…" : minha ? "Salvar alterações" : carregadaAtual ? "Salvar uma cópia" : "Salvar"}
                      </button>
                      {minha && (
                        <button type="button" className="botao-secundario" onClick={excluir}>Excluir</button>
                      )}
                    </div>
                  </form>
                ) : (
                  <p className="tft-meta">
                    <Link to="/login">Entre na sua conta</Link> para salvar e compartilhar composições.
                  </p>
                )}
                {carregadaAtual?.publica && (
                  <Compartilhar titulo={carregadaAtual.nome} texto={`Composição de TFT: ${carregadaAtual.nome}`} />
                )}
                {carregadaAtual?.observacoes && !minha && (
                  <p className="tft-texto" style={{ marginTop: 10 }}>{carregadaAtual.observacoes}</p>
                )}
              </section>

              <div className="tft-ordem-listas tft-painel">
                <ListasComposicoes indices={indices} usuario={usuario} versao={versaoListas} atual={carregadaAtual?.id} />
              </div>
            </div>
          </div>
        </>
      )}
    </main>
  );
}

function Tabuleiro({ porCasa, indices, selecionada, onClicar }) {
  return (
    <div className="tft-tabuleiro" role="group" aria-label="Tabuleiro (4 linhas, 7 colunas)">
      {Array.from({ length: LINHAS }, (_, linha) => (
        <div key={linha} className="tft-tabuleiro-linha">
          {Array.from({ length: COLUNAS }, (_, coluna) => {
            const casa = chave(linha, coluna);
            const unidade = porCasa.get(casa);
            const campeao = unidade ? indices.campeoes.get(unidade.id) : null;
            const descricao = campeao
              ? `${campeao.nome}, ${unidade.estrelas} estrela(s)${unidade.itens.length ? `, ${unidade.itens.length} item(ns)` : ""}`
              : unidade
                ? "unidade de outro set"
                : "vazia";
            return (
              <button
                key={casa}
                type="button"
                className="tft-hex"
                data-custo={campeao?.custo}
                data-selecionado={selecionada === casa}
                aria-pressed={selecionada === casa}
                aria-label={`Linha ${linha + 1}, coluna ${coluna + 1}: ${descricao}`}
                onClick={() => onClicar(casa)}
              >
                {campeao?.imagem && <img src={campeao.imagem} alt="" />}
                {unidade && unidade.estrelas > 1 && (
                  <span className="tft-hex-estrelas" aria-hidden="true">{"★".repeat(unidade.estrelas)}</span>
                )}
                {unidade?.itens.length > 0 && (
                  <span className="tft-hex-itens" aria-hidden="true">
                    {unidade.itens.map((itemId, i) => {
                      const item = indices.itens.get(itemId);
                      return item?.imagem ? <img key={`${itemId}-${i}`} src={item.imagem} alt="" /> : null;
                    })}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Escolha({ dados, onEscolher }) {
  const [busca, setBusca] = useState("");
  const [custo, setCusto] = useState(0);

  const visiveis = useMemo(() => {
    const termo = normalizar(busca.trim());
    return dados.campeoes
      .filter((c) => !custo || c.custo === custo)
      .filter((c) => !termo || normalizar(c.nome).includes(termo) || c.tracos.some((t) => normalizar(t).includes(termo)))
      .sort((a, b) => a.custo - b.custo || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [dados, busca, custo]);

  return (
    <section className="tft-caixa" aria-labelledby="tft-titulo-escolha">
      <h2 id="tft-titulo-escolha">Unidades</h2>
      <div className="lol-filtros" style={{ marginBottom: 12 }}>
        <label className="sr-only" htmlFor="tft-busca-unidade">Buscar unidade ou traço</label>
        <input
          id="tft-busca-unidade"
          className="lol-busca"
          type="search"
          placeholder="Buscar unidade ou traço…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <div className="lol-chips" role="group" aria-label="Filtrar por custo">
          {[0, 1, 2, 3, 4, 5].map((c) => (
            <button
              key={c}
              type="button"
              className="lol-chip tft-chip-custo"
              data-custo={c || undefined}
              aria-pressed={custo === c}
              onClick={() => setCusto(c)}
            >
              {c ? `${c}` : "Todos"}
              {c ? <span className="sr-only"> de ouro</span> : null}
            </button>
          ))}
        </div>
      </div>
      <ul className="tft-grade" style={{ listStyle: "none", padding: 0, margin: 0, gridTemplateColumns: "repeat(auto-fill, minmax(70px, 1fr))" }}>
        {visiveis.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="tft-cartao"
              style={{ width: "100%", padding: "6px 4px" }}
              title={`${c.nome} — ${c.tracos.join(", ")}`}
              onClick={() => onEscolher(c.id)}
            >
              <UnidadeTft campeao={c} tamanho={48} />
              <span className="tft-cartao-nome" style={{ fontSize: "0.7rem" }}>{c.nome}</span>
              <span className="sr-only">: adicionar ao tabuleiro</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Selecionada({ unidade, campeao, dados, indices, onAlterar, onRemover }) {
  const [busca, setBusca] = useState("");
  const itens = useMemo(() => {
    const termo = normalizar(busca.trim());
    return dados.itens.completos.filter((i) => !termo || normalizar(i.nome).includes(termo));
  }, [dados, busca]);

  return (
    <section className="tft-caixa tft-selecionada tft-ordem-selecionada" aria-labelledby="tft-titulo-selecionada">
      <div className="tft-selecionada-topo">
        <UnidadeTft campeao={campeao} tamanho={56} estrelas={unidade.estrelas} />
        <div>
          <h2 id="tft-titulo-selecionada" style={{ margin: 0 }}>{campeao.nome}</h2>
          <span className="tft-meta">{campeao.tracos.join(" · ")}</span>
        </div>
      </div>

      <div className="lol-chips" role="group" aria-label="Estrelas">
        {[1, 2, 3].map((n) => (
          <button
            key={n}
            type="button"
            className="lol-chip"
            aria-pressed={unidade.estrelas === n}
            onClick={() => onAlterar(() => ({ estrelas: n }))}
          >
            {"★".repeat(n)}
            <span className="sr-only"> {n} estrela(s)</span>
          </button>
        ))}
      </div>

      <div>
        <strong style={{ fontSize: "0.85rem" }}>Itens ({unidade.itens.length}/3)</strong>
        <div className="tft-itens-unidade" style={{ marginTop: 6 }}>
          {unidade.itens.length === 0 && <span className="tft-meta">Nenhum item.</span>}
          {unidade.itens.map((itemId, i) => {
            const item = indices.itens.get(itemId);
            return (
              <button
                key={`${itemId}-${i}`}
                type="button"
                title={`Remover ${item?.nome ?? itemId}`}
                onClick={() => onAlterar((u) => ({ itens: u.itens.filter((_, j) => j !== i) }))}
              >
                {item?.imagem ? <img src={item.imagem} alt="" /> : "?"}
                <span className="sr-only">Remover {item?.nome ?? itemId}</span>
              </button>
            );
          })}
        </div>
      </div>

      {unidade.itens.length < 3 && (
        <div>
          <label className="sr-only" htmlFor="tft-busca-item">Buscar item</label>
          <input
            id="tft-busca-item"
            className="lol-busca"
            type="search"
            placeholder="Buscar item…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            style={{ width: "100%", marginBottom: 8 }}
          />
          <div className="tft-escolha-itens">
            {itens.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.nome}
                onClick={() => onAlterar((u) => ({ itens: [...u.itens, item.id].slice(0, 3) }))}
              >
                <img src={item.imagem} alt="" loading="lazy" />
                <span className="sr-only">Equipar {item.nome}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="lol-linha-acoes">
        <Link className="botao-secundario" to={`/tft?unidade=${encodeURIComponent(campeao.id)}`}>Ver ficha</Link>
        <button type="button" className="botao-secundario" onClick={onRemover}>Tirar do tabuleiro</button>
      </div>
    </section>
  );
}

function ListasComposicoes({ indices, usuario, versao, atual }) {
  const [publicas, setPublicas] = useState([]);
  const [minhas, setMinhas] = useState([]);

  useEffect(() => {
    const controle = new AbortController();
    listarComposicoesPublicas(controle.signal).then(setPublicas).catch(() => null);
    if (usuario) listarMinhasComposicoes(controle.signal).then(setMinhas).catch(() => null);
    return () => controle.abort();
  }, [usuario, versao]);

  return (
    <>
      {usuario && (
        <section className="tft-caixa" aria-labelledby="tft-titulo-minhas">
          <h2 id="tft-titulo-minhas">Minhas composições</h2>
          <ListaComposicoes lista={usuario ? minhas : []} indices={indices} atual={atual} vazio="Você ainda não salvou nenhuma." />
        </section>
      )}
      <section className="tft-caixa" aria-labelledby="tft-titulo-comunidade">
        <h2 id="tft-titulo-comunidade">Da comunidade</h2>
        <ListaComposicoes
          lista={publicas.filter((c) => c.autor.id !== usuario?.id)}
          indices={indices}
          atual={atual}
          vazio="Nenhuma composição pública ainda. Seja o primeiro!"
        />
      </section>
    </>
  );
}

function ListaComposicoes({ lista, indices, atual, vazio }) {
  if (lista.length === 0) return <p className="tft-meta">{vazio}</p>;
  return (
    <ul className="tft-composicoes">
      {lista.map((c) => (
        <li key={c.id} className="tft-composicao">
          <Link to={`/tft/composicoes/${c.id}`} aria-current={atual === c.id ? "page" : undefined}>
            {c.nome}
          </Link>
          <span className="tft-meta">
            {c.autor.nome} · {new Date(c.atualizadaEm).toLocaleDateString("pt-BR")}
          </span>
          <span className="tft-composicao-unidades" aria-hidden="true">
            {c.unidades
              .map((u) => indices.campeoes.get(u.id))
              .filter(Boolean)
              .sort((a, b) => b.custo - a.custo)
              .slice(0, 9)
              .map((campeao, i) => (
                <UnidadeTft key={`${campeao.id}-${i}`} campeao={campeao} tamanho={26} rotulo={false} />
              ))}
          </span>
        </li>
      ))}
    </ul>
  );
}
