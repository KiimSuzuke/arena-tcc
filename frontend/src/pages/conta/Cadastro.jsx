import { useState } from "react";
import LoginExterno from "../../components/conta/LoginExterno";
import { Link } from "react-router";
import { cadastrarUsuario } from "../../services/UsuariosService";

export default function Cadastro() {
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const [contaCriada, setContaCriada] = useState(false);

  const requisitos = [
    {
      texto: "Entre 12 e 15 caracteres",
      atendido: senha.length >= 12 && senha.length <= 15,
    },
    {
      texto: "Pelo menos uma letra maiúscula",
      atendido: /\p{Lu}/u.test(senha),
    },
    {
      texto: "Pelo menos um número",
      atendido: /\p{Nd}/u.test(senha),
    },
    {
      texto: "Pelo menos um caractere especial",
      atendido: /[\p{P}\p{S}]/u.test(senha),
    },
    {
      texto: "Sem espaços, tabulações ou quebras de linha",
      atendido: senha.length > 0 && !/\s/u.test(senha),
    },
  ];

  async function enviarCadastro(evento) {
    evento.preventDefault();

    if (salvando) return;

    setErro("");

    const nomeLimpo = nome.trim();

    if (nomeLimpo.length < 3 || nomeLimpo.length > 80) {
      setErro("O nome deve ter entre 3 e 80 caracteres.");
      return;
    }

    if (!requisitos.every((requisito) => requisito.atendido)) {
      setErro("A senha precisa atender a todos os requisitos.");
      return;
    }

    if (senha !== confirmacao) {
      setErro("As senhas não coincidem.");
      return;
    }

    setSalvando(true);

    try {
      const criada = await cadastrarUsuario({
        nome: nomeLimpo,
        email: email.trim(),
        senha,
      });

      setSenha("");
      setConfirmacao("");
      setContaCriada(criada?.verificacaoEnviada ? "codigo" : true);
    } catch (error) {
      setErro(
        error instanceof TypeError
          ? "Não foi possível conectar à API. Confira se o backend está rodando."
          : error.message
      );
    } finally {
      setSalvando(false);
    }
  }

  return (
    <main className="conteudo pagina-cadastro">
      <div className="titulo-pagina">
        <p className="categoria">FAÇA PARTE DO ARENA</p>
        <h1>Criar conta</h1>
        <p>Comece criando seu perfil de jogador.</p>
      </div>

      {contaCriada ? (
        <section className="cadastro-sucesso" role="status">
          <h2>Conta criada com sucesso!</h2>
          <p>Seu cadastro foi salvo. Você ainda não está conectado.</p>
          {contaCriada === "codigo" && (
            <p>
              Enviamos um código de confirmação para o seu e-mail. Depois de entrar,
              digite-o em <strong>Confirmar e-mail</strong>.
            </p>
          )}

          <Link to="/login" className="botao-primario">
            Entrar na minha conta
          </Link>
        </section>
      ) : (
        <form
          className="formulario"
          onSubmit={enviarCadastro}
          aria-busy={salvando}
        >
          <div className="campo-formulario">
            <label htmlFor="cadastro-nome">Nome</label>

            <input
              id="cadastro-nome"
              name="nome"
              type="text"
              autoComplete="name"
              placeholder="Seu nome"
              value={nome}
              onChange={(evento) => setNome(evento.target.value)}
              minLength={3}
              maxLength={80}
              required
              disabled={salvando}
            />
          </div>

          <div className="campo-formulario">
            <label htmlFor="cadastro-email">E-mail</label>

            <input
              id="cadastro-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="voce@exemplo.com"
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              maxLength={254}
              required
              disabled={salvando}
            />
          </div>

          <div className="campo-formulario">
            <label htmlFor="cadastro-senha">Senha</label>

            <input
              id="cadastro-senha"
              name="senha"
              type={mostrarSenha ? "text" : "password"}
              autoComplete="new-password"
              value={senha}
              onChange={(evento) => setSenha(evento.target.value)}
              aria-describedby="requisitos-senha"
              minLength={12}
              maxLength={15}
              required
              disabled={salvando}
            />

            <ul id="requisitos-senha" className="requisitos-senha">
              {requisitos.map((requisito) => (
                <li
                  key={requisito.texto}
                  className={requisito.atendido ? "atendido" : ""}
                >
                  <span aria-hidden="true">
                    {requisito.atendido ? "✓" : "○"}
                  </span>{" "}
                  {requisito.texto}

                  <span className="cadastro-sr">
                    {requisito.atendido
                      ? " — atendido"
                      : " — não atendido"}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="campo-formulario">
            <label htmlFor="cadastro-confirmacao">
              Confirmar senha
            </label>

            <input
              id="cadastro-confirmacao"
              name="confirmacao"
              type={mostrarSenha ? "text" : "password"}
              autoComplete="new-password"
              value={confirmacao}
              onChange={(evento) => setConfirmacao(evento.target.value)}
              minLength={12}
              maxLength={15}
              required
              disabled={salvando}
            />
          </div>

          <label className="cadastro-mostrar-senha">
            <input
              type="checkbox"
              checked={mostrarSenha}
              onChange={(evento) => setMostrarSenha(evento.target.checked)}
              disabled={salvando}
            />
            Mostrar senhas
          </label>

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
              {salvando ? "Criando conta..." : "Criar conta"}
            </button>

            {!salvando && (
              <Link to="/" className="botao-secundario">
                Cancelar
              </Link>
            )}
          </div>

          <LoginExterno />

          <p className="login-cadastro">
            Ao criar a conta você concorda com os{" "}
            <Link to="/termos">Termos de Uso</Link> e a{" "}
            <Link to="/privacidade">Política de Privacidade</Link>.
          </p>
        </form>
      )}
    </main>
  );
}