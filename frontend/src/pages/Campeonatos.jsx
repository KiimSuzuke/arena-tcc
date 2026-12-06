import { useEffect, useState } from "react";
import CartaoCampeonato from "../components/CartaoCampeonato";
import { listarCampeonatos } from "../services/CampeonatosService";

export default function Campeonatos() {
  const [busca, setBusca] = useState("");
  const [statusSelecionado, setStatusSelecionado] = useState("Todos");

  const [campeonatos, setCampeonatos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function carregarCampeonatos() {
      try {
        const dados = await listarCampeonatos(controller.signal);

        if (!controller.signal.aborted) {
          setCampeonatos(dados);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error(error);
          setErro(
            "Não foi possível carregar os campeonatos. Confira se a API está rodando e atualize a página."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregarCampeonatos();

    return () => controller.abort();
  }, []);

  const campeonatosFiltrados = campeonatos.filter((campeonato) => {
    const correspondeAoNome = campeonato.nome
      .toLowerCase()
      .includes(busca.trim().toLowerCase());

    const correspondeAoStatus =
      statusSelecionado === "Todos" ||
      campeonato.status === statusSelecionado;

    return correspondeAoNome && correspondeAoStatus;
  });

  function limparFiltros() {
    setBusca("");
    setStatusSelecionado("Todos");
  }

  return (
    <div className="aplicacao">

      <main className="conteudo">
        <div className="titulo-pagina">
          <p className="categoria">COMPETIÇÕES</p>
          <h1>Campeonatos</h1>
          <p>Encontre a próxima competição da sua equipe.</p>
        </div>

        <div className="filtros">
          <div className="campo-filtro">
            <label htmlFor="busca">Buscar campeonato</label>

            <input
              id="busca"
              type="search"
              placeholder="Digite o nome do campeonato"
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
            />
          </div>

          <div className="campo-filtro">
            <label htmlFor="status">Situação</label>

            <select
              id="status"
              value={statusSelecionado}
              onChange={(evento) =>
                setStatusSelecionado(evento.target.value)
              }
            >
              <option value="Todos">Todos</option>
              <option value="Inscrições abertas">Inscrições abertas</option>
              <option value="Em andamento">Em andamento</option>
              <option value="Encerrado">Encerrado</option>
            </select>
          </div>

          <button
            type="button"
            className="botao-secundario"
            onClick={limparFiltros}
          >
            Limpar filtros
          </button>
        </div>

                {carregando && (
          <p role="status">Carregando campeonatos...</p>
        )}

        {erro && (
          <p role="alert">{erro}</p>
        )}

        {!carregando && !erro && (
          <>
            <p className="contador" role="status">
              Campeonatos encontrados: {campeonatosFiltrados.length}
            </p>

            <section className="grade" aria-label="Lista de campeonatos">
              {campeonatosFiltrados.map((campeonato) => (
                <CartaoCampeonato
                  key={campeonato.id}
                  campeonato={campeonato}
                />
              ))}
            </section>

            {campeonatosFiltrados.length === 0 && (
              <p className="estado-vazio">
                Nenhum campeonato encontrado. Tente ajustar os filtros.
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}