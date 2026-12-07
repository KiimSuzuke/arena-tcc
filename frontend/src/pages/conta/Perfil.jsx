import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router";
import { useConta } from "../../context/ContaContext";
import { atualizarFoto } from "../../services/PerfilService";
import {
  consultarConta,
  salvarPerfil,
  alterarSenha,
  ativarChave,
  excluirConta,
} from "../../services/ContaService";
import ContasVinculadas from "../../components/conta/ContasVinculadas";
import { urlMeusDados } from "../../services/PlataformaService";
import "./MinhaConta.css";

const perfilInicial = {
  nome: "",
  sobrenome: "",
  telefone: "",
  discord: "",
  bio: "",
  riotId: "",
};

function Icone({ nome }) {
  const caminhos = {
    pessoa: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-2a8 8 0 0 1 16 0v2" />
      </>
    ),
    ajustes: (
      <>
        <path d="M4 6h16M4 12h16M4 18h16" />
        <circle cx="8" cy="6" r="2" />
        <circle cx="16" cy="12" r="2" />
        <circle cx="9" cy="18" r="2" />
      </>
    ),
    camera: (
      <>
        <path d="M3 6h5l2-3h4l2 3h5v14H3z" />
        <circle cx="12" cy="13" r="4" />
      </>
    ),
    chave: (
      <>
        <circle cx="8" cy="8" r="5" />
        <path d="m12 12 9 9m-4-4 3-3m-6 0 3-3" />
      </>
    ),
    salvar: (
      <>
        <path d="M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-8h8v8" />
      </>
    ),
    sair: (
      <>
        <path d="M9 3H4v18h5M10 12h11m-4-4 4 4-4 4" />
      </>
    ),
    jogo: (
      <>
        <path d="M7 7h10l4 11-4 2-3-4h-4l-3 4-4-2z" />
        <path d="M7 10v4m-2-2h4M16 11h.01M18 14h.01" />
      </>
    ),
    alerta: (
      <>
        <path d="m12 3 10 18H2zM12 9v5M12 17h.01" />
      </>
    ),
  };

  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {caminhos[nome] || caminhos.pessoa}
    </svg>
  );
}

async function prepararFoto(arquivo) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type)) {
    throw new Error("Escolha uma imagem JPG, PNG ou WebP.");
  }

  if (arquivo.size > 5 * 1024 * 1024) {
    throw new Error("A imagem deve ter no máximo 5 MB.");
  }

  const imagem = await createImageBitmap(arquivo);

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;

    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("Não foi possível preparar a foto.");

    const lado = Math.min(imagem.width, imagem.height);

    contexto.drawImage(
      imagem,
      (imagem.width - lado) / 2,
      (imagem.height - lado) / 2,
      lado,
      lado,
      0,
      0,
      256,
      256
    );

    return canvas.toDataURL("image/png");
  } finally {
    imagem.close();
  }
}

export default function Perfil() {
  const {
    usuario,
    setUsuario,
    carregando,
    erroSessao,
    encerrarSessao,
  } = useConta();

  const location = useLocation();
  const navigate = useNavigate();
  const configuracoes = location.pathname === "/configuracoes";

  const [perfil, setPerfil] = useState(perfilInicial);
  const [equipes, setEquipes] = useState([]);
  const [carregandoPerfil, setCarregandoPerfil] = useState(true);
  const [erroCarga, setErroCarga] = useState("");
  const [tentativa, setTentativa] = useState(0);

  const [operacao, setOperacao] = useState("");
  const [erro, setErro] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [previa, setPrevia] = useState(null);
  const [codigo, setCodigo] = useState("");

  const [senha, setSenha] = useState({
    atual: "",
    nova: "",
    confirmar: "",
  });

  const [exclusaoAberta, setExclusaoAberta] = useState(false);
  const [senhaExclusao, setSenhaExclusao] = useState("");
  const [confirmacao, setConfirmacao] = useState("");

  const arquivoRef = useRef(null);
  const trava = useRef(false);
  const ocupado = operacao !== "";

  useEffect(() => {
    if (!usuario?.id) return;

    const controller = new AbortController();

    async function carregar() {
      setCarregandoPerfil(true);
      setErroCarga("");

      try {
        const dados = await consultarConta(controller.signal);

        if (controller.signal.aborted) return;

        setPerfil(dados.perfil);
        setEquipes(dados.equipes);
      } catch (error) {
        if (controller.signal.aborted) return;

        if (error.status === 401) setUsuario(null);
        else setErroCarga(error.message);
      } finally {
        if (!controller.signal.aborted) setCarregandoPerfil(false);
      }
    }

    carregar();
    return () => controller.abort();
  }, [usuario?.id, tentativa, setUsuario]);

  async function executar(nome, acao) {
    if (trava.current) return;

    trava.current = true;
    setOperacao(nome);
    setErro("");
    setMensagem("");

    try {
      await acao();
    } catch (error) {
      if (error.status === 401) {
        setUsuario(null);
      } else {
        setErro(
          error instanceof TypeError
            ? "Não foi possível confirmar a operação. Confira a conexão e recarregue os dados antes de tentar novamente."
            : error.message || "Não foi possível concluir a operação."
        );
      }
    } finally {
      trava.current = false;
      setOperacao("");
    }
  }

  function atualizarPerfil(evento) {
    const { name, value } = evento.target;

    setPerfil((atual) => ({
      ...atual,
      [name]: value,
    }));
  }

  function enviarPerfil(evento) {
    evento.preventDefault();

    executar("perfil", async () => {
      const resultado = await salvarPerfil(perfil);

      setUsuario((atual) => (
        atual ? { ...atual, nome: resultado.nome } : atual
      ));

      setMensagem("Perfil salvo com sucesso.");
    });
  }

  function escolherFoto(evento) {
    const arquivo = evento.target.files?.[0];
    evento.target.value = "";

    if (!arquivo) return;

    executar("preparar-foto", async () => {
      setPrevia(await prepararFoto(arquivo));
    });
  }

  function gravarFoto(remover = false) {
    executar("foto", async () => {
      const imagem = remover ? null : previa;

      if (!remover && !imagem) return;

      await atualizarFoto(imagem ? imagem.split(",")[1] : null);

      setUsuario((atual) => (
        atual ? { ...atual, foto: imagem } : atual
      ));

      setPrevia(null);
      setMensagem(remover ? "Foto removida." : "Foto salva.");
    });
  }

  function enviarSenha(evento) {
    evento.preventDefault();

    if (senha.nova !== senha.confirmar) {
      setErro("A confirmação da nova senha não confere.");
      return;
    }

    executar("senha", async () => {
      await alterarSenha({
        senhaAtual: senha.atual,
        novaSenha: senha.nova,
      });

      window.alert("Senha alterada. Entre novamente com a nova senha.");
      setUsuario(null);
      navigate("/login", { replace: true });
    });
  }

  function enviarChave(evento) {
    evento.preventDefault();

    executar("chave", async () => {
      const resultado = await ativarChave(codigo);
      setCodigo("");
      setMensagem(resultado.mensagem);
      setTentativa((atual) => atual + 1);
    });
  }

  function enviarExclusao(evento) {
    evento.preventDefault();

    executar("excluir", async () => {
      await excluirConta({
        senhaAtual: senhaExclusao,
        confirmacao,
      });

      setUsuario(null);
      navigate("/", { replace: true });
    });
  }

  function sair() {
    executar("sair", async () => {
      await encerrarSessao();
      navigate("/", { replace: true });
    });
  }

  if (carregando) {
    return <main className="mc-pagina" role="status">Carregando conta...</main>;
  }

  if (erroSessao) {
    return (
      <main className="mc-pagina">
        <p className="mc-erro" role="alert">{erroSessao}</p>
        <button type="button" onClick={() => window.location.reload()}>
          Tentar novamente
        </button>
      </main>
    );
  }

  if (!usuario) return <Navigate to="/login" replace />;

  const iniciais = usuario.nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join("")
    .toUpperCase();

  const foto = previa || usuario.foto;
  const capitao = equipes.some((equipe) => equipe.capitao);

  return (
    <main className="mc-pagina">
      <header className="mc-titulo">
        <h1>Minha Conta</h1>
      </header>

      <nav className="mc-abas" aria-label="Minha conta">
        <NavLink to="/perfil" end>
          <Icone nome="pessoa" /> Perfil
        </NavLink>

        <NavLink to="/configuracoes" end>
          <Icone nome="ajustes" /> Configurações
        </NavLink>
      </nav>

      {erro && <p className="mc-erro" role="alert">{erro}</p>}
      {mensagem && <p className="mc-sucesso" role="status">{mensagem}</p>}

      {carregandoPerfil ? (
        <p role="status">Carregando informações...</p>
      ) : erroCarga ? (
        <section className="mc-card">
          <p className="mc-erro" role="alert">{erroCarga}</p>
          <button onClick={() => setTentativa((atual) => atual + 1)}>
            Tentar novamente
          </button>
        </section>
      ) : configuracoes ? (
        <>
          <ContasVinculadas />

          <section className="mc-card">
            <h2><Icone nome="chave" /> Capitão de Time</h2>
            <p>
              Recebeu uma chave do administrador? Ative para assumir
              a função de capitão da equipe indicada.
            </p>

            <form onSubmit={enviarChave} className="mc-linha">
              <label className="mc-sr" htmlFor="mc-chave">
                Chave de capitão
              </label>
              <input
                id="mc-chave"
                value={codigo}
                onChange={(evento) => setCodigo(evento.target.value)}
                placeholder="Cole sua chave"
                maxLength={128}
                autoComplete="off"
                disabled={ocupado}
                required
              />
              <button className="mc-primario" disabled={ocupado}>
                <Icone nome="chave" />
                {operacao === "chave" ? "Ativando..." : "Ativar"}
              </button>
            </form>
          </section>

          <section className="mc-card">
            <h2><Icone nome="ajustes" /> Segurança da conta</h2>
            <p>Você entra no ARENA usando e-mail e senha.</p>

            <form onSubmit={enviarSenha}>
              <fieldset disabled={ocupado} className="mc-campos">
                <label>
                  Senha atual
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={senha.atual}
                    maxLength={128}
                    onChange={(e) => setSenha({
                      ...senha,
                      atual: e.target.value,
                    })}
                    required
                  />
                </label>

                <label>
                  Nova senha
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={senha.nova}
                    minLength={12}
                    maxLength={15}
                    onChange={(e) => setSenha({
                      ...senha,
                      nova: e.target.value,
                    })}
                    required
                  />
                </label>

                <label className="mc-largura">
                  Confirmar nova senha
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={senha.confirmar}
                    minLength={12}
                    maxLength={15}
                    onChange={(e) => setSenha({
                      ...senha,
                      confirmar: e.target.value,
                    })}
                    required
                  />
                </label>
              </fieldset>

              <p className="mc-ajuda">
                Use de 12 a 15 caracteres, com maiúscula, número e
                caractere especial, sem espaços. Ao alterar, suas
                sessões serão encerradas.
              </p>

              <div className="mc-acoes">
                <button className="mc-primario" disabled={ocupado}>
                  {operacao === "senha" ? "Alterando..." : "Alterar senha"}
                </button>
              </div>
            </form>
          </section>

          <section className="mc-card">
            <h2><Icone nome="pessoa" /> Seus dados</h2>
            <p>
              Baixe uma cópia de tudo o que o ARENA guarda sobre você
              (perfil, equipes, partidas, coaching, mensagens e
              notificações), em JSON. Senhas e códigos nunca entram no arquivo.
            </p>
            <div className="mc-acoes">
              <a className="mc-primario" href={urlMeusDados()} download>
                Baixar meus dados
              </a>
            </div>
          </section>

          <section className="mc-card mc-perigo">
            <h2><Icone nome="alerta" /> Zona de Perigo</h2>
            <p>
              A exclusão encerra o acesso e remove os dados do seu perfil.
              Registros de competições ficam associados a uma conta
              anonimizada. Mensagens de contato já enviadas são mantidas.
            </p>

            {capitao ? (
              <p>
                Você é capitão de uma equipe. Transfira essa função
                antes de excluir sua conta.
              </p>
            ) : !exclusaoAberta ? (
              <button
                type="button"
                className="mc-vermelho"
                disabled={ocupado}
                onClick={() => setExclusaoAberta(true)}
              >
                Excluir conta
              </button>
            ) : (
              <form onSubmit={enviarExclusao}>
                <fieldset disabled={ocupado} className="mc-campos">
                  <label>
                    Confirme sua senha
                    <input
                      type="password"
                      value={senhaExclusao}
                      autoComplete="current-password"
                      maxLength={128}
                      onChange={(e) => setSenhaExclusao(e.target.value)}
                      required
                    />
                  </label>

                  <label>
                    Digite EXCLUIR
                    <input
                      value={confirmacao}
                      onChange={(e) => setConfirmacao(e.target.value)}
                      pattern="EXCLUIR"
                      autoComplete="off"
                      required
                    />
                  </label>
                </fieldset>

                <div className="mc-acoes">
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => {
                      setExclusaoAberta(false);
                      setSenhaExclusao("");
                      setConfirmacao("");
                    }}
                  >
                    Cancelar
                  </button>
                  <button className="mc-vermelho" disabled={ocupado}>
                    {operacao === "excluir"
                      ? "Excluindo..."
                      : "Confirmar exclusão"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </>
      ) : (
        <>
          <section className="mc-card mc-identidade">
            <button
              type="button"
              className="mc-avatar"
              disabled={ocupado}
              onClick={() => arquivoRef.current?.click()}
            >
              {foto ? <img src={foto} alt="" /> : <span aria-hidden="true">{iniciais}</span>}
              <span className="mc-camera" aria-hidden="true"><Icone nome="camera" /></span>
              <span className="sr-only">Alterar foto do perfil</span>
            </button>

            <div className="mc-identidade-texto">
              <h2>{usuario.nome}</h2>
              <p>{usuario.email}</p>
            </div>

            <button
              type="button"
              className="mc-sair"
              disabled={ocupado}
              onClick={sair}
            >
              <Icone nome="sair" />
              {operacao === "sair" ? "Saindo..." : "Sair"}
            </button>

            <input
              ref={arquivoRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={escolherFoto}
              hidden
            />

            <div className="mc-foto-acoes">
              <small>Foto JPG, PNG ou WebP de até 5 MB. Recorte central.</small>

              {previa ? (
                <div className="mc-acoes">
                  <button
                    type="button"
                    className="mc-primario"
                    disabled={ocupado}
                    onClick={() => gravarFoto()}
                  >
                    {operacao === "foto" ? "Salvando..." : "Salvar foto"}
                  </button>
                  <button
                    type="button"
                    disabled={ocupado}
                    onClick={() => setPrevia(null)}
                  >
                    Cancelar
                  </button>
                </div>
              ) : usuario.foto ? (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => gravarFoto(true)}
                >
                  Remover foto
                </button>
              ) : null}
            </div>
          </section>

          <section className="mc-equipes" aria-label="Minhas equipes">
            {equipes.length === 0 ? (
              <p>
                Você ainda não participa de uma equipe.{" "}
                <Link to="/equipes">Encontrar equipe →</Link>
              </p>
            ) : equipes.map((equipe) => (
              <Link key={equipe.id} to={`/equipes/${equipe.id}`}>
                {equipe.nome}
                <span>{equipe.capitao ? "Capitão" : "Integrante"}</span>
              </Link>
            ))}
          </section>

          <form onSubmit={enviarPerfil}>
            <fieldset disabled={ocupado} className="mc-formulario">
              <section className="mc-card">
                <h2><Icone nome="jogo" /> Riot ID</h2>
                <label className="mc-sr" htmlFor="mc-riot">
                  Riot ID
                </label>
                <input
                  id="mc-riot"
                  name="riotId"
                  value={perfil.riotId}
                  onChange={atualizarPerfil}
                  placeholder="Nome#TAG"
                  maxLength={100}
                />
                <p className="mc-ajuda">
                  Informação do perfil. Para comprovar a conta, vincule o
                  Riot Sign On em Configurações (quando disponível).
                </p>
              </section>

              <section className="mc-card">
                <h2><Icone nome="pessoa" /> Informações Pessoais</h2>

                <div className="mc-campos">
                  <label>
                    Nome
                    <input
                      name="nome"
                      value={perfil.nome}
                      onChange={atualizarPerfil}
                      autoComplete="given-name"
                      minLength={3}
                      maxLength={80}
                      required
                    />
                  </label>

                  <label>
                    Sobrenome
                    <input
                      name="sobrenome"
                      value={perfil.sobrenome}
                      onChange={atualizarPerfil}
                      autoComplete="family-name"
                      maxLength={80}
                    />
                  </label>

                  <label>
                    Telefone
                    <input
                      name="telefone"
                      type="tel"
                      value={perfil.telefone}
                      onChange={atualizarPerfil}
                      autoComplete="tel"
                      placeholder="(00) 00000-0000"
                      maxLength={25}
                    />
                  </label>

                  <label>
                    Discord
                    <input
                      name="discord"
                      value={perfil.discord}
                      onChange={atualizarPerfil}
                      placeholder="Seu usuário no Discord"
                      maxLength={80}
                    />
                  </label>

                  <label className="mc-largura">
                    Bio ({perfil.bio.length}/200)
                    <textarea
                      name="bio"
                      value={perfil.bio}
                      onChange={atualizarPerfil}
                      placeholder="Conte sobre você..."
                      rows={5}
                      maxLength={200}
                    />
                  </label>
                </div>

                <div className="mc-acoes">
                  <button className="mc-primario">
                    <Icone nome="salvar" />
                    {operacao === "perfil" ? "Salvando..." : "Salvar perfil"}
                  </button>
                </div>
              </section>
            </fieldset>
          </form>
        </>
      )}
    </main>
  );
}