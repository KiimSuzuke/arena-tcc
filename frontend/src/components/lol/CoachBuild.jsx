import { useEffect, useMemo, useState } from "react";
import { consultarFeiticos, consultarItens, consultarRunas } from "../../services/PlataformaService";

// ---------------------------------------------------------------------------
// Formato salvo
//   runas:    { primaria, escolhas: [keystone, l1, l2, l3], secundaria, secundarias: [id, id], fragmentos: [id, id, id] }
//   itens:    { iniciais: [id], principais: [id], situacionais: [id] }
//   feiticos: ["SummonerFlash", "SummonerDot"]
//   habilidades: "Q > E > W"
// ---------------------------------------------------------------------------

function useDados(carregar) {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    let ativo = true;
    carregar()
      .then((d) => ativo && setDados(d))
      .catch((e) => ativo && setErro(e.message));
    return () => {
      ativo = false;
    };
  }, [carregar]);

  return [dados, erro];
}

const runaVazia = { primaria: null, escolhas: [null, null, null, null], secundaria: null, secundarias: [], fragmentos: [null, null, null] };

// Texto do botão "copiar runas", no formato do cliente.
// eslint-disable-next-line react-refresh/only-export-components
export function textoRunas(prefixo, runas, dados) {
  if (!runas || !dados) return "";
  const arvore = (id) => dados.arvores.find((a) => a.id === id);
  const runa = (id) => dados.arvores.flatMap((a) => a.linhas.flat()).find((r) => r.id === id)?.nome;
  const primaria = arvore(runas.primaria);
  const secundaria = arvore(runas.secundaria);
  const stats = runas.fragmentos.map((id, i) => dados.fragmentos[i]?.opcoes.find((o) => o.id === id)?.nome).filter(Boolean);

  const partes = [`${prefixo} - Runas`];
  if (primaria) partes.push(`Primária (${primaria.nome}): ${runas.escolhas.map(runa).filter(Boolean).join(", ")}`);
  if (secundaria) partes.push(`Secundária (${secundaria.nome}): ${runas.secundarias.map(runa).filter(Boolean).join(", ")}`);
  if (stats.length) partes.push(`Stats: ${stats.join(", ")}`);
  return partes.join(" | ");
}

function IconeRuna({ runa, cdn, selecionada, grande, editavel, onClick }) {
  const conteudo = <img src={cdn + runa.icone} alt="" width={grande ? 52 : 38} height={grande ? 52 : 38} loading="lazy" />;
  const classe = `rn-icone ${grande ? "grande" : ""}`;

  return editavel ? (
    <button type="button" className={classe} data-ativa={selecionada} aria-pressed={selecionada} title={`${runa.nome}${runa.resumo ? ` — ${runa.resumo}` : ""}`} onClick={onClick}>
      {conteudo}
    </button>
  ) : (
    <span className={classe} data-ativa={selecionada} title={`${runa.nome}${runa.resumo ? ` — ${runa.resumo}` : ""}`} role="img" aria-label={selecionada ? `${runa.nome} (escolhida)` : runa.nome}>
      {conteudo}
    </span>
  );
}

export function PaginaRunas({ valor, editavel, onChange, prefixoCopia }) {
  const [dados, erro] = useDados(consultarRunas);
  const [copiado, setCopiado] = useState(false);
  const runas = valor ?? runaVazia;

  if (erro) return <p className="gs-erro">{erro}</p>;
  if (!dados) return <p role="status">Carregando runas...</p>;
  if (!valor && !editavel) return null;

  const cdn = dados.cdn;
  const primaria = dados.arvores.find((a) => a.id === runas.primaria);
  const secundaria = dados.arvores.find((a) => a.id === runas.secundaria);

  function mudar(novo) {
    onChange({ ...runas, ...novo });
  }

  function escolherSecundaria(linha, id) {
    // Como no cliente: uma runa por linha e no máximo duas; a mais antiga sai.
    const linhaDe = (rid) => secundaria.linhas.findIndex((l) => l.some((r) => r.id === rid));
    let lista = runas.secundarias.filter((rid) => linhaDe(rid) !== linha);
    lista = [...lista, id];
    if (lista.length > 2) lista = lista.slice(-2);
    mudar({ secundarias: lista });
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(textoRunas(prefixoCopia, runas, dados));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      window.prompt("Copie as runas:", textoRunas(prefixoCopia, runas, dados));
    }
  }

  return (
    <section className="rn-pagina" aria-label="Runas">
      <div className="rn-topo">
        <h3>Runas</h3>
        {valor && primaria && (
          <button type="button" className="rn-copiar" onClick={copiar}>
            {copiado ? "copiado ✓" : "copiar runas"}
          </button>
        )}
      </div>

      <div className="rn-colunas">
        <div className="rn-cartao">
          <p className="rn-rotulo">Árvore primária</p>
          {editavel && (
            <div className="rn-arvores" role="group" aria-label="Árvore primária">
              {dados.arvores.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="rn-arvore"
                  aria-pressed={runas.primaria === a.id}
                  title={a.nome}
                  onClick={() =>
                    mudar({
                      primaria: a.id,
                      escolhas: [null, null, null, null],
                      ...(runas.secundaria === a.id ? { secundaria: null, secundarias: [] } : {}),
                    })
                  }
                >
                  <img src={cdn + a.icone} alt={a.nome} width="28" height="28" />
                </button>
              ))}
            </div>
          )}
          {primaria ? (
            <>
              <div className="rn-titulo">
                <img src={cdn + primaria.icone} alt="" width="30" height="30" />
                <strong>{primaria.nome}</strong>
              </div>
              {primaria.linhas.map((linha, i) => (
                <div key={i} className={`rn-linha ${i === 0 ? "chave" : ""}`}>
                  {linha.map((r) => (
                    <IconeRuna
                      key={r.id}
                      runa={r}
                      cdn={cdn}
                      grande={i === 0}
                      editavel={editavel}
                      selecionada={runas.escolhas[i] === r.id}
                      onClick={() => {
                        const escolhas = [...runas.escolhas];
                        escolhas[i] = r.id;
                        mudar({ escolhas });
                      }}
                    />
                  ))}
                </div>
              ))}
            </>
          ) : (
            <p className="rn-vazio">Escolha a árvore primária.</p>
          )}
        </div>

        <div className="rn-cartao">
          <p className="rn-rotulo secundaria">Árvore secundária</p>
          {editavel && primaria && (
            <div className="rn-arvores" role="group" aria-label="Árvore secundária">
              {dados.arvores.filter((a) => a.id !== runas.primaria).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="rn-arvore"
                  aria-pressed={runas.secundaria === a.id}
                  title={a.nome}
                  onClick={() => mudar({ secundaria: a.id, secundarias: [] })}
                >
                  <img src={cdn + a.icone} alt={a.nome} width="28" height="28" />
                </button>
              ))}
            </div>
          )}
          {secundaria ? (
            <>
              <div className="rn-titulo">
                <img src={cdn + secundaria.icone} alt="" width="30" height="30" />
                <strong>{secundaria.nome}</strong>
              </div>
              {secundaria.linhas.slice(1).map((linha, i) => (
                <div key={i} className="rn-linha">
                  {linha.map((r) => (
                    <IconeRuna
                      key={r.id}
                      runa={r}
                      cdn={cdn}
                      editavel={editavel}
                      selecionada={runas.secundarias.includes(r.id)}
                      onClick={() => escolherSecundaria(i + 1, r.id)}
                    />
                  ))}
                </div>
              ))}
            </>
          ) : (
            <p className="rn-vazio">{primaria ? "Escolha a árvore secundária." : ""}</p>
          )}
        </div>

        <div className="rn-cartao">
          <p className="rn-rotulo stats">Stats</p>
          {dados.fragmentos.map((linha, i) => (
            <div key={linha.linha} className="rn-linha stats">
              {linha.opcoes.map((o) => (
                <IconeRuna
                  key={`${linha.linha}-${o.id}`}
                  runa={o}
                  cdn={cdn}
                  editavel={editavel}
                  selecionada={runas.fragmentos[i] === o.id}
                  onClick={() => {
                    const fragmentos = [...runas.fragmentos];
                    fragmentos[i] = o.id;
                    mudar({ fragmentos });
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const SECOES = [
  ["iniciais", "Itens iniciais"],
  ["principais", "Build principal"],
  ["situacionais", "Situacionais"],
];

const CATEGORIAS = {
  todos: "Todos",
  lendario: "Lendários",
  botas: "Botas",
  inicial: "Iniciais",
  componente: "Componentes",
  consumivel: "Consumíveis",
};

function SeletorItens({ itens, aoEscolher, aoFechar }) {
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("lendario");

  const lista = itens.filter(
    (i) =>
      (categoria === "todos" || i.categoria === categoria) &&
      i.nome.toLowerCase().includes(busca.trim().toLowerCase())
  );

  return (
    <div className="sk-fundo" role="dialog" aria-modal="true" aria-label="Escolher item" onClick={aoFechar}>
      <div className="sk-janela" onClick={(e) => e.stopPropagation()}>
        <div className="sk-topo">
          <h3>Escolher item</h3>
          <input className="sk-filtro" autoFocus placeholder="filtrar item..." value={busca} onChange={(e) => setBusca(e.target.value)} />
          <button type="button" className="sk-fechar" aria-label="Fechar" onClick={aoFechar}>×</button>
        </div>
        <div className="lol-chips">
          {Object.entries(CATEGORIAS).map(([id, nome]) => (
            <button key={id} type="button" className="lol-chip" aria-pressed={categoria === id} onClick={() => setCategoria(id)}>{nome}</button>
          ))}
        </div>
        <ul className="bd-grade-itens">
          {lista.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => aoEscolher(i.id)} title={`${i.nome} — ${i.custo} de ouro${i.resumo ? `\n${i.resumo}` : ""}`}>
                <img src={i.imagem} alt="" width="44" height="44" loading="lazy" />
                <span>{i.nome}</span>
                <small>{i.custo}</small>
              </button>
            </li>
          ))}
          {lista.length === 0 && <li className="ch-vazio">Nenhum item.</li>}
        </ul>
      </div>
    </div>
  );
}

export function BuildItens({ valor, editavel, onChange }) {
  const [dados, erro] = useDados(consultarItens);
  const [escolhendo, setEscolhendo] = useState(null);
  const porId = useMemo(() => new Map((dados?.itens ?? []).map((i) => [i.id, i])), [dados]);
  const build = valor ?? { iniciais: [], principais: [], situacionais: [] };

  if (erro) return <p className="gs-erro">{erro}</p>;
  if (!dados) return <p role="status">Carregando itens...</p>;
  if (!valor && !editavel) return null;

  return (
    <section className="bd-itens" aria-label="Itens">
      <h3>Build</h3>
      {SECOES.map(([chave, rotulo]) => (
        <div key={chave} className="bd-secao">
          <p className="rn-rotulo">{rotulo}</p>
          <ol className={`bd-lista ${chave === "principais" ? "ordem" : ""}`}>
            {(build[chave] ?? []).map((id, i) => {
              const item = porId.get(id);
              return (
                <li key={`${id}-${i}`}>
                  <span className="bd-item" title={item ? `${item.nome} — ${item.custo} de ouro` : `Item ${id}`}>
                    {item ? <img src={item.imagem} alt={item.nome} width="44" height="44" /> : <span className="bd-sem">?</span>}
                    {editavel && (
                      <button
                        type="button"
                        className="bd-remover"
                        aria-label={`Remover ${item?.nome ?? "item"}`}
                        onClick={() => onChange({ ...build, [chave]: build[chave].filter((_, j) => j !== i) })}
                      >
                        ×
                      </button>
                    )}
                  </span>
                  {!editavel && item && <small>{item.nome}</small>}
                </li>
              );
            })}
            {editavel && (build[chave] ?? []).length < 8 && (
              <li>
                <button type="button" className="bd-adicionar" onClick={() => setEscolhendo(chave)} aria-label={`Adicionar item em ${rotulo}`}>+</button>
              </li>
            )}
          </ol>
        </div>
      ))}
      {escolhendo && (
        <SeletorItens
          itens={dados.itens}
          aoFechar={() => setEscolhendo(null)}
          aoEscolher={(id) => {
            onChange({ ...build, [escolhendo]: [...(build[escolhendo] ?? []), id] });
            setEscolhendo(null);
          }}
        />
      )}
    </section>
  );
}

export function Feiticos({ valor, editavel, onChange }) {
  const [dados, erro] = useDados(consultarFeiticos);
  const escolhidos = valor ?? [];

  if (erro) return <p className="gs-erro">{erro}</p>;
  if (!dados) return null;
  if (!valor?.length && !editavel) return null;

  const lista = editavel ? dados.feiticos : escolhidos.map((id) => dados.feiticos.find((f) => f.id === id)).filter(Boolean);

  return (
    <section className="bd-feiticos" aria-label="Feitiços de invocador">
      <h3>Feitiços</h3>
      <div className="bd-feiticos-lista">
        {lista.map((f) => {
          const ativo = escolhidos.includes(f.id);
          const conteudo = (
            <>
              <img src={f.imagem} alt="" width="40" height="40" />
              <span>{f.nome}</span>
            </>
          );
          return editavel ? (
            <button
              key={f.id}
              type="button"
              className="bd-feitico"
              aria-pressed={ativo}
              title={f.resumo}
              onClick={() => onChange(ativo ? escolhidos.filter((x) => x !== f.id) : [...escolhidos, f.id].slice(-2))}
            >
              {conteudo}
            </button>
          ) : (
            <span key={f.id} className="bd-feitico" data-ativo="true" title={f.resumo}>{conteudo}</span>
          );
        })}
      </div>
    </section>
  );
}

const ORDENS = ["Q > E > W", "Q > W > E", "E > Q > W", "E > W > Q", "W > Q > E", "W > E > Q"];

export function OrdemHabilidades({ valor, editavel, onChange }) {
  if (!valor && !editavel) return null;

  return (
    <section className="bd-ordem" aria-label="Ordem de habilidades">
      <h3>Maximizar</h3>
      {editavel ? (
        <select className="lol-select" value={valor ?? ""} onChange={(e) => onChange(e.target.value)} aria-label="Ordem para maximizar">
          <option value="">Não informar</option>
          {ORDENS.map((o) => <option key={o} value={o}>R &gt; {o}</option>)}
        </select>
      ) : (
        <p className="bd-teclas">
          {["R", ...valor.split(" > ")].map((t, i) => (
            <span key={i}>{i > 0 && <span className="bd-seta">›</span>}<kbd>{t}</kbd></span>
          ))}
        </p>
      )}
    </section>
  );
}

// Bloco completo: runas + feitiços + ordem + itens, com edição para o coach.
export function PainelBuild({ build, podeEditar, prefixoCopia, aoSalvar, titulo }) {
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(build ?? {});
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });

  const atual = editando ? rascunho : build ?? {};
  const vazio = !atual.runas && !atual.itens && !(atual.feiticos?.length) && !atual.habilidades;

  if (vazio && !podeEditar) return null;

  async function salvar() {
    setEstado({ ocupado: true, mensagem: "", erro: "" });
    try {
      const r = await aoSalvar(rascunho);
      setEstado({ ocupado: false, mensagem: r?.mensagem ?? "Salvo.", erro: "" });
      setEditando(false);
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: error.message });
    }
  }

  return (
    <div className="bd-painel">
      <div className="bd-painel-topo">
        {titulo && <h3>{titulo}</h3>}
        {podeEditar && !editando && (
          <button type="button" className="botao-secundario" onClick={() => { setRascunho(build ?? {}); setEditando(true); }}>
            {vazio ? "Montar runas e build (coach)" : "Editar runas e build"}
          </button>
        )}
        {editando && (
          <div className="gs-acoes">
            <button type="button" className="botao-primario" disabled={estado.ocupado} onClick={salvar}>Salvar build</button>
            <button type="button" className="botao-secundario" onClick={() => setEditando(false)}>Cancelar</button>
          </div>
        )}
      </div>

      {(!vazio || editando) && (
        <>
          <PaginaRunas valor={atual.runas} editavel={editando} prefixoCopia={prefixoCopia} onChange={(runas) => setRascunho({ ...rascunho, runas })} />
          <div className="bd-linha">
            <Feiticos valor={atual.feiticos} editavel={editando} onChange={(feiticos) => setRascunho({ ...rascunho, feiticos })} />
            <OrdemHabilidades valor={atual.habilidades} editavel={editando} onChange={(habilidades) => setRascunho({ ...rascunho, habilidades })} />
          </div>
          <BuildItens valor={atual.itens} editavel={editando} onChange={(itens) => setRascunho({ ...rascunho, itens })} />
        </>
      )}

      {estado.mensagem && <p className="gs-mensagem" role="status">{estado.mensagem}</p>}
      {estado.erro && <p className="gs-erro" role="alert">{estado.erro}</p>}
    </div>
  );
}
