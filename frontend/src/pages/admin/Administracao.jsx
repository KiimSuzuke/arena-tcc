import AdminSuporte from "../../components/suporte/AdminSuporte";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AdminAtendimento, AdminCoach, AdminBanco, AdminEmail, AdminErros, AdminSeguranca } from "../../components/admin/AdminPlataforma";
import { useConta } from "../../context/ContaContext";
import { mensagemErro } from "../../services/api";
import { sincronizarCampeoes } from "../../services/CampeoesService";
import {
  consultarAdmin,
  definirAdministrador,
  gerarChaveCapitao,
} from "../../services/JogadoresService";
import "../../styles/GestaoArena.css";

export default function Administracao() {
  const { usuario, carregando } = useConta();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [chave, setChave] = useState({ equipeId: "", email: "", codigo: "" });
  const [filtro, setFiltro] = useState("");
  const [parametros, setParametros] = useSearchParams();
  const aba = parametros.get("aba") ?? "geral";

  const carregar = useCallback(async (signal) => {
    try {
      setDados(await consultarAdmin(signal));
      setErro("");
    } catch (error) {
      if (!signal?.aborted) setErro(mensagemErro(error));
    }
  }, []);

  useEffect(() => {
    if (!usuario) return undefined;
    const controller = new AbortController();

    consultarAdmin(controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(mensagemErro(error));
      });

    return () => controller.abort();
  }, [usuario]);

  async function executar(acao) {
    setOcupado(true);
    setMensagem("");
    setErro("");

    try {
      const resposta = await acao();
      setMensagem(resposta?.mensagem ?? "Concluído.");
      await carregar();
      return resposta;
    } catch (error) {
      setErro(mensagemErro(error));
      return null;
    } finally {
      setOcupado(false);
    }
  }

  if (carregando) return <main className="conteudo"><p role="status">Verificando sessão...</p></main>;

  if (!usuario) {
    return (
      <main className="conteudo">
        <p>Entre na sua conta para acessar a administração.</p>
        <Link to="/login" className="botao-primario">Entrar</Link>
      </main>
    );
  }

  const usuarios = dados?.usuarios.filter((u) =>
    `${u.nome} ${u.email}`.toLowerCase().includes(filtro.trim().toLowerCase())
  );

  return (
    <main className="conteudo">
      <div className="titulo-pagina">
        <p className="categoria">ADMINISTRAÇÃO</p>
        <h1>Painel do ARENA</h1>
        <p>Usuários, atendimento, coaching, e-mails, campeonatos e catálogo de campeões.</p>
      </div>

      {mensagem && <p className="gs-mensagem" role="status">{mensagem}</p>}
      {erro && <p className="gs-erro" role="alert">{erro}</p>}

      {dados && (
        <nav className="gs-abas" aria-label="Seções do painel">
          {[
            ["geral", "Visão geral"],
            ["atendimento", "Atendimento"],
            ["coach", "Coach"],
            ["email", "E-mails"],
            ["seguranca", "Segurança"],
            ["banco", "Banco de dados"],
            ["suporte", "Suporte (chat)"],
          ].map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              className="gs-aba"
              aria-current={aba === id ? "page" : undefined}
              onClick={() => setParametros(id === "geral" ? {} : { aba: id })}
            >
              {rotulo}
            </button>
          ))}
          <Link className="gs-aba" to="/blog">Blog</Link>
          <Link className="gs-aba" to="/transmissoes">Transmissões</Link>
          <Link className="gs-aba" to="/academia">Academia</Link>
        </nav>
      )}

      {dados && aba === "atendimento" && <AdminAtendimento />}
      {dados && aba === "coach" && <AdminCoach />}
      {dados && aba === "email" && <AdminEmail />}
      {dados && aba === "seguranca" && <AdminSeguranca />}
      {dados && aba === "seguranca" && <AdminErros />}
      {dados && aba === "banco" && <AdminBanco />}
      {dados && aba === "suporte" && <AdminSuporte />}

      {dados && aba === "geral" && (
        <>
          <div className="gs-numeros">
            {Object.entries({
              USUÁRIOS: dados.totais.usuarios,
              EQUIPES: dados.totais.equipes,
              CAMPEONATOS: dados.totais.campeonatos,
              PARTIDAS: dados.totais.partidas,
              DRAFTS: dados.totais.drafts,
              CAMPEÕES: dados.totais.campeoes,
            }).map(([rotulo, valor]) => (
              <div key={rotulo} className="gs-numero">
                <span>{rotulo}</span>
                <strong>{valor}</strong>
              </div>
            ))}
          </div>

          <section className="gs-painel">
            <h2>Catálogo de campeões</h2>
            <p>
              {dados.catalogo
                ? `Versão ${dados.catalogo.versao}, sincronizada em ${new Date(dados.catalogo.atualizadoEm).toLocaleString("pt-BR")}.`
                : "Ainda não sincronizado. A primeira visita à Biblioteca de Campeões sincroniza automaticamente."}
            </p>
            <div className="gs-acoes">
              <button type="button" className="botao-secundario" disabled={ocupado} onClick={() => executar(sincronizarCampeoes)}>
                Sincronizar agora
              </button>
              <Link to="/campeoes" className="botao-secundario">Editar posições na Biblioteca</Link>
            </div>
          </section>

          <section className="gs-painel">
            <h2>Usuários</h2>
            <p>Administradores gerenciam qualquer campeonato, posições de campeões e chaves de capitão.</p>

            <input
              className="lol-select"
              style={{ width: "100%", marginBottom: 12 }}
              placeholder="Buscar por nome ou e-mail"
              aria-label="Buscar usuário"
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
            />

            <ul className="gs-lista">
              {usuarios.slice(0, 50).map((u) => (
                <li key={u.id} className="gs-item">
                  <div className="gs-item-info">
                    <strong><Link to={`/jogadores/${u.id}`}>{u.nome}</Link></strong>
                    <small>{u.email}{u.administrador ? " · Administrador" : ""}</small>
                  </div>
                  <button
                    type="button"
                    className="botao-secundario"
                    disabled={ocupado || u.id === usuario.id}
                    onClick={() => {
                      const texto = u.administrador
                        ? `Remover o acesso de administrador de ${u.nome}?`
                        : `Tornar ${u.nome} administrador da plataforma?`;
                      if (window.confirm(texto)) executar(() => definirAdministrador(u.id, !u.administrador));
                    }}
                  >
                    {u.administrador ? "Remover admin" : "Tornar admin"}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="gs-painel">
            <h2>Chave de capitão</h2>
            <p>
              Gera um código de uso único (7 dias) para a pessoa assumir a capitania de um time em
              Minha conta. O código aparece uma única vez.
            </p>

            <form
              className="gs-formulario"
              onSubmit={async (evento) => {
                evento.preventDefault();
                const resposta = await executar(() => gerarChaveCapitao(chave.equipeId, chave.email));
                if (resposta?.codigo) setChave({ equipeId: "", email: "", codigo: resposta.codigo });
              }}
            >
              <div className="gs-campo">
                <label htmlFor="adm-equipe">Time</label>
                <select id="adm-equipe" required value={chave.equipeId} onChange={(e) => setChave({ ...chave, equipeId: e.target.value, codigo: "" })}>
                  <option value="">Selecione</option>
                  {dados.equipes.map((e) => (
                    <option key={e.id} value={e.id}>[{e.sigla}] {e.nome} — capitão: {e.capitao}</option>
                  ))}
                </select>
              </div>
              <div className="gs-campo">
                <label htmlFor="adm-email">E-mail do novo capitão</label>
                <input id="adm-email" type="email" required value={chave.email} onChange={(e) => setChave({ ...chave, email: e.target.value, codigo: "" })} />
              </div>
              <div className="gs-acoes">
                <button type="submit" className="botao-primario" disabled={ocupado}>Gerar chave</button>
              </div>
              {chave.codigo && (
                <div className="gs-campo largo">
                  <label>Código gerado</label>
                  <code className="gs-codigo">{chave.codigo}</code>
                </div>
              )}
            </form>
          </section>

          <section className="gs-painel">
            <h2>Campeonatos</h2>
            <p>Como administrador, você acessa a gestão de qualquer campeonato.</p>
            <ul className="gs-lista">
              {dados.campeonatos.map((c) => (
                <li key={c.id} className="gs-item">
                  <div className="gs-item-info">
                    <strong><Link to={`/campeonatos/${c.id}`}>{c.nome}</Link></strong>
                    <small>
                      {c.status} · {c.equipesInscritas}/{c.limiteEquipes} equipes · organizadores:{" "}
                      {c.organizadores.join(", ") || "nenhum"}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
