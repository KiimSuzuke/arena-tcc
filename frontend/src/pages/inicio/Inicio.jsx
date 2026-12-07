import { useEffect, useState } from "react";
import { API_URL } from "../../services/api";
import { Link } from "react-router";
import { useConta } from "../../context/ContaContext";
import InicioAoVivo from "../../components/inicio/InicioAoVivo";
import InicioNovidades from "../../components/inicio/InicioNovidades";
import SobreArenaInicio from "../../components/inicio/SobreArenaInicio";
import EquipeArena from "../../components/equipes/EquipeArena";

export default function Inicio() {
  const { usuario, carregando: carregandoConta } = useConta();

  const [campeonatos, setCampeonatos] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function carregar() {
      setCarregando(true);
      setErro("");

      try {
        const resposta = await fetch(
          `${API_URL}/campeonatos`,
          {
            signal: controller.signal,
            cache: "no-store",
          }
        );

        if (!resposta.ok) {
          throw new Error(
            "Não foi possível carregar os campeonatos."
          );
        }

        const dados = await resposta.json();

        if (!Array.isArray(dados)) {
          throw new Error(
            "A API retornou uma resposta inesperada."
          );
        }

        if (!controller.signal.aborted) {
          setCampeonatos(dados);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setErro(
            error instanceof TypeError
              ? "Não foi possível conectar ao servidor de campeonatos."
              : error.message
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setCarregando(false);
        }
      }
    }

    carregar();

    return () => controller.abort();
  }, [tentativa]);

  const campeonatosRecentes = [...campeonatos]
    .sort((a, b) => b.id - a.id)
    .slice(0, 3);

  return (
    <main className="arena-home">
      {/* Apresentação */}
      <section
        className="arena-hero"
        aria-labelledby="arena-titulo"
      >
        <div className="arena-container arena-hero-conteudo">
          <span className="arena-etiqueta">
            <span aria-hidden="true" />
            LEAGUE OF LEGENDS • COMPETITIVO
          </span>

          <p className="arena-sobretitulo">
            SEU PRÓXIMO NÍVEL COMEÇA AQUI
          </p>

          <h1 id="arena-titulo">
            ENTRE NA
            <br />
            <span>ARENA.</span>
          </h1>

          <p className="arena-resumo">
            Encontre seu time. Descubra sua próxima competição.
            Escreva sua história no competitivo.
          </p>

          <div className="arena-botoes">
            <Link
              to="/campeonatos"
              className="botao-primario"
            >
              Explorar campeonatos
              <span aria-hidden="true">↗</span>
            </Link>

            <Link
              to="/equipes"
              className="botao-secundario"
            >
              Encontrar meu time
            </Link>
          </div>

          <a href="#sobre-arena" className="arena-conhecer">
            Conhecer o ARENA
            <span aria-hidden="true">↓</span>
          </a>
        </div>

        <div className="arena-faixa">
          <div className="arena-container arena-faixa-conteudo">
            <span>UMA PLATAFORMA. NOVAS DISPUTAS.</span>

            <span>
              JOGADORES <b>·</b> TIMES <b>·</b> CAMPEONATOS
            </span>
          </div>
        </div>
      </section>

      {/* Transmissão ao vivo e últimas do blog */}
      <InicioNovidades />

      {/* Contadores e destaques da temporada */}
      <InicioAoVivo />

      {/* Campeonatos recentes */}
      <section
        className="arena-container arena-secao"
        aria-labelledby="arena-campeonatos-titulo"
      >
        <div className="arena-titulo-secao">
          <div>
            <p className="arena-sobretitulo">
              ESCOLHA SEU PRÓXIMO DESAFIO
            </p>

            <h2 id="arena-campeonatos-titulo">
              Campeonatos recentes
            </h2>
          </div>

          <Link to="/campeonatos" className="arena-link">
            Ver todos
            <span aria-hidden="true">↗</span>
          </Link>
        </div>

        {carregando ? (
          <p className="arena-estado" role="status">
            Carregando campeonatos...
          </p>
        ) : erro ? (
          <div className="arena-estado">
            <p role="alert">{erro}</p>

            <button
              type="button"
              className="botao-secundario"
              onClick={() =>
                setTentativa((valor) => valor + 1)
              }
            >
              Tentar novamente
            </button>
          </div>
        ) : campeonatosRecentes.length === 0 ? (
          <p className="arena-estado">
            Ainda não há campeonatos cadastrados.
          </p>
        ) : (
          <div className="arena-campeonatos">
            {campeonatosRecentes.map((campeonato) => (
              <article
                className="arena-campeonato"
                key={campeonato.id}
              >
                <div className="arena-campeonato-capa">
                  <span className="arena-status">
                    {campeonato.status}
                  </span>

                  <svg
                    width="72"
                    height="72"
                    viewBox="0 0 64 64"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d="M21 10h22v15c0 9-5 15-11 15s-11-6-11-15V10Z" />
                    <path d="M21 15H12v7c0 8 5 12 12 12M43 15h9v7c0 8-5 12-12 12M32 40v12M23 54h18" />
                  </svg>

                  <span className="arena-capa-legenda">
                    COMPITA. EVOLUA. CONQUISTE.
                  </span>
                </div>

                <div className="arena-campeonato-corpo">
                  <p className="arena-jogo">
                    {campeonato.jogo}
                  </p>

                  <h3>{campeonato.nome}</h3>

                  <div className="arena-vagas">
                    <span>Equipes inscritas</span>

                    <strong>
                      {campeonato.equipesInscritas}
                      {" / "}
                      {campeonato.limiteEquipes}
                    </strong>
                  </div>

                  <Link
                    to={`/campeonatos/${campeonato.id}`}
                    className="botao-secundario"
                    aria-label={`Ver campeonato ${campeonato.nome}`}
                  >
                    Ver campeonato
                    <span aria-hidden="true">↗</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Sobre o ARENA e botão para a página Time */}
      <SobreArenaInicio />

      {/* Como começar */}
      <section
        className="arena-container arena-secao"
        aria-labelledby="arena-passos-titulo"
      >
        <div className="arena-titulo-secao">
          <div>
            <p className="arena-sobretitulo">
              DO PRIMEIRO ACESSO AO SEU TIME
            </p>

            <h2 id="arena-passos-titulo">Como começar</h2>
          </div>
        </div>

        <div className="arena-passos">
          <article>
            <span className="arena-passo-numero">01</span>

            <h3>Crie seu perfil</h3>

            <p>
              Cadastre sua conta e personalize seu perfil
              com uma foto.
            </p>
          </article>

          <article>
            <span className="arena-passo-numero">02</span>

            <h3>Encontre sua equipe</h3>

            <p>
              Crie seu time ou envie uma candidatura para
              um dos times da plataforma.
            </p>
          </article>

          <article>
            <span className="arena-passo-numero">03</span>

            <h3>Explore as competições</h3>

            <p>
              Confira os campeonatos, a situação das inscrições
              e as informações de cada disputa.
            </p>
          </article>
        </div>

        <div className="arena-convite">
          <div>
            <p className="arena-sobretitulo">
              O PRÓXIMO PASSO É SEU
            </p>

            <h2>Seu time. Sua história.</h2>

            <p>Encontre quem vai jogar ao seu lado.</p>
          </div>

          <Link
            to={
              usuario || carregandoConta
                ? "/equipes"
                : "/cadastro"
            }
            className="botao-primario"
          >
            {usuario || carregandoConta
              ? "Explorar times"
              : "Criar minha conta"}

            <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </section>

      {/* Quem Faz Acontecer — avatares dos campeões */}
      <EquipeArena />
    </main>
  );
}