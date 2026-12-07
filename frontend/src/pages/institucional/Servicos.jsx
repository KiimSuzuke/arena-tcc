import { Link } from "react-router";
import IconeServico from "../../components/ui/IconeServico";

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
      "Acompanhe sua evolução partida a partida e entenda os pontos fortes do seu jogo com dados reais dos campeonatos.",
    recursos: [
      "KDA, vitórias e tendência",
      "Desempenho por campeão",
      "Comparação com a média da posição",
      "Meta de picks e bans dos Drafts",
    ],
    destino: "/analise",
    acao: "Ver minha análise",
  },
  {
    titulo: "Coaching Personalizado",
    icone: "controle",
    descricao:
      "Coaching de Mid Lane com foco em Katarina: guias de confronto contra cada campeão e sessões individuais com o coach.",
    recursos: [
      "Guias de matchup",
      "Revisão de partidas",
      "Plano de evolução",
      "Agendamento online",
    ],
    destino: "/coach",
    acao: "Conhecer o coach",
  },
  {
    titulo: "Transmissões ao Vivo",
    icone: "tv",
    descricao:
      "As transmissões das competições e as lives do coach reunidas no ARENA, com agenda e reprises.",
    recursos: [
      "Partidas ao vivo",
      "Cobertura de torneios",
      "Melhores momentos",
      "Agenda de transmissões",
    ],
    destino: "/transmissoes",
    acao: "Assistir",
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
      "Cursos gratuitos para evoluir de maneira organizada, com aulas curtas e progresso salvo na sua conta.",
    recursos: [
      "Fundamentos do jogo",
      "Mid Lane essencial",
      "Mentalidade competitiva",
      "Progresso por aula",
    ],
    destino: "/academia",
    acao: "Começar a estudar",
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