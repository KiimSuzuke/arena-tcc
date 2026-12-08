import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import CabecalhoTft from "../../components/tft/CabecalhoTft";
import UnidadeTft from "../../components/tft/UnidadeTft";
import useConjuntoTft from "../../components/tft/useConjuntoTft";
import { NOME_ESTILO } from "../../components/tft/tracos";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import { atualizarConjuntoTft } from "../../services/TftService";
import "../../styles/LolArena.css";
import "../../styles/TftArena.css";

const ABAS = [
  { id: "unidades", nome: "Unidades" },
  { id: "tracos", nome: "Traços" },
  { id: "itens", nome: "Itens" },
];

const normalizar = (texto) =>
  texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Biblioteca do TFT: unidades, traços e itens do set atual (dados da
// CommunityDragon), no mesmo formato da Biblioteca de Campeões do LoL.
export default function BibliotecaTft() {
  const { dados, indices, erro, tentarDeNovo } = useConjuntoTft();
  const [parametros, setParametros] = useSearchParams();
  const aba = ABAS.some((a) => a.id === parametros.get("aba")) ? parametros.get("aba") : "unidades";
  const { usuario } = useConta();
  const [aviso, setAviso] = useState("");

  const unidadePedida = parametros.get("unidade");
  const aberta = unidadePedida && indices ? indices.campeoes.get(unidadePedida) : null;

  function trocarAba(id) {
    const novos = new URLSearchParams(parametros);
    if (id === "unidades") novos.delete("aba");
    else novos.set("aba", id);
    novos.delete("unidade");
    setParametros(novos);
  }

  function abrirUnidade(id) {
    const novos = new URLSearchParams(parametros);
    if (id) novos.set("unidade", id);
    else novos.delete("unidade");
    setParametros(novos, { replace: !id });
  }

  async function atualizar() {
    setAviso("Baixando dados novos…");
    try {
      const resposta = await atualizarConjuntoTft();
      setAviso(`${resposta.mensagem} Recarregue a página para ver.`);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  return (
    <main className="lol-pagina">
      <CabecalhoTft
        titulo="Biblioteca do TFT"
        conjunto={dados?.conjunto}
        descricao="Unidades, traços e itens do set atual, com dados do cliente do jogo (CommunityDragon)."
      />

      {usuario?.administrador && (
        <div className="lol-linha-acoes" style={{ marginBottom: 16 }}>
          <button type="button" className="botao-secundario" onClick={atualizar}>
            Atualizar dados do TFT
          </button>
          {aviso && <span role="status">{aviso}</span>}
        </div>
      )}

      {!dados && !erro && <p role="status">Carregando o set atual…</p>}
      {erro && !dados && (
        <div className="lol-erro" role="alert">
          <p>{erro}</p>
          <button type="button" className="botao-secundario" onClick={tentarDeNovo}>
            Tentar novamente
          </button>
        </div>
      )}

      {dados && (
        <>
          <div className="lol-chips" role="tablist" aria-label="Seções da biblioteca" style={{ marginBottom: 18 }}>
            {ABAS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                className="lol-chip"
                aria-selected={aba === item.id}
                onClick={() => trocarAba(item.id)}
              >
                {item.nome}
              </button>
            ))}
          </div>

          {aba === "unidades" && <Unidades dados={dados} onAbrir={abrirUnidade} />}
          {aba === "tracos" && <Tracos dados={dados} indices={indices} onAbrir={abrirUnidade} />}
          {aba === "itens" && <Itens dados={dados} indices={indices} />}

          {aberta && <FichaUnidade campeao={aberta} indices={indices} onFechar={() => abrirUnidade(null)} />}
        </>
      )}
    </main>
  );
}

function Unidades({ dados, onAbrir }) {
  const [busca, setBusca] = useState("");
  const [custos, setCustos] = useState([]);
  const [traco, setTraco] = useState("");

  const tracos = useMemo(
    () => [...dados.tracos].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [dados]
  );

  const visiveis = useMemo(() => {
    const termo = normalizar(busca.trim());
    return dados.campeoes
      .filter((c) => !termo || normalizar(c.nome).includes(termo) || c.tracos.some((t) => normalizar(t).includes(termo)))
      .filter((c) => custos.length === 0 || custos.includes(c.custo))
      .filter((c) => !traco || c.tracos.includes(traco))
      .sort((a, b) => a.custo - b.custo || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [dados, busca, custos, traco]);

  const alternarCusto = (custo) =>
    setCustos((atual) => (atual.includes(custo) ? atual.filter((c) => c !== custo) : [...atual, custo]));

  return (
    <section aria-label="Unidades">
      <div className="lol-filtros">
        <label className="sr-only" htmlFor="tft-busca">Buscar unidade ou traço</label>
        <input
          id="tft-busca"
          className="lol-busca"
          type="search"
          placeholder="Buscar unidade ou traço…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <label className="sr-only" htmlFor="tft-traco">Filtrar por traço</label>
        <select id="tft-traco" className="lol-select" value={traco} onChange={(e) => setTraco(e.target.value)}>
          <option value="">Todos os traços</option>
          {tracos.map((t) => (
            <option key={t.id || t.nome} value={t.nome}>{t.nome}</option>
          ))}
        </select>
        <div className="lol-chips" role="group" aria-label="Filtrar por custo">
          {[1, 2, 3, 4, 5].map((custo) => (
            <button
              key={custo}
              type="button"
              className="lol-chip tft-chip-custo"
              data-custo={custo}
              aria-pressed={custos.includes(custo)}
              onClick={() => alternarCusto(custo)}
            >
              {custo} ouro
            </button>
          ))}
        </div>
      </div>

      <p className="lol-contagem" role="status">
        {visiveis.length} de {dados.campeoes.length} unidades
      </p>

      <ul className="tft-grade" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {visiveis.map((c) => (
          <li key={c.id}>
            <button type="button" className="tft-cartao" style={{ width: "100%" }} onClick={() => onAbrir(c.id)}>
              <UnidadeTft campeao={c} tamanho={64} />
              <span className="tft-cartao-nome">{c.nome}</span>
              <span className="tft-cartao-tracos">{c.tracos.join(" · ")}</span>
              <span className="sr-only">, custo {c.custo}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Tracos({ dados, indices, onAbrir }) {
  const [busca, setBusca] = useState("");
  const lista = useMemo(() => {
    const termo = normalizar(busca.trim());
    return [...dados.tracos]
      .filter((t) => !termo || normalizar(t.nome).includes(termo))
      .sort((a, b) => b.campeoes.length - a.campeoes.length || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [dados, busca]);

  return (
    <section aria-label="Traços">
      <div className="lol-filtros">
        <label className="sr-only" htmlFor="tft-busca-traco">Buscar traço</label>
        <input
          id="tft-busca-traco"
          className="lol-busca"
          type="search"
          placeholder="Buscar traço…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>
      <p className="lol-contagem" role="status">{lista.length} traços</p>

      <div className="tft-tracos-lista">
        {lista.map((t) => (
          <article key={t.id || t.nome} className="tft-traco">
            <h2>
              {t.icone && <img className="tft-traco-icone" src={t.icone} alt="" loading="lazy" />}
              {t.nome}
            </h2>
            {t.descricao && <p className="tft-texto">{t.descricao}</p>}
            {t.niveis.length > 0 && (
              <ul className="tft-niveis" aria-label={`Níveis de ${t.nome}`}>
                {t.niveis.map((n) => (
                  <li key={n.minimo}>
                    <span className="tft-nivel-minimo" data-estilo={n.estilo} title={NOME_ESTILO[n.estilo]}>
                      {n.minimo}
                    </span>
                    <span>
                      <span className="sr-only">{n.minimo} unidades ({NOME_ESTILO[n.estilo]}): </span>
                      {n.texto || NOME_ESTILO[n.estilo]}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="tft-membros">
              {t.campeoes
                .map((id) => indices.campeoes.get(id))
                .filter(Boolean)
                .sort((a, b) => a.custo - b.custo)
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    title={c.nome}
                    onClick={() => onAbrir(c.id)}
                    style={{ padding: 0, background: "none", border: 0, cursor: "pointer" }}
                  >
                    <UnidadeTft campeao={c} tamanho={40} rotulo={false} />
                    <span className="sr-only">{c.nome}</span>
                  </button>
                ))}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Itens({ dados, indices }) {
  const componentes = dados.itens.componentes;
  const [selecionado, setSelecionado] = useState(null);

  const porReceita = useMemo(() => {
    const mapa = new Map();
    for (const item of dados.itens.completos) {
      const [a, b] = item.receita;
      mapa.set(`${a}|${b}`, item);
      mapa.set(`${b}|${a}`, item);
    }
    return mapa;
  }, [dados]);

  const normais = dados.itens.completos.filter((i) => !i.emblema);
  const emblemas = dados.itens.completos.filter((i) => i.emblema);

  return (
    <section aria-label="Itens">
      <h2>Tabela de receitas</h2>
      <p className="lol-contagem">
        Cruze dois componentes para ver o item completo. Toque em um item para ver o que ele faz.
      </p>

      <div className="tft-tabela-receitas-caixa">
        <table className="tft-tabela-receitas">
          <caption className="sr-only">Itens completos por combinação de componentes</caption>
          <thead>
            <tr>
              <td />
              {componentes.map((c) => (
                <th key={c.id} scope="col">
                  <img src={c.imagem} alt={c.nome} title={c.nome} loading="lazy" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {componentes.map((linha) => (
              <tr key={linha.id}>
                <th scope="row">
                  <img src={linha.imagem} alt={linha.nome} title={linha.nome} loading="lazy" />
                </th>
                {componentes.map((coluna) => {
                  const item = porReceita.get(`${linha.id}|${coluna.id}`);
                  return (
                    <td key={coluna.id}>
                      {item && (
                        <button
                          type="button"
                          aria-pressed={selecionado?.id === item.id}
                          title={item.nome}
                          onClick={() => setSelecionado(item)}
                        >
                          <img src={item.imagem} alt={`${item.nome} (${linha.nome} + ${coluna.nome})`} loading="lazy" />
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div aria-live="polite">
        {selecionado && (
          <div className="tft-item" style={{ marginBottom: 20 }}>
            <img src={selecionado.imagem} alt="" />
            <div>
              <h3>{selecionado.nome}</h3>
              <p className="tft-texto">{selecionado.descricao || "Sem descrição no cliente do jogo."}</p>
              <Receita item={selecionado} indices={indices} />
            </div>
          </div>
        )}
      </div>

      <h2>Itens completos ({normais.length})</h2>
      <ListaItens itens={normais} indices={indices} />

      {emblemas.length > 0 && (
        <>
          <h2 style={{ marginTop: 24 }}>Emblemas ({emblemas.length})</h2>
          <ListaItens itens={emblemas} indices={indices} />
        </>
      )}

      <h2 style={{ marginTop: 24 }}>Componentes</h2>
      <ListaItens itens={componentes} indices={indices} />
    </section>
  );
}

function ListaItens({ itens, indices }) {
  return (
    <div className="tft-itens">
      {itens.map((item) => (
        <article key={item.id} className="tft-item">
          {item.imagem ? <img src={item.imagem} alt="" loading="lazy" /> : <span className="tft-item-icone" />}
          <div>
            <h3>{item.nome}</h3>
            {item.descricao && <p className="tft-texto">{item.descricao}</p>}
            <Receita item={item} indices={indices} />
          </div>
        </article>
      ))}
    </div>
  );
}

function Receita({ item, indices }) {
  if (!item.receita) return null;
  const [a, b] = item.receita.map((id) => indices.itens.get(id));
  if (!a || !b) return null;
  return (
    <p className="tft-receita">
      <img src={a.imagem} alt="" /> {a.nome} + <img src={b.imagem} alt="" /> {b.nome}
    </p>
  );
}

const ROTULOS = {
  vida: "Vida",
  mana: "Mana",
  manaInicial: "Mana inicial",
  dano: "Dano de ataque",
  velocidadeAtaque: "Vel. de ataque",
  armadura: "Armadura",
  resistenciaMagica: "Resist. mágica",
  alcance: "Alcance (hexágonos)",
};

function FichaUnidade({ campeao, indices, onFechar }) {
  const fecharRef = useRef(null);

  useEffect(() => {
    const anterior = document.activeElement;
    fecharRef.current?.focus();
    const tecla = (evento) => {
      if (evento.key === "Escape") onFechar();
    };
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, [onFechar]);

  const tracos = campeao.tracos.map((nome) => indices.tracos.get(nome)).filter(Boolean);

  return (
    <div
      className="lol-detalhe"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tft-ficha-titulo"
      onPointerDown={(evento) => {
        if (evento.target === evento.currentTarget) onFechar();
      }}
    >
      <article className="lol-detalhe-cartao">
        <header
          className="lol-detalhe-capa tft-ficha-capa"
          style={campeao.splash ? { backgroundImage: `url(${campeao.splash})` } : undefined}
        >
          <button ref={fecharRef} type="button" className="botao-secundario lol-detalhe-fechar" onClick={onFechar}>
            Fechar
          </button>
          <h2 id="tft-ficha-titulo">{campeao.nome}</h2>
          <p>
            Custo {campeao.custo} · {campeao.tracos.join(" · ")}
          </p>
        </header>

        <div className="lol-detalhe-corpo">
          {campeao.habilidade && (
            <section>
              <h3>Habilidade: {campeao.habilidade.nome}</h3>
              <p className="tft-texto">{campeao.habilidade.descricao}</p>
              <p className="tft-meta" style={{ marginTop: 6 }}>
                Valores separados por "/" correspondem a 1, 2 e 3 estrelas. "?" = valor calculado pelo jogo.
              </p>
            </section>
          )}

          {campeao.atributos && (
            <section>
              <h3>Atributos (1 estrela)</h3>
              <dl className="tft-atributos">
                {Object.entries(ROTULOS).map(([chave, rotulo]) =>
                  campeao.atributos[chave] == null ? null : (
                    <div key={chave}>
                      <dt>{rotulo}</dt>
                      <dd>{Number(campeao.atributos[chave]).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}</dd>
                    </div>
                  )
                )}
              </dl>
            </section>
          )}

          {tracos.map((t) => (
            <section key={t.nome} className="tft-traco" style={{ background: "var(--lol-superficie)" }}>
              <h3>
                {t.icone && <img className="tft-traco-icone" src={t.icone} alt="" />}
                {t.nome}
              </h3>
              {t.descricao && <p className="tft-texto">{t.descricao}</p>}
              <ul className="tft-niveis">
                {t.niveis.map((n) => (
                  <li key={n.minimo}>
                    <span className="tft-nivel-minimo" data-estilo={n.estilo}>{n.minimo}</span>
                    <span>{n.texto || NOME_ESTILO[n.estilo]}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <div className="lol-linha-acoes">
            <Link className="botao-primario" to={`/tft/montador?unidade=${encodeURIComponent(campeao.id)}`}>
              Usar no Montador
            </Link>
          </div>
        </div>
      </article>
    </div>
  );
}
