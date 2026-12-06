import { Link } from "react-router";
import IconeServico from "../components/IconeServico";

const servicos = [
  {
    titulo: "Torneios Competitivos",
    icone: "trofeu",
    descricao:
      "Encontre competições de League of Legends e consulte as informações de cada campeonato em um só lugar.",
    recursos: [
      "Lista de campeonatos",
      "Detalhes da competição",
      "Situação das inscrições",
      "Limite de equipes",
    ],
    destino: "/campeonatos",
    acao: "Explorar campeonatos",
  },
  {
    titulo: "Análise de Desempenho",
    icone: "grafico",
    descricao:
      "Uma ferramenta planejada para acompanhar sua evolução e ajudar você a entender os pontos fortes do seu jogo.",
    recursos: [
      "Estatísticas individuais",
      "Histórico de evolução",
      "Indicadores de desempenho",
      "Visão geral do jogador",
    ],
    planejado: true,
  },
  {
    titulo: "Coaching Personalizado",
    icone: "controle",
    descricao:
      "Uma proposta de acompanhamento para jogadores que desejam estudar suas partidas e desenvolver novas habilidades.",
    recursos: [
      "Revisão de partidas",
      "Orientações individuais",
      "Plano de evolução",
      "Estudo de campeões",
    ],
    planejado: true,
  },
  {
    titulo: "Transmissões ao Vivo",
    icone: "tv",
    descricao:
      "Um espaço planejado para reunir as transmissões das competições e aproximar a comunidade de cada disputa.",
    recursos: [
      "Partidas ao vivo",
      "Cobertura de torneios",
      "Melhores momentos",
      "Agenda de transmissões",
    ],
    planejado: true,
  },
  {
    titulo: "Suporte a Times",
    icone: "escudo",
    descricao:
      "Forme seu elenco, conheça outras equipes e gerencie candidaturas para construir a próxima etapa do seu time.",
    recursos: [
      "Criação de equipes",
      "Lista de integrantes",
      "Candidaturas de jogadores",
      "Aprovação pelo capitão",
    ],
    destino: "/equipes",
    acao: "Conhecer os times",
  },
  {
    titulo: "Academia ARENA",
    icone: "academia",
    descricao:
      "Uma iniciativa planejada para reunir conteúdos de aprendizado e ajudar jogadores a evoluir de maneira organizada.",
    recursos: [
      "Fundamentos do jogo",
      "Trabalho em equipe",
      "Mentalidade competitiva",
      "Conteúdo educativo",
    ],
    planejado: true,
  },
];

export default function Servicos() {
  return (
    <main className="sc-pagina">
      <header className="sc-introducao">
        <h1>Nossos Serviços</h1>
        <p>
          Ferramentas e oportunidades para jogadores, times e
          organizadores que querem construir sua história no competitivo.
        </p>
      </header>

      <div className="sc-servicos-grade">
        {servicos.map((servico) => (
          <article className="sc-cartao" key={servico.titulo}>
            <span className="sc-icone">
              <IconeServico nome={servico.icone} />
            </span>

            <h2>{servico.titulo}</h2>
            <p>{servico.descricao}</p>

            <ul className="sc-recursos">
              {servico.recursos.map((recurso) => (
                <li key={recurso}>
                  <IconeServico nome="check" />
                  <span>{recurso}</span>
                </li>
              ))}
            </ul>

            {servico.planejado ? (
              <span className="sc-planejado">Planejado</span>
            ) : (
              <Link className="sc-link" to={servico.destino}>
                {servico.acao} <span aria-hidden="true">↗</span>
              </Link>
            )}
          </article>
        ))}
      </div>

      <section className="sc-chamada" aria-labelledby="sc-saiba-mais">
        <h2 id="sc-saiba-mais">Quer saber mais?</h2>
        <p>
          Tem uma dúvida ou sugestão para o ARENA?
          Entre em contato e conte o que você ou seu time precisam.
        </p>

        <Link to="/contato" className="botao-primario sc-botao">
          <IconeServico nome="mensagem" />
          Fale Conosco
        </Link>
      </section>
    </main>
  );
}