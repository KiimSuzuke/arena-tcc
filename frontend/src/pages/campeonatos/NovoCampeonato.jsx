import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { criarCampeonato } from "../../services/CampeonatosService";

export default function NovoCampeonato() {
  const navigate = useNavigate();
  const [parametros] = useSearchParams();

  const [jogo, setJogo] = useState(parametros.get("jogo") === "tft" ? "tft" : "lol");
  const [nome, setNome] = useState("");
  const [limiteEquipes, setLimiteEquipes] = useState(parametros.get("jogo") === "tft" ? "16" : "8");
  const ehTft = jogo === "tft";
  const opcoesLimite = ehTft ? [8, 16, 24, 32, 48, 64] : [4, 8, 12, 16, 20];

  function trocarJogo(valor) {
    setJogo(valor);
    setLimiteEquipes(valor === "tft" ? "16" : "8");
  }
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  async function salvarCampeonato(evento) {
    evento.preventDefault();

    if (salvando) return;

    setErro("");

    const nomeLimpo = nome.trim();

    if (nomeLimpo.length < 3 || nomeLimpo.length > 50) {
      setErro("O nome deve ter entre 3 e 50 caracteres.");
      return;
    }

    setSalvando(true);

    let criado;

    try {
      criado = await criarCampeonato({
        nome: nomeLimpo,
        limiteEquipes: Number(limiteEquipes),
        jogo,
      });
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar à API. Confira se o backend está rodando."
          : error.message
      );

      setSalvando(false);
      return;
    }

    // Quem cria vira organizador: abre direto a página de gestão.
    navigate(`/campeonatos/${criado.id}`);
  }

  return (
    <main className="conteudo pagina-novo-campeonato">
      <div className="titulo-pagina">
        <p className="categoria">ORGANIZAÇÃO</p>
        <h1>Novo campeonato</h1>
        <p>Cadastre uma competição de League of Legends ou de Teamfight Tactics.</p>
      </div>

      <form
        className="formulario"
        onSubmit={salvarCampeonato}
        aria-busy={salvando}
      >
        <div className="campo-formulario">
          <label htmlFor="jogo">Jogo</label>
          <select
            id="jogo"
            name="jogo"
            value={jogo}
            onChange={(evento) => trocarJogo(evento.target.value)}
            disabled={salvando}
          >
            <option value="lol">League of Legends (times de 5)</option>
            <option value="tft">Teamfight Tactics (individual, lobbies de 8)</option>
          </select>
        </div>

        <div className="campo-formulario">
          <label htmlFor="nome">Nome do campeonato</label>

          <input
            id="nome"
            name="nome"
            type="text"
            placeholder="Ex.: Copa Universitária"
            value={nome}
            onChange={(evento) => setNome(evento.target.value)}
            minLength={3}
            maxLength={50}
            required
            disabled={salvando}
          />
        </div>

        <div className="campo-formulario">
          <label htmlFor="limiteEquipes">{ehTft ? "Vagas (jogadores)" : "Quantidade de equipes"}</label>

          <select
            id="limiteEquipes"
            name="limiteEquipes"
            value={limiteEquipes}
            onChange={(evento) =>
              setLimiteEquipes(evento.target.value)
            }
            disabled={salvando}
          >
            {opcoesLimite.map((n) => (
              <option key={n} value={n}>
                {n} {ehTft ? `jogadores (${n / 8} lobby${n > 8 ? "s" : ""})` : "equipes"}
              </option>
            ))}
          </select>
        </div>

        <p className="ajuda-formulario">
          O campeonato será criado com inscrições abertas e nenhuma
          {ehTft ? " inscrição" : " equipe inscrita"}.
        </p>

        {erro && (
          <p className="mensagem-erro" role="alert">
            {erro}
          </p>
        )}

        <div className="acoes-formulario">
          <button
            type="submit"
            className="botao-primario"
            disabled={salvando}
          >
            {salvando ? "Salvando..." : "Criar campeonato"}
          </button>

          {!salvando && (
            <Link to="/campeonatos" className="botao-secundario">
              Cancelar
            </Link>
          )}
        </div>
      </form>
    </main>
  );
}