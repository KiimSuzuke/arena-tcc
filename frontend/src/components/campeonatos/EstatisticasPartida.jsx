import { useEffect, useId, useRef, useState } from "react";
import { carregarCampeoes } from "../../services/CampeoesService";
import {
  consultarEstatisticas,
  salvarEstatistica,
} from "../../services/EstatisticasService";
import "./EstatisticasPartida.css";

const vazio = {
  equipeId: "",
  usuarioId: "",
  campeaoId: "",
  lane: "",
  abates: "",
  mortes: "",
  assistencias: "",
  dano: "",
  farm: "",
  visao: "",
  objetivos: "",
  versao: 0,
};

// Campos opcionais que melhoram o Score (dano, farm, visão e objetivos).
const EXTRAS = [
  ["dano", "Dano a campeões", 500000],
  ["farm", "Farm (CS)", 3000],
  ["visao", "Placar de visão", 1000],
  ["objetivos", "Objetivos (participações)", 100],
];

const opcional = (valor) => (valor === "" || valor === null || valor === undefined ? null : Number(valor));

export default function EstatisticasPartida({
  campeonatoId,
  partida,
}) {
  const prefixo = useId();
  const trava = useRef(false);

  const [dados, setDados] = useState(null);
  const [campeoes, setCampeoes] = useState({});
  const [campos, setCampos] = useState(vazio);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let ativo = true;

    Promise.all([
      consultarEstatisticas(
        campeonatoId,
        partida.id,
        controller.signal
      ),
      carregarCampeoes(),
    ])
      .then(([resultado, catalogo]) => {
        if (!ativo) return;
        setDados(resultado);
        setCampeoes(catalogo);
      })
      .catch((error) => {
        if (ativo) {
          setErro(error.message || "Não foi possível carregar.");
        }
      })
      .finally(() => {
        if (ativo) setCarregando(false);
      });

    return () => {
      ativo = false;
      controller.abort();
    };
  }, [campeonatoId, partida.id, tentativa]);

  const equipes = [partida.equipeA, partida.equipeB];

  const jogadores = (dados?.jogadores || []).filter(
    (jogador) =>
      String(jogador.equipeId) === campos.equipeId &&
      !dados.registros.some(
        (registro) =>
          registro.usuarioId === jogador.usuarioId &&
          registro.equipeId !== jogador.equipeId
      )
  );

  const listaCampeoes = Object.values(campeoes).sort((a, b) =>
    a.nome.localeCompare(b.nome, "pt-BR")
  );

  function preencherRegistro(registro) {
    setCampos({
      equipeId: String(registro.equipeId),
      usuarioId: String(registro.usuarioId),
      campeaoId: registro.campeaoId,
      lane: registro.lane,
      abates: String(registro.abates),
      mortes: String(registro.mortes),
      assistencias: String(registro.assistencias),
      dano: registro.dano ?? "",
      farm: registro.farm ?? "",
      visao: registro.visao ?? "",
      objetivos: registro.objetivos ?? "",
      versao: registro.versao,
    });

    setErro("");
    setMensagem("");
  }

  function selecionarJogador(evento) {
    const usuarioId = evento.target.value;

    const existente = dados.registros.find(
      (registro) => String(registro.usuarioId) === usuarioId
    );

    if (existente) {
      preencherRegistro(existente);
      return;
    }

    // Sem registro ainda: sugere o campeão e a lane escolhidos no Draft.
    const sugestao = (dados.sugestoes || []).find(
      (item) => String(item.usuarioId) === usuarioId
    );

    setCampos((atuais) => ({
      ...vazio,
      equipeId: sugestao ? String(sugestao.equipeId) : atuais.equipeId,
      usuarioId,
      campeaoId: sugestao?.campeaoId ?? "",
      lane: sugestao?.lane ?? "",
    }));

    setMensagem(
      sugestao
        ? `Campeão e lane preenchidos pelo Draft do jogo ${sugestao.jogo}. Confira antes de salvar.`
        : ""
    );
  }

  function atualizar(evento) {
    const { name, value } = evento.target;

    setCampos((atuais) => ({
      ...atuais,
      [name]: value,
    }));
  }

  async function salvar(evento) {
    evento.preventDefault();

    if (trava.current) return;

    setErro("");
    setMensagem("");

    const numeros = [
      campos.abates,
      campos.mortes,
      campos.assistencias,
    ];

    if (
      !campos.usuarioId ||
      !campos.equipeId ||
      !campeoes[campos.campeaoId] ||
      !["TOP", "JGL", "MID", "AD", "SUP"].includes(campos.lane) ||
      numeros.some(
        (valor) =>
          valor === "" ||
          !Number.isInteger(Number(valor)) ||
          Number(valor) < 0 ||
          Number(valor) > 1000
      )
    ) {
      setErro("Preencha todos os campos com os dados reais da partida.");
      return;
    }

    trava.current = true;
    setSalvando(true);

    try {
      const resultado = await salvarEstatistica(
        campeonatoId,
        partida.id,
        {
          usuarioId: Number(campos.usuarioId),
          equipeId: Number(campos.equipeId),
          campeaoId: campos.campeaoId,
          lane: campos.lane,
          abates: Number(campos.abates),
          mortes: Number(campos.mortes),
          assistencias: Number(campos.assistencias),
          dano: opcional(campos.dano),
          farm: opcional(campos.farm),
          visao: opcional(campos.visao),
          objetivos: opcional(campos.objetivos),
          versao: campos.versao,
        }
      );

      const jogador = dados.jogadores.find(
        (item) => item.usuarioId === Number(campos.usuarioId)
      );

      const registro = {
        usuarioId: Number(campos.usuarioId),
        equipeId: Number(campos.equipeId),
        nome: jogador?.nome || "Jogador",
        campeaoId: campos.campeaoId,
        lane: campos.lane,
        abates: Number(campos.abates),
        mortes: Number(campos.mortes),
        assistencias: Number(campos.assistencias),
        dano: opcional(campos.dano),
        farm: opcional(campos.farm),
        visao: opcional(campos.visao),
        objetivos: opcional(campos.objetivos),
        versao: resultado.versao,
      };

      setDados((atuais) => ({
        ...atuais,
        registros: [
          ...atuais.registros.filter(
            (item) => item.usuarioId !== registro.usuarioId
          ),
          registro,
        ],
      }));

      setCampos({
        ...vazio,
        equipeId: campos.equipeId,
      });

      setMensagem(
        "Estatísticas salvas. Você pode lançar o próximo jogador."
      );
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível confirmar o salvamento. Recarregue as estatísticas antes de tentar novamente."
          : error.message
      );
    } finally {
      trava.current = false;
      setSalvando(false);
    }
  }

  const campeaoSelecionado = campeoes[campos.campeaoId];

  return (
    <section className="ep-painel">
      <header className="ep-topo">
        <div>
          <h4>Estatísticas dos jogadores</h4>
          <p>Preencha somente os dados reais desta partida.</p>
        </div>

        <button
          type="button"
          className="arena-liga-botao"
          disabled={carregando || salvando}
          onClick={() => {
            // Reinicia o formulário antes de consultar de novo.
            setMensagem("");
            setCarregando(true);
            setDados(null);
            setErro("");
            setCampos(vazio);
            setTentativa((valor) => valor + 1);
          }}
        >
          Recarregar estatísticas
        </button>
      </header>

      {erro && <p className="ep-erro" role="alert">{erro}</p>}
      {mensagem && <p className="ep-sucesso" role="status">{mensagem}</p>}

      {carregando ? (
        <p role="status">Carregando jogadores e campeões...</p>
      ) : dados ? (
        <>
          <p className="ep-nota">
            {dados.registros.length} de 10 jogadores registrados.
            Lance os cinco jogadores de cada equipe para completar
            uma partida de LoL 5×5.
          </p>

          {dados.registros.length > 0 && (
            <ul className="ep-registros">
              {dados.registros.map((registro) => {
                const podeEditar = dados.jogadores.some(
                  (jogador) =>
                    jogador.usuarioId === registro.usuarioId &&
                    jogador.equipeId === registro.equipeId
                );

                return (
                  <li key={registro.usuarioId}>
                    <div>
                      <strong>{registro.nome}</strong>
                      <span>
                        {equipes.find(
                          (equipe) => equipe.id === registro.equipeId
                        )?.nome}
                        {" · "}{registro.lane}
                        {" · "}
                        {campeoes[registro.campeaoId]?.nome ||
                          registro.campeaoId}
                        {" · "}
                        {registro.abates}/{registro.mortes}/
                        {registro.assistencias}
                      </span>
                    </div>

                    <button
                      type="button"
                      className="arena-liga-botao"
                      disabled={salvando || !podeEditar}
                      onClick={() => preencherRegistro(registro)}
                    >
                      Editar
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <form onSubmit={salvar}>
            <fieldset disabled={salvando || !dados.finalizada}>
              <legend>
                {campos.versao > 0
                  ? "Corrigir estatísticas"
                  : "Registrar jogador"}
              </legend>

              <div className="ep-grade">
                <label htmlFor={`${prefixo}-equipe`}>
                  Equipe
                  <select
                    id={`${prefixo}-equipe`}
                    value={campos.equipeId}
                    onChange={(evento) =>
                      setCampos({
                        ...vazio,
                        equipeId: evento.target.value,
                      })
                    }
                    required
                  >
                    <option value="">Selecione</option>
                    {equipes.map((equipe) => (
                      <option key={equipe.id} value={equipe.id}>
                        {equipe.nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label htmlFor={`${prefixo}-jogador`}>
                  Jogador
                  <select
                    id={`${prefixo}-jogador`}
                    value={campos.usuarioId}
                    onChange={selecionarJogador}
                    disabled={!campos.equipeId}
                    required
                  >
                    <option value="">Selecione</option>
                    {jogadores.map((jogador) => (
                      <option
                        key={jogador.usuarioId}
                        value={jogador.usuarioId}
                      >
                        {jogador.nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label htmlFor={`${prefixo}-campeao`}>
                  Campeão
                  <select
                    id={`${prefixo}-campeao`}
                    name="campeaoId"
                    value={campos.campeaoId}
                    onChange={atualizar}
                    required
                  >
                    <option value="">Selecione</option>
                    {listaCampeoes.map((campeao) => (
                      <option key={campeao.id} value={campeao.id}>
                        {campeao.nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label htmlFor={`${prefixo}-lane`}>
                  Lane
                  <select
                    id={`${prefixo}-lane`}
                    name="lane"
                    value={campos.lane}
                    onChange={atualizar}
                    required
                  >
                    <option value="">Selecione</option>
                    {["TOP", "JGL", "MID", "AD", "SUP"].map((lane) => (
                      <option key={lane} value={lane}>{lane}</option>
                    ))}
                  </select>
                </label>

                {[
                  ["abates", "Abates"],
                  ["mortes", "Mortes"],
                  ["assistencias", "Assistências"],
                ].map(([campo, titulo]) => (
                  <label key={campo} htmlFor={`${prefixo}-${campo}`}>
                    {titulo}
                    <input
                      id={`${prefixo}-${campo}`}
                      name={campo}
                      type="number"
                      min="0"
                      max="1000"
                      step="1"
                      value={campos[campo]}
                      onChange={atualizar}
                      required
                    />
                  </label>
                ))}

                {EXTRAS.map(([campo, titulo, maximo]) => (
                  <label key={campo} htmlFor={`${prefixo}-${campo}`}>
                    {titulo} <small>(opcional)</small>
                    <input
                      id={`${prefixo}-${campo}`}
                      name={campo}
                      type="number"
                      min="0"
                      max={maximo}
                      step="1"
                      value={campos[campo]}
                      onChange={atualizar}
                    />
                  </label>
                ))}
              </div>

              {campeaoSelecionado && (
                <p className="ep-campeao">
                  <img
                    src={campeaoSelecionado.imagem}
                    alt=""
                    width="40"
                    height="40"
                  />
                  {campeaoSelecionado.nome}
                </p>
              )}

              {campos.equipeId && jogadores.length === 0 && (
                <p>
                  Não há jogadores disponíveis. Confira os integrantes
                  da equipe. Um jogador já registrado pelo adversário
                  não pode ser lançado novamente.
                </p>
              )}

              <button
                type="submit"
                className="arena-liga-botao"
                disabled={!campos.usuarioId}
              >
                {salvando
                  ? "Salvando..."
                  : campos.versao > 0
                    ? "Salvar correção"
                    : "Salvar estatísticas"}
              </button>
            </fieldset>
          </form>
        </>
      ) : null}
    </section>
  );
}