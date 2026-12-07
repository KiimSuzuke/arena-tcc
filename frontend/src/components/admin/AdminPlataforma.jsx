import {
  consultarErros,
  limparErros,
  consultarBanco,
  executarManutencao, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { mensagemErro } from "../../services/api";
import {
  diagnosticoEmail,
  formatarData,
  formatarPreco,
  listarAtendimento,
  listarPedidosCoaching,
  mudarStatusAtendimento,
  removerServicoCoach,
  responderAtendimento,
  responderPedidoCoaching,
  salvarServicoCoach,
  testarEmail,
  consultarCoach,
  consultarSeguranca,
} from "../../services/PlataformaService";

const STATUS_CONTATO = {
  nova: "Nova",
  em_analise: "Em análise",
  respondida: "Respondida",
  recusada: "Recusada",
  arquivada: "Arquivada",
};

const STATUS_COACH = {
  pendente: "Pendente",
  confirmado: "Confirmado",
  recusado: "Recusado",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

function Mensagem({ m, aoAlterar }) {
  const [resposta, setResposta] = useState("");
  const [notas, setNotas] = useState(m.notas ?? "");
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });

  async function executar(acao) {
    setEstado({ ocupado: true, mensagem: "", erro: "" });
    try {
      const r = await acao();
      setEstado({ ocupado: false, mensagem: r.mensagem, erro: "" });
      aoAlterar();
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  return (
    <details className="ad-mensagem" open={m.status === "nova"}>
      <summary>
        <span className="ch-status" data-status={m.status}>{STATUS_CONTATO[m.status]}</span>
        <strong>{m.assunto}</strong>
        <small>{m.nome} · {formatarData(m.criadoEm, true)}</small>
      </summary>

      <div className="ad-mensagem-corpo">
        <p className="ad-de">
          De: {m.nome} &lt;<a href={`mailto:${m.email}`}>{m.email}</a>&gt;
          {m.usuarioId && <> · <Link to={`/jogadores/${m.usuarioId}`}>perfil</Link></>}
          {" "}· protocolo {m.protocolo.slice(0, 8).toUpperCase()}
          {!m.emailEncaminhado && " · (não encaminhada por e-mail)"}
        </p>
        <p className="ad-texto">{m.mensagem}</p>

        {m.resposta && (
          <div className="ad-resposta">
            <strong>Resposta enviada {m.respondidoEm && `em ${formatarData(m.respondidoEm, true)}`}{m.respondidoPor && ` por ${m.respondidoPor}`}:</strong>
            <p className="ad-texto">{m.resposta}</p>
          </div>
        )}

        <div className="gs-campo">
          <label htmlFor={`resp-${m.protocolo}`}>Responder por e-mail</label>
          <textarea id={`resp-${m.protocolo}`} rows={5} maxLength={5000} value={resposta} onChange={(e) => setResposta(e.target.value)} />
        </div>
        <div className="gs-acoes">
          <button type="button" className="botao-primario" disabled={estado.ocupado || resposta.trim().length < 5} onClick={() => executar(() => responderAtendimento(m.protocolo, { resposta, status: "respondida" }))}>
            Enviar resposta
          </button>
          <button type="button" className="botao-perigo" disabled={estado.ocupado || resposta.trim().length < 5} onClick={() => executar(() => responderAtendimento(m.protocolo, { resposta, status: "recusada" }))}>
            Recusar com resposta
          </button>
          <select
            className="lol-select"
            aria-label="Mudar status"
            value={m.status}
            disabled={estado.ocupado}
            onChange={(e) => executar(() => mudarStatusAtendimento(m.protocolo, { status: e.target.value }))}
          >
            {Object.entries(STATUS_CONTATO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
        </div>

        <div className="gs-campo">
          <label htmlFor={`notas-${m.protocolo}`}>Notas internas (só a equipe vê)</label>
          <textarea id={`notas-${m.protocolo}`} rows={2} maxLength={2000} value={notas} onChange={(e) => setNotas(e.target.value)} />
        </div>
        <button type="button" className="botao-secundario" disabled={estado.ocupado} onClick={() => executar(() => mudarStatusAtendimento(m.protocolo, { notas }))}>
          Salvar notas
        </button>

        {estado.mensagem && <p className="gs-mensagem" role="status">{estado.mensagem}</p>}
        {estado.erro && <p className="gs-erro" role="alert">{estado.erro}</p>}
      </div>
    </details>
  );
}

export function AdminAtendimento() {
  const [filtro, setFiltro] = useState("");
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      setDados(await listarAtendimento(filtro));
      setErro("");
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }, [filtro]);

  useEffect(() => {
    const controller = new AbortController();
    listarAtendimento(filtro, controller.signal)
      .then((r) => {
        setDados(r);
        setErro("");
      })
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [filtro]);

  return (
    <section className="gs-painel">
      <h2>Atendimento</h2>
      <p>Mensagens do formulário de Contato. As novas também chegam no e-mail de atendimento.</p>
      <div className="lol-chips">
        <button type="button" className="lol-chip" aria-pressed={filtro === ""} onClick={() => setFiltro("")}>Todas</button>
        {Object.entries(STATUS_CONTATO).map(([v, n]) => (
          <button key={v} type="button" className="lol-chip" aria-pressed={filtro === v} onClick={() => setFiltro(v)}>
            {n} ({dados?.contagem?.[v] ?? 0})
          </button>
        ))}
      </div>
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {dados?.mensagens.length === 0 && <p>Nenhuma mensagem aqui.</p>}
      {dados?.mensagens.map((m) => (
        <Mensagem key={`${m.protocolo}-${m.status}-${m.respondidoEm}`} m={m} aoAlterar={carregar} />
      ))}
    </section>
  );
}

function Pedido({ p, aoAlterar }) {
  const [data, setData] = useState("");
  const [resposta, setResposta] = useState(p.resposta ?? "");
  const [estado, setEstado] = useState({ ocupado: false, mensagem: "", erro: "" });

  async function responder(status) {
    setEstado({ ocupado: true, mensagem: "", erro: "" });
    try {
      const r = await responderPedidoCoaching(p.id, {
        status,
        resposta,
        dataMarcada: data ? new Date(data).toISOString() : null,
      });
      setEstado({ ocupado: false, mensagem: r.mensagem, erro: "" });
      aoAlterar();
    } catch (error) {
      setEstado({ ocupado: false, mensagem: "", erro: mensagemErro(error) });
    }
  }

  return (
    <details className="ad-mensagem" open={p.status === "pendente"}>
      <summary>
        <span className="ch-status" data-status={p.status}>{STATUS_COACH[p.status]}</span>
        <strong>#{p.id} · {p.usuario.nome} · {p.servico ?? "Coaching"}</strong>
        <small>{p.dataMarcada ? `Marcado: ${formatarData(p.dataMarcada, true)}` : `Pedido em ${formatarData(p.criadoEm, true)}`}</small>
      </summary>
      <div className="ad-mensagem-corpo">
        <p className="ad-de">
          <Link to={`/jogadores/${p.usuario.id}`}>{p.usuario.nome}</Link> · Riot ID {p.riotId}
          {p.elo && <> · {p.elo}</>}
          {p.discord && <> · Discord {p.discord}</>} · {p.campeaoId}
        </p>
        <p className="ad-texto"><strong>Objetivo:</strong> {p.objetivo}</p>
        <p className="ad-texto"><strong>Disponibilidade:</strong> {p.disponibilidade}</p>
        {["pendente", "confirmado"].includes(p.status) && (
          <>
            <div className="gs-formulario">
              <div className="gs-campo">
                <label htmlFor={`data-${p.id}`}>Data e hora da sessão</label>
                <input id={`data-${p.id}`} type="datetime-local" value={data} onChange={(e) => setData(e.target.value)} />
              </div>
              <div className="gs-campo largo">
                <label htmlFor={`msg-${p.id}`}>Mensagem para o jogador (valor, link da chamada, instruções)</label>
                <textarea id={`msg-${p.id}`} rows={3} maxLength={1500} value={resposta} onChange={(e) => setResposta(e.target.value)} />
              </div>
            </div>
            <div className="gs-acoes">
              <button type="button" className="botao-primario" disabled={estado.ocupado || !data} onClick={() => responder("confirmado")}>
                {p.status === "confirmado" ? "Remarcar" : "Confirmar"}
              </button>
              {p.status === "confirmado" && (
                <button type="button" className="botao-secundario" disabled={estado.ocupado} onClick={() => responder("concluido")}>Marcar concluído</button>
              )}
              <button type="button" className="botao-perigo" disabled={estado.ocupado} onClick={() => responder("recusado")}>Recusar</button>
            </div>
          </>
        )}
        {estado.mensagem && <p className="gs-mensagem" role="status">{estado.mensagem}</p>}
        {estado.erro && <p className="gs-erro" role="alert">{estado.erro}</p>}
      </div>
    </details>
  );
}

const servicoVazio = { id: null, titulo: "", descricao: "", duracaoMin: 60, preco: "", ativo: true, ordem: 0 };

function Servicos() {
  const [servicos, setServicos] = useState([]);
  const [form, setForm] = useState(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      setServicos((await consultarCoach()).servicos);
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }, []);

  useEffect(() => {
    consultarCoach().then((r) => setServicos(r.servicos)).catch((error) => setErro(mensagemErro(error)));
  }, []);

  async function salvar(e) {
    e.preventDefault();
    try {
      await salvarServicoCoach({
        ...form,
        duracaoMin: form.duracaoMin === "" ? null : Number(form.duracaoMin),
        precoCentavos: form.preco === "" ? null : Math.round(Number(String(form.preco).replace(",", ".")) * 100),
        ordem: Number(form.ordem),
      });
      setForm(null);
      carregar();
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <section className="gs-painel">
      <h2>Modalidades de coaching</h2>
      <p>Aparecem na página do Coach. Sem preço = “Valor a combinar”.</p>
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      <ul className="gs-lista">
        {servicos.map((s) => (
          <li key={s.id} className="gs-item">
            <div className="gs-item-info">
              <strong>{s.titulo}{!s.ativo && " (inativa)"}</strong>
              <small>{formatarPreco(s.precoCentavos)}{s.duracaoMin && ` · ${s.duracaoMin} min`}</small>
            </div>
            <button type="button" className="botao-secundario" onClick={() => setForm({ ...s, preco: s.precoCentavos === null ? "" : (s.precoCentavos / 100).toFixed(2), duracaoMin: s.duracaoMin ?? "" })}>Editar</button>
            <button
              type="button"
              className="botao-perigo"
              onClick={async () => {
                if (!window.confirm(`Remover "${s.titulo}"?`)) return;
                await removerServicoCoach(s.id).catch(() => null);
                carregar();
              }}
            >
              Remover
            </button>
          </li>
        ))}
      </ul>
      {form ? (
        <form className="gs-formulario" onSubmit={salvar}>
          <div className="gs-campo"><label htmlFor="sv-titulo">Título</label><input id="sv-titulo" required maxLength={80} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} /></div>
          <div className="gs-campo"><label htmlFor="sv-preco">Preço (R$, vazio = a combinar)</label><input id="sv-preco" inputMode="decimal" value={form.preco} onChange={(e) => setForm({ ...form, preco: e.target.value })} /></div>
          <div className="gs-campo"><label htmlFor="sv-duracao">Duração (min)</label><input id="sv-duracao" type="number" min={10} max={600} value={form.duracaoMin} onChange={(e) => setForm({ ...form, duracaoMin: e.target.value })} /></div>
          <div className="gs-campo"><label htmlFor="sv-ordem">Ordem</label><input id="sv-ordem" type="number" min={0} max={999} value={form.ordem} onChange={(e) => setForm({ ...form, ordem: e.target.value })} /></div>
          <div className="gs-campo largo"><label htmlFor="sv-desc">Descrição</label><textarea id="sv-desc" rows={3} maxLength={500} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} /></div>
          <label className="ch-alternar"><input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} /> Ativa</label>
          <div className="gs-acoes largo">
            <button type="submit" className="botao-primario">Salvar</button>
            <button type="button" className="botao-secundario" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      ) : (
        <button type="button" className="botao-secundario" onClick={() => setForm(servicoVazio)}>Nova modalidade</button>
      )}
    </section>
  );
}

export function AdminCoach() {
  const [filtro, setFiltro] = useState("");
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      setDados(await listarPedidosCoaching(filtro));
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }, [filtro]);

  useEffect(() => {
    const controller = new AbortController();
    listarPedidosCoaching(filtro, controller.signal)
      .then(setDados)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [filtro]);

  return (
    <>
      <section className="gs-painel">
        <h2>Pedidos de coaching</h2>
        <p>Confirme com data e hora: o jogador recebe notificação e e-mail. <Link to="/coach">Abrir a página do Coach</Link> para escrever guias.</p>
        <div className="lol-chips">
          <button type="button" className="lol-chip" aria-pressed={filtro === ""} onClick={() => setFiltro("")}>Todos</button>
          {Object.entries(STATUS_COACH).map(([v, n]) => (
            <button key={v} type="button" className="lol-chip" aria-pressed={filtro === v} onClick={() => setFiltro(v)}>{n}</button>
          ))}
        </div>
        {erro && <p className="gs-erro" role="alert">{erro}</p>}
        {dados?.agendamentos.length === 0 && <p>Nenhum pedido aqui.</p>}
        {dados?.agendamentos.map((p) => (
          <Pedido key={`${p.id}-${p.atualizadoEm}`} p={p} aoAlterar={carregar} />
        ))}
      </section>
      <Servicos />
    </>
  );
}

export function AdminEmail() {
  const [dados, setDados] = useState(null);
  const [estado, setEstado] = useState({ mensagem: "", erro: "" });

  useEffect(() => {
    diagnosticoEmail().then(setDados).catch((error) => setEstado({ mensagem: "", erro: mensagemErro(error) }));
  }, []);

  return (
    <section className="gs-painel">
      <h2>E-mails da plataforma</h2>
      {dados && (
        <p>
          {dados.configurado
            ? `Envio ativo pelo provedor ${dados.provedor}. Atendimento: ${dados.atendimento ?? "não definido"}.`
            : "Envio de e-mails ainda não configurado: códigos de verificação, respostas e avisos por e-mail ficam desligados. Configure Email__ChaveApi e Email__Remetente no Render (veja docs/DEPLOY.md)."}
        </p>
      )}
      <button
        type="button"
        className="botao-secundario"
        disabled={!dados?.configurado}
        onClick={async () => {
          try {
            const r = await testarEmail();
            setEstado({ mensagem: r.mensagem, erro: "" });
          } catch (error) {
            setEstado({ mensagem: "", erro: mensagemErro(error) });
          }
        }}
      >
        Enviar e-mail de teste para mim
      </button>
      {estado.mensagem && <p className="gs-mensagem" role="status">{estado.mensagem}</p>}
      {estado.erro && <p className="gs-erro" role="alert">{estado.erro}</p>}
    </section>
  );
}

export function AdminSeguranca() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    consultarSeguranca(controller.signal)
      .then(setDados)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, []);

  return (
    <section className="gs-painel">
      <h2>Segurança</h2>
      <p>
        Login bloqueado por 15 minutos depois de 5 senhas erradas na mesma conta (além do limite por IP), cabeçalhos
        de segurança no site inteiro e registro de toda ação feita por administradores.
      </p>
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {dados && (
        <>
          <div className="gs-numeros">
            <div className="gs-numero"><span>SENHAS ERRADAS (24H)</span><strong>{dados.falhasLogin24h}</strong></div>
            <div className="gs-numero"><span>CONTAS BLOQUEADAS AGORA</span><strong>{dados.contasBloqueadas.length}</strong></div>
          </div>
          {dados.contasBloqueadas.length > 0 && (
            <ul className="gs-lista">
              {dados.contasBloqueadas.map((c) => (
                <li key={c.email} className="gs-item">
                  <div className="gs-item-info">
                    <strong>{c.email}</strong>
                    <small>{c.falhas} tentativas · última {formatarData(c.ultima, true)}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <h3>Auditoria (últimas ações de administradores)</h3>
          {dados.auditoria.length === 0 ? (
            <p>Nenhuma ação registrada ainda.</p>
          ) : (
            <div className="gs-tabela-envoltorio" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal">
              <table className="gs-tabela">
                <thead>
                  <tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Resultado</th><th>IP</th></tr>
                </thead>
                <tbody>
                  {dados.auditoria.map((a) => (
                    <tr key={a.id}>
                      <td>{formatarData(a.criadoEm, true)}</td>
                      <td>{a.usuario ?? "—"}</td>
                      <td><code>{a.metodo} {a.rota}</code></td>
                      <td>{a.status}</td>
                      <td>{a.ip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const NOMES_LIMPEZA = {
  tentativasLogin: "tentativas de login (30+ dias)",
  auditoria: "registros de auditoria (180+ dias)",
  notificacoesLidas: "notificações lidas (90+ dias)",
  codigosEmail: "códigos de e-mail vencidos",
  linksSenha: "links de senha vencidos",
  salasDraft: "salas de Draft paradas (60+ dias)",
};

function resumoLimpeza(removidos) {
  const itens = Object.entries(removidos ?? {}).filter(([, n]) => n > 0);
  if (!itens.length) return "nada para remover";
  return itens.map(([chave, n]) => `${n} ${NOMES_LIMPEZA[chave] ?? chave}`).join(", ");
}

export function AdminBanco() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [rodando, setRodando] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    consultarBanco(controller.signal)
      .then(setDados)
      .catch((error) => !controller.signal.aborted && setErro(mensagemErro(error)));
    return () => controller.abort();
  }, [versao]);

  async function manutencao() {
    setRodando(true);
    setAviso("");
    try {
      const removidos = await executarManutencao();
      setAviso(`Manutenção concluída: ${resumoLimpeza(removidos)}.`);
      setVersao((v) => v + 1);
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setRodando(false);
    }
  }

  return (
    <section className="gs-painel">
      <h2>Banco de dados</h2>
      <p>
        A limpeza de dados temporários roda sozinha uma vez por dia. Você também pode rodar agora.
      </p>
      {erro && <p className="gs-erro" role="alert">{erro}</p>}
      {aviso && <p className="gs-sucesso" role="status">{aviso}</p>}
      {dados && (
        <>
          <div className="gs-numeros">
            <div className="gs-numero"><span>TAMANHO</span><strong>{dados.tamanho}</strong></div>
            <div className="gs-numero"><span>CONEXÕES</span><strong>{dados.conexoes}</strong></div>
            <div className="gs-numero"><span>POSTGRESQL</span><strong>{String(dados.versao).split(" ")[0]}</strong></div>
            <div className="gs-numero"><span>BUSCA</span><strong>{dados.buscaComIndice ? "Indexada" : "Simples"}</strong></div>
          </div>

          <div className="mc-acoes">
            <button type="button" className="botao-primario" onClick={manutencao} disabled={rodando}>
              {rodando ? "Limpando..." : "Rodar manutenção agora"}
            </button>
          </div>

          <h3>Últimas manutenções</h3>
          {dados.manutencoes.length === 0 ? (
            <p>Nenhuma ainda. A primeira roda alguns minutos depois que o servidor liga.</p>
          ) : (
            <ul className="gs-lista">
              {dados.manutencoes.map((m) => (
                <li key={m.executadaEm} className="gs-item">
                  <div className="gs-item-info">
                    <strong>{formatarData(m.executadaEm, true)} · {m.origem === "painel" ? "pelo painel" : "automática"}</strong>
                    <small>{resumoLimpeza(m.removidos)}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h3>Tabelas</h3>
          <div className="gs-tabela-envoltorio" tabIndex={0} role="region" aria-label="Tabela com rolagem horizontal">
            <table className="gs-tabela">
              <caption className="sr-only">Tabelas do banco, da maior para a menor</caption>
              <thead>
                <tr><th scope="col">Tabela</th><th scope="col">Linhas</th><th scope="col">Tamanho</th><th scope="col">Linhas mortas</th></tr>
              </thead>
              <tbody>
                {dados.tabelas.map((t) => (
                  <tr key={t.nome}>
                    <td><code>{t.nome}</code></td>
                    <td>{t.linhas.toLocaleString("pt-BR")}</td>
                    <td>{t.tamanho}</td>
                    <td>{t.mortas.toLocaleString("pt-BR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export function AdminErros() {
  const [erros, setErros] = useState(null);
  const [aberto, setAberto] = useState(null);
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    consultarErros(controller.signal)
      .then(setErros)
      .catch((error) => !controller.signal.aborted && setFalha(mensagemErro(error)));
    return () => controller.abort();
  }, [versao]);

  return (
    <section className="gs-painel">
      <h2>Erros no navegador</h2>
      <p>
        Problemas que aconteceram no navegador das pessoas (últimos 30 dias). Erros iguais aparecem uma vez,
        com o número de ocorrências.
      </p>
      {falha && <p className="gs-erro" role="alert">{falha}</p>}
      {erros && erros.length === 0 && <p className="gs-sucesso">Nenhum erro registrado. 🎉</p>}
      {erros && erros.length > 0 && (
        <>
          <div className="mc-acoes">
            <button type="button" className="botao-secundario" onClick={() => setVersao((v) => v + 1)}>Atualizar</button>
            <button
              type="button"
              className="botao-secundario"
              onClick={() => limparErros().then(() => setVersao((v) => v + 1)).catch((e) => setFalha(mensagemErro(e)))}
            >
              Marcar todos como resolvidos
            </button>
          </div>
          <ul className="gs-lista">
            {erros.map((e) => (
              <li key={e.id} className="gs-item">
                <div className="gs-item-info">
                  <strong>{e.mensagem}</strong>
                  <small>
                    {e.pagina ?? "—"} · {e.ocorrencias}× · último {formatarData(e.ultimoEm, true)}
                  </small>
                  {e.pilha && (
                    <button type="button" className="botao-link" onClick={() => setAberto(aberto === e.id ? null : e.id)}>
                      {aberto === e.id ? "Esconder detalhes" : "Ver detalhes"}
                    </button>
                  )}
                  {aberto === e.id && <pre className="gs-pilha">{e.pilha}{"\n\n"}{e.navegador}</pre>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
