import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { IconeArena } from "../components/IdentidadeArena";

const recursos = [
  {
    icone: "trofeu",
    titulo: "Torneios Organizados",
    texto:
      "Um lugar para cadastrar competições, consultar informações e acompanhar a situação das inscrições.",
    planejado: false,
  },
  {
    icone: "painel",
    titulo: "Análise de Dados",
    texto:
      "Estatísticas individuais e coletivas para ajudar jogadores e equipes a entender seu desempenho.",
    planejado: true,
  },
  {
    icone: "tv",
    titulo: "Transmissões ao Vivo",
    texto:
      "Um espaço para reunir transmissões e aproximar a comunidade das disputas de cada campeonato.",
    planejado: true,
  },
  {
    icone: "grupo",
    titulo: "Comunidade Ativa",
    texto:
      "Jogadores podem criar equipes, conhecer outros times e enviar candidaturas para fazer parte de um elenco.",
    planejado: false,
  },
];

export function CardsServicos() {
  return (
    <div className="ar-servicos-grade">
      {recursos.map((recurso) => (
        <article className="ar-servico" key={recurso.titulo}>
          <IconeArena nome={recurso.icone} width="32" height="32" />
          <h3>{recurso.titulo}</h3>
          <p>{recurso.texto}</p>

          {recurso.planejado && (
            <span className="ar-planejado">Planejado</span>
          )}
        </article>
      ))}
    </div>
  );
}

export default function TimeArena() {
  const paginaRef = useRef(null);

  useEffect(() => {
    const elementos = paginaRef.current?.querySelectorAll(
      "[data-ar-revelar]"
    );

    if (
      !elementos ||
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((entrada) => {
          if (entrada.isIntersecting) {
            entrada.target.classList.remove("ar-aguardando");
            observer.unobserve(entrada.target);
          }
        });
      },
      { threshold: 0.08 }
    );

    elementos.forEach((elemento) => {
      elemento.classList.add("ar-aguardando");
      observer.observe(elemento);
    });

    return () => {
      observer.disconnect();
      elementos.forEach((elemento) => {
        elemento.classList.remove("ar-aguardando");
      });
    };
  }, []);

  return (
    <main className="ar-time ar-estrelado" ref={paginaRef}>
      <section className="ar-apresentacao" data-ar-revelar>
        <h1 className="ar-titulo">Sobre o ARENA</h1>

        <div className="ar-texto-sobre">
          <p>
            O ARENA está sendo desenvolvido para aproximar jogadores,
            equipes e organizadores de campeonatos de League of Legends.
            Nosso objetivo é tornar mais simples encontrar pessoas para
            jogar e descobrir novas competições.
          </p>

          <p>
            Acreditamos que o competitivo começa com uma oportunidade:
            conhecer um time, formar um elenco ou organizar a primeira
            disputa. Por isso, reunimos essas possibilidades em uma
            plataforma acessível e organizada.
          </p>

          <p>
            Este é um projeto em evolução. Cada etapa amplia as ferramentas
            disponíveis para a comunidade, mantendo o foco em uma
            experiência clara para jogadores e capitães.
          </p>
        </div>
      </section>

      <section className="ar-servicos-secao" data-ar-revelar>
        <h2 className="ar-titulo">O Que Fazemos</h2>
        <CardsServicos />
      </section>

      <section className="ar-trajetoria-secao" data-ar-revelar>
        <h2 className="ar-titulo">Nossa Trajetória</h2>

        <ol className="ar-trajetoria">
          <li>
            <span className="ar-marco">01</span>
            <div>
              <h3>O Início</h3>
              <p>
                A proposta do ARENA: reunir informações de campeonatos
                e facilitar o acesso ao cenário competitivo.
              </p>
            </div>
          </li>

          <li>
            <span className="ar-marco">02</span>
            <div>
              <h3>Jogadores e Equipes</h3>
              <p>
                Cadastro de contas, perfis personalizados, criação
                de times e candidaturas com aprovação do capitão.
              </p>
            </div>
          </li>

          <li>
            <span className="ar-marco">03</span>
            <div>
              <h3>Os Próximos Passos</h3>
              <p>
                Expandir a gestão das competições e desenvolver novos
                recursos de acompanhamento e estatísticas.
              </p>
            </div>
          </li>
        </ol>

        <Link to="/equipes" className="botao-secundario ar-link-equipes">
          Conheça as equipes do ARENA
        </Link>
      </section>
    </main>
  );
}