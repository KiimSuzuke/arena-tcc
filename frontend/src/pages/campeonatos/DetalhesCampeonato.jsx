import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { buscarCampeonato } from "../../services/CampeonatosService";
import GestaoCampeonato from "../../components/campeonatos/GestaoCampeonato";
import Chaveamento from "../../components/campeonatos/Chaveamento";
import Compartilhar from "../../components/ui/Compartilhar";
import { TorneioTft } from "../tft/TorneiosTft";

export default function DetalhesCampeonato() {
    const { id } = useParams();

    const [campeonato, setCampeonato] = useState(null);
    const [carregando, setCarregando] = useState(true);
    const [erro, setErro] = useState("");
    const [versao, setVersao] = useState(0);

    useEffect(() => {
        const controller = new AbortController();;

        async function carregarCampeonato() {
            // Mantém os dados na tela durante as atualizações da gestão.

        try{
            const dados = await buscarCampeonato(
                id,
                controller.signal
            );
            if(!controller.signal.aborted) {
                setErro("");
                setCampeonato(dados);
            }
        } catch (error) {
            if (!controller.signal.aborted) {
                setErro(
                    error instanceof TypeError
                    ? "Não foi possível conectar à API"
                    : error.message
                );
            }
        } finally {
            if (!controller.signal.aborted) {
                setCarregando(false);
            }
        }
    } 

    carregarCampeonato();
    return () => controller.abort();
}, [id, versao]);

return (
    <main className="conteudo pagina-detalhes">
          <Link
            to="/campeonatos"
            className="botao-secundario botao-voltar"
          >
            ← Voltar aos campeonatos
          </Link>
        {
        carregando && (
                <p role="status">Carregando campeonato...</p>
            )}
        {erro && (
            <p className="mensagem-erro" role="alert">
                {erro}
            </p>
        )}
        {!carregando && !erro && campeonato && campeonato.jogo === "Teamfight Tactics" && (
        <>
          <div className="titulo-pagina">
            <p className="categoria">{campeonato.jogo}</p>
            <h1>{campeonato.nome}</h1>
            <p>{campeonato.status}</p>
            <Compartilhar titulo={campeonato.nome} texto={`${campeonato.nome} — torneio de TFT no ARENA`} />
          </div>

          <div className="gs-acoes" style={{ marginBottom: 20 }}>
            <Link to={`/torneios/tft/classificacao?torneio=${campeonato.id}`} className="botao-secundario">
              Torneios e ranking de TFT
            </Link>
            <Link to="/tft/montador" className="botao-secundario">Montador de composições</Link>
          </div>

          <TorneioTft campeonatoId={campeonato.id} versao={versao} />

          <GestaoCampeonato
            campeonatoId={campeonato.id}
            jogo="tft"
            onAlterado={() => setVersao((valor) => valor + 1)}
          />
        </>
      )}
        {!carregando && !erro && campeonato && campeonato.jogo !== "Teamfight Tactics" && (
        <>
          <div className="titulo-pagina">
            <p className="categoria">{campeonato.jogo}</p>
            <h1>{campeonato.nome}</h1>
            <p>{campeonato.status}</p>
            <Compartilhar titulo={campeonato.nome} texto={`${campeonato.nome} no ARENA`} />
          </div>

          <section
            className="painel-detalhes"
            aria-labelledby="titulo-informacoes"
          >
            <h2 id="titulo-informacoes">
              Informações do campeonato
            </h2>

            <dl className="dados-campeonato">
              <div>
                <dt>Jogo</dt>
                <dd>{campeonato.jogo}</dd>
              </div>

              <div>
                <dt>Situação</dt>
                <dd>{campeonato.status}</dd>
              </div>

              <div>
                <dt>Equipes inscritas</dt>
                <dd>{campeonato.equipesInscritas}</dd>
              </div>

              <div>
                <dt>Limite de equipes</dt>
                <dd>{campeonato.limiteEquipes}</dd>
              </div>
            </dl>

            <div className="gs-acoes" style={{ marginTop: 20 }}>
              <Link to="/torneios/lol/classificacao" className="botao-secundario">
                Confrontos e classificação
              </Link>
              <Link to={`/drafts?campeonatoId=${campeonato.id}`} className="botao-secundario">
                Drafts
              </Link>
            </div>
          </section>

          <Chaveamento campeonatoId={campeonato.id} versao={versao} />

          <GestaoCampeonato
            campeonatoId={campeonato.id}
            onAlterado={() => setVersao((valor) => valor + 1)}
          />
        </>
      )}
    </main>
  );
}
