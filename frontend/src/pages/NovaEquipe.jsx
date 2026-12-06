import { useState } from "react";
import { Link, Navigate } from "react-router";
import { useConta } from "../context/ContaContext";
import { criarEquipe } from "../services/EquipesService";

export default function NovaEquipe() {
  const {
    usuario,
    setUsuario,
    carregando,
    erroSessao,
  } = useConta();

  const [nome, setNome] = useState("");
  const [sigla, setSigla] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [equipeCriada, setEquipeCriada] = useState(null);

  async function salvarEquipe(evento) {
    evento.preventDefault();

    if (salvando) return;

    setErro("");

    const nomeLimpo = nome.trim();
    const siglaLimpa = sigla.trim().toUpperCase();

    if (nomeLimpo.length < 3 || nomeLimpo.length > 80) {
      setErro("O nome do time deve ter entre 3 e 80 caracteres.");
      return;
    }

    if (!/^[A-Z0-9]{2,5}$/.test(siglaLimpa)) {
      setErro(
        "A sigla deve ter entre 2 e 5 letras ou números, sem espaços."
      );
      return;
    }

    setSalvando(true);

    try {
      const dados = await criarEquipe({
        nome: nomeLimpo,
        sigla: siglaLimpa,
      });

      setEquipeCriada(dados);
    } catch (error) {
      if (error.status === 401) {
        setUsuario(null);
        return;
      }

      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar à API. Confira se o backend está rodando."
          : error.message
      );
    } finally {
      setSalvando(false);
    }
  }

  if (carregando) {
    return (
      <main className="conteudo">
        <p role="status">Verificando sessão...</p>
      </main>
    );
  }

  if (erroSessao) {
    return (
      <main className="conteudo">
        <p className="mensagem-erro" role="alert">
          {erroSessao}
        </p>

        <button
          type="button"
          className="botao-secundario botao-voltar"
          onClick={() => window.location.reload()}
        >
          Tentar novamente
        </button>
      </main>
    );
  }

  if (!usuario) {
    return <Navigate to="/login" replace />;
  }

  return (
    <main className="conteudo pagina-nova-equipe">
      <div className="titulo-pagina">
        <p className="categoria">FORME SUA EQUIPE</p>
        <h1>Criar time</h1>
        <p>Escolha o nome e a sigla da sua equipe.</p>
      </div>

      {equipeCriada ? (
        <section className="equipe-sucesso" role="status">
          <span className="equipe-sigla">
            {equipeCriada.sigla}
          </span>

          <h2>{equipeCriada.nome}</h2>
          <p>Time criado com sucesso!</p>

          <p>
            Você foi cadastrado como capitão e primeiro integrante.
          </p>

          <Link
            to="/equipes"
            className="botao-primario"
          >
            Ver times
          </Link>
        </section>
      ) : (
        <form
          className="formulario"
          onSubmit={salvarEquipe}
          aria-busy={salvando}
        >
          <div className="campo-formulario">
            <label htmlFor="equipe-nome">Nome do time</label>

            <input
              id="equipe-nome"
              name="nome"
              type="text"
              placeholder="Ex.: Arena Wolves"
              value={nome}
              onChange={(evento) => setNome(evento.target.value)}
              minLength={3}
              maxLength={80}
              required
              disabled={salvando}
            />
          </div>

          <div className="campo-formulario">
            <label htmlFor="equipe-sigla">Sigla</label>

            <input
              id="equipe-sigla"
              name="sigla"
              type="text"
              placeholder="Ex.: AW"
              value={sigla}
              onChange={(evento) => setSigla(evento.target.value)}
              minLength={2}
              maxLength={5}
              autoCapitalize="characters"
              spellCheck={false}
              aria-describedby="ajuda-sigla"
              required
              disabled={salvando}
            />

            <p id="ajuda-sigla" className="ajuda-formulario">
              De 2 a 5 letras ou números, sem espaços.
              As letras serão salvas em maiúsculas.
            </p>
          </div>

          <p className="ajuda-formulario">
            Capitão: <strong>{usuario.nome}</strong>.
            Sua conta será adicionada automaticamente ao time.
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
              {salvando ? "Criando time..." : "Criar time"}
            </button>

            {!salvando && (
              <Link to="/perfil" className="botao-secundario">
                Cancelar
              </Link>
            )}
          </div>
        </form>
      )}
    </main>
  );
}