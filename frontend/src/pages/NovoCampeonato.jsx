import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { criarCampeonato } from "../services/CampeonatosService";

export default function NovoCampeonato() {
  const navigate = useNavigate();

  const [nome, setNome] = useState("");
  const [limiteEquipes, setLimiteEquipes] = useState("8");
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
        <p>Cadastre uma competição de League of Legends.</p>
      </div>

      <form
        className="formulario"
        onSubmit={salvarCampeonato}
        aria-busy={salvando}
      >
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
          <label htmlFor="limiteEquipes">Quantidade de equipes</label>

          <select
            id="limiteEquipes"
            name="limiteEquipes"
            value={limiteEquipes}
            onChange={(evento) =>
              setLimiteEquipes(evento.target.value)
            }
            disabled={salvando}
          >
            <option value="4">4 equipes</option>
            <option value="8">8 equipes</option>
            <option value="12">12 equipes</option>
            <option value="16">16 equipes</option>
            <option value="20">20 equipes</option>
          </select>
        </div>

        <p className="ajuda-formulario">
          O campeonato será criado com inscrições abertas e nenhuma
          equipe inscrita.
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