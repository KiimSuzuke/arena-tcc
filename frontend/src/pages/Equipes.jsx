import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listarEquipes } from "../services/EquipesService";
import { useConta } from "../context/ContaContext";

export default function Equipes() {
  const { usuario, carregando: verificandoSessao } = useConta();

  const [equipes, setEquipes] = useState([]);
  const [busca, setBusca] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function carregarEquipes() {
      setCarregando(true);
      setErro("");

      try {
        const dados = await listarEquipes(controller.signal);

        if (!controller.signal.aborted) {
          setEquipes(dados);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setErro(
            error instanceof TypeError
              ? "Não foi possível conectar à API. Confira se o backend está rodando."
              : error.message
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregarEquipes();

    return () => controller.abort();
  }, [tentativa]);

  const termo = busca.trim().toLocaleLowerCase("pt-BR");

  const equipesFiltradas = equipes.filter((equipe) => {
    return (
      equipe.nome.toLocaleLowerCase("pt-BR").includes(termo) ||
      equipe.sigla.toLocaleLowerCase("pt-BR").includes(termo)
    );
  });

  return (
    <main className="conteudo pagina-equipes">
      <div className="equipes-cabecalho">
        <div className="titulo-pagina">
          <p className="categoria">COMUNIDADE ARENA</p>
          <h1>Times</h1>
          <p>Conheça as equipes cadastradas na plataforma.</p>
        </div>

        {!verificandoSessao && (
          <Link
            to={usuario ? "/equipes/nova" : "/login"}
            className="botao-primario"
          >
            {usuario ? "Criar time" : "Entrar para criar um time"}
          </Link>
        )}
      </div>

      <div className="filtros">
        <div className="campo-filtro">
          <label htmlFor="busca-equipes">Buscar time</label>

          <input
            id="busca-equipes"
            type="search"
            placeholder="Digite o nome ou a sigla"
            value={busca}
            onChange={(evento) => setBusca(evento.target.value)}
          />
        </div>

        <button
          type="button"
          className="botao-secundario"
          onClick={() => setBusca("")}
        >
          Limpar busca
        </button>
      </div>

      {carregando && (
        <p role="status">Carregando times...</p>
      )}

      {erro && (
        <div className="equipes-erro">
          <p className="mensagem-erro" role="alert">
            {erro}
          </p>

          <button
            type="button"
            className="botao-secundario"
            onClick={() => setTentativa((valor) => valor + 1)}
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!carregando && !erro && (
        <>
          <p className="contador" role="status">
            Times encontrados: {equipesFiltradas.length}
          </p>

          {equipesFiltradas.length > 0 ? (
            <section className="grade" aria-label="Lista de times">
              {equipesFiltradas.map((equipe) => (
                <article className="cartao-time" key={equipe.id}>
                  <div className="time-identidade">
                    <span className="equipe-sigla">
                      {equipe.sigla}
                    </span>

                    {usuario?.id === equipe.capitaoId && (
                      <span className="time-selo">
                        Você é capitão
                      </span>
                    )}
                  </div>

                  <h2>{equipe.nome}</h2>

                  <dl className="time-informacoes">
                    <div>
                      <dt>Capitão</dt>
                      <dd>{equipe.capitaoNome}</dd>
                    </div>

                    <div>
                      <dt>Integrantes</dt>
                      <dd>{equipe.quantidadeIntegrantes}</dd>
                    </div>
                  </dl>
                <Link
                    to={"/equipes/" + equipe.id}
                    className="botao-secundario time-link-detalhes"
                    aria-label={"Ver detalhes de " + equipe.nome}
                    >
                    Ver time
                </Link>
                </article>
              ))}
            </section>
          ) : (
            <p className="estado-vazio">
              {equipes.length === 0
                ? "Ainda não há times cadastrados."
                : "Nenhum time corresponde à sua busca."}
            </p>
          )}
        </>
      )}
    </main>
  );
}