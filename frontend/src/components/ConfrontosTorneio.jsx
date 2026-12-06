import { useId, useRef, useState } from "react";
import { Link } from "react-router";
import {
  criarConfronto,
  registrarResultado,
} from "../services/ConfrontosService";
import "./ConfrontosTorneio.css";

const camposIniciais = {
  rodada: "1",
  equipeAId: "",
  equipeBId: "",
  inicioEm: "",
  formatoSerie: "MD1",
};

function obterMensagem(error) {
  if (error instanceof TypeError) {
    return (
      "Não foi possível confirmar a operação. " +
      "Confira a conexão e atualize os confrontos antes de tentar novamente."
    );
  }

  return error instanceof Error
    ? error.message
    : "Não foi possível concluir a operação.";
}

function formatarData(valor) {
  if (!valor) return "Horário não informado";

  const data = new Date(valor);

  if (Number.isNaN(data.getTime())) {
    return "Horário inválido";
  }

  return data.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export default function ConfrontosTorneio({
  campeonatoId,
  equipes = [],
  partidas = [],
  podeGerenciar = false,
  onSalvo,
}) {
  const prefixo = useId();
  const envioEmAndamento = useRef(false);

  const [campos, setCampos] = useState(camposIniciais);
  const [operacao, setOperacao] = useState("");
  const [erro, setErro] = useState("");

  const ocupado = operacao !== "";

  function atualizar(evento) {
    const { name, value } = evento.target;

    setCampos((atuais) => ({
      ...atuais,
      [name]: value,
    }));
  }

  async function cadastrar(evento) {
    evento.preventDefault();

    if (envioEmAndamento.current || !podeGerenciar) {
      return;
    }

    setErro("");

    const rodada = Number(campos.rodada);
    const equipeAId = Number(campos.equipeAId);
    const equipeBId = Number(campos.equipeBId);
    const inicio = new Date(campos.inicioEm);

    if (!Number.isInteger(rodada) || rodada <= 0) {
      setErro("Informe uma rodada inteira maior que zero.");
      return;
    }

    if (
      !Number.isInteger(equipeAId) ||
      !Number.isInteger(equipeBId) ||
      equipeAId <= 0 ||
      equipeBId <= 0 ||
      equipeAId === equipeBId
    ) {
      setErro("Selecione duas equipes diferentes.");
      return;
    }

    if (Number.isNaN(inicio.getTime())) {
      setErro("Informe a data e o horário da partida.");
      return;
    }

    envioEmAndamento.current = true;
    setOperacao("cadastro");

    try {
      await criarConfronto(campeonatoId, {
        rodada,
        equipeAId,
        equipeBId,
        inicioEm: inicio.toISOString(),
        formatoSerie: campos.formatoSerie,
      });

      setCampos(camposIniciais);
      onSalvo("Partida cadastrada com sucesso.");
    } catch (error) {
      setErro(obterMensagem(error));
    } finally {
      envioEmAndamento.current = false;
      setOperacao("");
    }
  }

  async function finalizar(partida, vencedora) {
    if (envioEmAndamento.current || !podeGerenciar) {
      return;
    }

    const confirmado = window.confirm(
      `Confirmar ${vencedora.nome} como vencedora de ` +
        `${partida.equipeA.nome} x ${partida.equipeB.nome}?\n\n` +
        "A partida será finalizada. Esta tela ainda não permite corrigir o resultado."
    );

    if (!confirmado) return;

    envioEmAndamento.current = true;
    setOperacao(`resultado-${partida.id}`);
    setErro("");

    try {
      await registrarResultado(
        campeonatoId,
        partida.id,
        vencedora.id
      );

      onSalvo(
        "Resultado registrado. A classificação será recarregada."
      );
    } catch (error) {
      setErro(obterMensagem(error));
    } finally {
      envioEmAndamento.current = false;
      setOperacao("");
    }
  }

  return (
    <section className="cf-painel" aria-label="Confrontos">
      <header className="cf-cabecalho">
        <div>
          <h4>Confrontos</h4>
          <p>
            Confira as partidas e os resultados do campeonato.
          </p>
        </div>

        <span className="arena-liga-etiqueta">
          {partidas.length}{" "}
          {partidas.length === 1 ? "partida" : "partidas"}
        </span>
      </header>

      {erro && (
        <div
          className="arena-liga-aviso erro"
          role="alert"
        >
          {erro}
        </div>
      )}

      {!podeGerenciar && (
        <p className="arena-liga-observacao">
          Consulta pública. Para cadastrar partidas e resultados,
          entre com uma conta autorizada como organizadora deste
          campeonato e clique em Atualizar.
        </p>
      )}

      {podeGerenciar && (
        <form
          className="cf-formulario"
          onSubmit={cadastrar}
          aria-busy={operacao === "cadastro"}
        >
          <h4>Cadastrar partida</h4>

          {equipes.length < 2 ? (
            <p>
              É necessário ter pelo menos duas equipes inscritas
              neste campeonato.
            </p>
          ) : (
            <>
              <fieldset disabled={ocupado}>
                <legend className="arena-liga-sr">
                  Dados da nova partida
                </legend>

                <div className="cf-campo">
                  <label htmlFor={`${prefixo}-rodada`}>
                    Rodada
                  </label>

                  <input
                    id={`${prefixo}-rodada`}
                    name="rodada"
                    type="number"
                    min="1"
                    step="1"
                    value={campos.rodada}
                    onChange={atualizar}
                    required
                  />
                </div>

                <div className="cf-campo">
                  <label htmlFor={`${prefixo}-inicio`}>
                    Data e horário
                  </label>

                  <input
                    id={`${prefixo}-inicio`}
                    name="inicioEm"
                    type="datetime-local"
                    value={campos.inicioEm}
                    onChange={atualizar}
                    required
                  />
                </div>

                <div className="cf-campo">
                  <label htmlFor={`${prefixo}-formato`}>
                    Formato da série
                  </label>

                  <select
                    id={`${prefixo}-formato`}
                    name="formatoSerie"
                    value={campos.formatoSerie}
                    onChange={atualizar}
                  >
                    <option value="MD1">Melhor de 1 (MD1)</option>
                    <option value="MD3">Melhor de 3 (MD3)</option>
                    <option value="MD5">Melhor de 5 (MD5)</option>
                  </select>
                </div>

                <div className="cf-campo">
                  <label htmlFor={`${prefixo}-equipe-a`}>
                    Primeira equipe
                  </label>

                  <select
                    id={`${prefixo}-equipe-a`}
                    name="equipeAId"
                    value={campos.equipeAId}
                    onChange={atualizar}
                    required
                  >
                    <option value="">
                      Selecione uma equipe
                    </option>

                    {equipes.map((equipe) => (
                      <option
                        key={equipe.equipeId}
                        value={equipe.equipeId}
                        disabled={
                          String(equipe.equipeId) ===
                          campos.equipeBId
                        }
                      >
                        {equipe.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="cf-campo">
                  <label htmlFor={`${prefixo}-equipe-b`}>
                    Segunda equipe
                  </label>

                  <select
                    id={`${prefixo}-equipe-b`}
                    name="equipeBId"
                    value={campos.equipeBId}
                    onChange={atualizar}
                    required
                  >
                    <option value="">
                      Selecione uma equipe
                    </option>

                    {equipes.map((equipe) => (
                      <option
                        key={equipe.equipeId}
                        value={equipe.equipeId}
                        disabled={
                          String(equipe.equipeId) ===
                          campos.equipeAId
                        }
                      >
                        {equipe.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </fieldset>

              <p className="arena-liga-observacao">
                Informe o horário local do seu computador.
              </p>

              <button
                type="submit"
                className="arena-liga-botao"
                disabled={ocupado}
              >
                {operacao === "cadastro"
                  ? "Cadastrando..."
                  : "Cadastrar partida"}
              </button>
            </>
          )}
        </form>
      )}

      {partidas.length === 0 ? (
        <div className="arena-liga-aviso">
          Nenhuma partida cadastrada neste campeonato.
        </div>
      ) : (
        <div className="cf-lista">
          {partidas.map((partida) => {
            const finalizada =
              partida.status === "finalizada";

            const salvando =
              operacao === `resultado-${partida.id}`;

            const equipesDaPartida = [
              partida.equipeA,
              partida.equipeB,
            ];

            const vencedora = equipesDaPartida.find(
              (equipe) => equipe.id === partida.vencedoraId
            );

            return (
              <article
                className="cf-partida"
                key={partida.id}
                aria-busy={salvando}
              >
                <header className="cf-partida-topo">
                  <span>
                    Rodada {partida.rodada}
                    {partida.formatoSerie && partida.formatoSerie !== "MD1"
                      ? ` · ${partida.formatoSerie} (${partida.placar.equipeA}–${partida.placar.equipeB})`
                      : ""}
                  </span>

                  <span
                    className="cf-status"
                    data-finalizada={finalizada}
                  >
                    {finalizada ? "Finalizada" : "Agendada"}
                  </span>
                </header>

                <p className="cf-data">
                  {formatarData(partida.inicioEm)}
                </p>

                <div className="cf-equipes">
                  <strong>{partida.equipeA.nome}</strong>

                  <span aria-label="contra">×</span>

                  <strong>{partida.equipeB.nome}</strong>
                </div>

                {finalizada ? (
                  <p className="cf-vencedora">
                    Vencedora:{" "}
                    {vencedora?.nome || "Não informada"}
                  </p>
                ) : podeGerenciar && (partida.formatoSerie ?? "MD1") === "MD1" ? (
                  <div className="cf-acoes">
                    <p>Registrar vencedora:</p>

                    {equipesDaPartida.map((equipe) => (
                      <button
                        key={equipe.id}
                        type="button"
                        className="arena-liga-botao"
                        disabled={ocupado}
                        onClick={() =>
                          finalizar(partida, equipe)
                        }
                      >
                        {salvando
                          ? "Salvando..."
                          : equipe.nome}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="arena-liga-observacao">
                    {podeGerenciar
                      ? "Registre o resultado de cada jogo na página da partida."
                      : "Aguardando resultado."}
                  </p>
                )}

                <Link
                  className="arena-liga-botao cf-link-partida"
                  to={`/campeonatos/${campeonatoId}/partidas/${partida.id}`}
                >
                  Jogos e Draft
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}