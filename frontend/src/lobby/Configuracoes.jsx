import { useEffect, useMemo, useRef, useState } from "react";
import { useConta } from "../context/ContaContext";
import { consultarSessao } from "../services/AuthService";
import { mensagemErro } from "../services/api";
import { alterarSenha, consultarConta, salvarPerfil as salvarDadosConta } from "../services/ContaService";
import { atualizarFoto } from "../services/PerfilService";
import { consultarPlataforma, desvincularLogin, urlLoginExterno, urlMeusDados } from "../services/PlataformaService";
import { carregarPreferencias, salvarPreferencias } from "../services/Preferencias";
import { abrirNoArena, useAppLobby } from "./appLobby";
import Avatar from "./Avatar";
import Elite from "./Elite";
import { elite as apiElite, lobby, novaVersaoFoto } from "./LobbyService";
import { EfeitoPerfil, NomeEstilizado, SeloElite, SeloEquipe } from "./Perfil";
import { audioDoMicrofone, salvarPreferenciasLobby, usePreferenciasLobby } from "./preferenciasLobby";
import { DECORACOES, EFEITOS, ESTILOS_NOME, NOME_STATUS, TEMAS, fundoBanner } from "./utils";
import Icone from "./Icones";

// Configurações do usuário no estilo do Discord: menu de seções à esquerda,
// conteúdo à direita, busca, fechar com Esc e aviso de alterações não salvas.

const GRUPOS = [
  {
    nome: "Configurações de usuário",
    itens: [
      { id: "conta", nome: "Minha conta", icone: "amigos", busca: "conta e-mail email senha foto nome excluir dados segurança" },
      { id: "perfis", nome: "Perfis", icone: "cartao", busca: "perfil bio sobre mim status pronomes banner decoração estilo nome efeito tema" },
      { id: "privacidade", nome: "Privacidade e segurança", icone: "escudo", busca: "privacidade mensagens diretas pedidos amizade bloqueados" },
      { id: "conexoes", nome: "Conexões", icone: "link", busca: "conexões google riot vincular login" },
    ],
  },
  {
    nome: "Cobrança",
    itens: [
      { id: "elite", nome: "ARENA Elite", icone: "diamante", busca: "elite nitro assinatura plano premium" },
      { id: "impulsos", nome: "Impulso de servidor", icone: "foguete", busca: "impulso boost servidor nível" },
      { id: "presentes", nome: "Inventário de presentes", icone: "presente", busca: "presente código resgatar gift" },
    ],
  },
  {
    nome: "Configurações do aplicativo",
    itens: [
      { id: "aparencia", nome: "Aparência", icone: "pincel", busca: "aparência tema densidade fonte compacta cores" },
      { id: "acessibilidade", nome: "Acessibilidade", icone: "acessibilidade", busca: "acessibilidade contraste movimento animações texto links leitura" },
      { id: "voz", nome: "Voz e vídeo", icone: "microfone", busca: "voz vídeo microfone câmera alto-falante saída ruído eco ganho teste" },
      { id: "notificacoes", nome: "Notificações", icone: "sino", busca: "notificações som área de trabalho desktop menções chamada" },
      { id: "atalhos", nome: "Atalhos de teclado", icone: "teclado", busca: "atalhos teclado enter esc" },
    ],
  },
];

const TODAS = GRUPOS.flatMap((g) => g.itens);
const semAcento = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function Configuracoes({ app, secaoInicial = "conta", onFechar }) {
  const { usuario, encerrarSessao } = useConta();
  const ehApp = useAppLobby();
  const [secao, setSecao] = useState(secaoInicial);
  const [busca, setBusca] = useState("");
  const [noMenu, setNoMenu] = useState(true); // celular: começa pela lista de seções
  const [pendente, setPendente] = useState(false); // alterações não salvas no perfil
  const [alerta, setAlerta] = useState(0);
  const [sair, setSair] = useState(false);
  const raiz = useRef(null);
  const pendenteRef = useRef(false);

  useEffect(() => {
    pendenteRef.current = pendente;
  }, [pendente]);

  useEffect(() => {
    const anterior = document.activeElement;
    raiz.current?.querySelector("[data-foco-inicial]")?.focus();
    const tecla = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (pendenteRef.current) setAlerta((n) => n + 1);
      else onFechar();
    };
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, [onFechar]);

  function ir(id) {
    if (pendenteRef.current && id !== secao) {
      setAlerta((n) => n + 1);
      return;
    }
    setSecao(id);
    setNoMenu(false);
    raiz.current?.querySelector(".lb-config-conteudo")?.scrollTo?.(0, 0);
  }

  function fechar() {
    if (pendenteRef.current) setAlerta((n) => n + 1);
    else onFechar();
  }

  const termo = semAcento(busca.trim());
  const grupos = useMemo(
    () =>
      GRUPOS.map((g) => ({
        ...g,
        itens: g.itens.filter((i) => !termo || semAcento(`${i.nome} ${i.busca}`).includes(termo)),
      })).filter((g) => g.itens.length),
    [termo]
  );
  const atual = TODAS.find((i) => i.id === secao) ?? TODAS[0];
  const eu = app.estado.eu;

  return (
    <div className="lb-config" ref={raiz} role="dialog" aria-modal="true" aria-labelledby="lb-config-titulo" data-menu={noMenu || undefined}>
      <nav className="lb-config-menu" aria-label="Seções das configurações">
        <div className="lb-config-menu-interno">
          <div className="lb-config-menu-topo">
            <h2>Configurações</h2>
            <button type="button" className="lb-icone" onClick={fechar} aria-label="Fechar configurações">
              <Icone nome="fechar" tamanho={20} />
            </button>
          </div>
          <button type="button" className="lb-config-eu" onClick={() => ir("perfis")}>
            <Avatar usuario={eu} tamanho={40} decoracao={app.ehElite ? app.meuPerfil?.decoracao : undefined} />
            <span>
              <strong>{eu.nome}</strong>
              <small>Editar perfis</small>
            </span>
          </button>
          <label className="sr-only" htmlFor="lb-config-busca">
            Buscar nas configurações
          </label>
          <input
            id="lb-config-busca"
            className="lb-config-busca"
            type="search"
            placeholder="Buscar"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            data-foco-inicial=""
            autoComplete="off"
          />
          {grupos.length === 0 && <p className="lb-dica">Nada encontrado.</p>}
          {grupos.map((g) => (
            <div key={g.nome} className="lb-config-grupo">
              <h3>{g.nome}</h3>
              <ul>
                {g.itens.map((i) => (
                  <li key={i.id}>
                    <button type="button" aria-current={secao === i.id && !noMenu ? "page" : undefined} data-ativo={secao === i.id || undefined} onClick={() => ir(i.id)}>
                      <Icone nome={i.icone} tamanho={18} /> {i.nome}
                      {i.id === "elite" && app.ehElite && <SeloElite />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <hr />
          <button type="button" className="lb-config-sair" onClick={() => setSair(true)}>
            Sair <span aria-hidden="true">↪</span>
          </button>
          <p className="lb-config-versao">
            ARENA Lobby · {ehApp ? "aplicativo" : "navegador"}
            <br />
            Conta #{eu.id}
          </p>
        </div>
      </nav>

      <main className="lb-config-conteudo">
        <div className="lb-config-topo">
          <button type="button" className="lb-config-voltar" onClick={() => setNoMenu(true)}>
            ‹ Configurações
          </button>
          <h2 id="lb-config-titulo">{atual.nome}</h2>
          <button type="button" className="lb-config-fechar" onClick={fechar}>
            <span aria-hidden="true">
              <Icone nome="fechar" tamanho={18} />
            </span>
            <small aria-hidden="true">ESC</small>
            <span className="sr-only">Fechar configurações</span>
          </button>
        </div>
        <div className="lb-config-secao">
          {secao === "conta" && <SecaoConta app={app} usuario={usuario} onIr={ir} />}
          {secao === "perfis" && <SecaoPerfis app={app} onPendente={setPendente} alerta={alerta} onIr={ir} />}
          {secao === "privacidade" && <SecaoPrivacidade app={app} />}
          {secao === "conexoes" && <SecaoConexoes usuario={usuario} />}
          {secao === "elite" && <Elite app={app} />}
          {secao === "impulsos" && <SecaoImpulsos app={app} onIr={ir} />}
          {secao === "presentes" && <SecaoPresentes app={app} usuario={usuario} onIr={ir} />}
          {secao === "aparencia" && <SecaoAparencia app={app} onIr={ir} />}
          {secao === "acessibilidade" && <SecaoAcessibilidade />}
          {secao === "voz" && <SecaoVoz app={app} />}
          {secao === "notificacoes" && <SecaoNotificacoes />}
          {secao === "atalhos" && <SecaoAtalhos />}
        </div>
      </main>

      {sair && (
        <div className="lb-modal-fundo" onPointerDown={(e) => e.target === e.currentTarget && setSair(false)}>
          <div className="lb-modal" role="alertdialog" aria-modal="true" aria-labelledby="lb-sair-titulo">
            <header>
              <h2 id="lb-sair-titulo">Sair da conta</h2>
            </header>
            <p>Tem certeza de que quer sair? Você vai precisar entrar de novo neste aparelho.</p>
            <div className="lb-entrar-acoes lb-modal-rodape">
              <button type="button" className="lb-botao lb-botao-secundario" onClick={() => setSair(false)} autoFocus>
                Cancelar
              </button>
              <button type="button" className="lb-botao lb-perigo" onClick={() => encerrarSessao()}>
                Sair
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Peças comuns
// ------------------------------------------------------------------
function Interruptor({ id, rotulo, descricao, ligado, onMudar, desativado = false }) {
  return (
    <div className="lb-config-opcao">
      <div>
        <label htmlFor={id}>{rotulo}</label>
        {descricao && <p id={`${id}-desc`}>{descricao}</p>}
      </div>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="lb-interruptor"
        checked={ligado}
        disabled={desativado}
        aria-describedby={descricao ? `${id}-desc` : undefined}
        onChange={(e) => onMudar(e.target.checked)}
      />
    </div>
  );
}

function Escolhas({ nome, rotulo, opcoes, valor, onMudar }) {
  return (
    <fieldset className="lb-config-escolhas">
      <legend>{rotulo}</legend>
      {opcoes.map((o) => (
        <label key={o.id} data-marcado={valor === o.id || undefined}>
          <input type="radio" name={nome} value={o.id} checked={valor === o.id} onChange={() => onMudar(o.id)} />
          <span>
            <strong>{o.nome}</strong>
            {o.descricao && <small>{o.descricao}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Retorno({ ok, erro }) {
  return (
    <>
      {ok && (
        <p className="lb-config-ok" role="status">
          {ok}
        </p>
      )}
      {erro && (
        <p className="lb-aviso-inline" role="alert">
          {erro}
        </p>
      )}
    </>
  );
}

const vitalicio = (v) => Boolean(v) && new Date(v).getUTCFullYear() >= 9000;
const dataLonga = (v) => (v ? new Date(v).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" }) : "");

function mascararEmail(email = "") {
  const [nome, dominio] = email.split("@");
  if (!dominio) return email;
  return `${"*".repeat(Math.max(3, nome.length))}@${dominio}`;
}

async function prepararFoto(arquivo) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(arquivo.type)) throw new Error("Escolha uma imagem JPG, PNG ou WebP.");
  if (arquivo.size > 5 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 5 MB.");
  const imagem = await createImageBitmap(arquivo);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const contexto = canvas.getContext("2d");
    if (!contexto) throw new Error("Não foi possível preparar a foto.");
    const lado = Math.min(imagem.width, imagem.height);
    contexto.drawImage(imagem, (imagem.width - lado) / 2, (imagem.height - lado) / 2, lado, lado, 0, 0, 256, 256);
    return canvas.toDataURL("image/png");
  } finally {
    imagem.close();
  }
}

// ------------------------------------------------------------------
// Minha conta
// ------------------------------------------------------------------
function SecaoConta({ app, usuario, onIr }) {
  const { setUsuario } = useConta();
  const eu = app.estado.eu;
  const perfil = app.meuPerfil;
  const [mostrarEmail, setMostrarEmail] = useState(false);
  const [editandoNome, setEditandoNome] = useState(false);
  const [nome, setNome] = useState(eu.nome);
  const [senhaAberta, setSenhaAberta] = useState(false);
  const [senha, setSenha] = useState({ atual: "", nova: "", confirmar: "" });
  const [ocupado, setOcupado] = useState("");
  const [ok, setOk] = useState("");
  const [erro, setErro] = useState("");
  const arquivo = useRef(null);

  async function executar(nomeAcao, acao) {
    setOcupado(nomeAcao);
    setErro("");
    setOk("");
    try {
      await acao();
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado("");
    }
  }

  function salvarNome(e) {
    e.preventDefault();
    executar("nome", async () => {
      const dados = await consultarConta();
      const resultado = await salvarDadosConta({ ...dados.perfil, nome: nome.trim() });
      setUsuario((u) => (u ? { ...u, nome: resultado.nome } : u));
      await app.recarregar();
      setEditandoNome(false);
      setOk("Nome atualizado.");
    });
  }

  function escolherFoto(e) {
    const escolhido = e.target.files?.[0];
    e.target.value = "";
    if (!escolhido) return;
    executar("foto", async () => {
      const imagem = await prepararFoto(escolhido);
      await atualizarFoto(imagem.split(",")[1]);
      setUsuario((u) => (u ? { ...u, foto: imagem } : u));
      novaVersaoFoto();
      await app.recarregar();
      setOk("Foto atualizada.");
    });
  }

  function removerFoto() {
    executar("foto", async () => {
      await atualizarFoto(null);
      setUsuario((u) => (u ? { ...u, foto: null } : u));
      novaVersaoFoto();
      await app.recarregar();
      setOk("Foto removida.");
    });
  }

  function trocarSenha(e) {
    e.preventDefault();
    if (senha.nova !== senha.confirmar) {
      setErro("A confirmação da nova senha não confere.");
      return;
    }
    executar("senha", async () => {
      await alterarSenha({ senhaAtual: senha.atual, novaSenha: senha.nova });
      setUsuario(null);
    });
  }

  return (
    <>
      <section className="lb-config-cartao" style={{ "--lb-destaque-perfil": perfil?.corDestaque ?? "#6b4ef0" }}>
        <div className="lb-config-cartao-banner" style={{ background: app.ehElite ? fundoBanner(perfil) : "#3a3550" }} />
        <div className="lb-config-cartao-topo">
          <Avatar usuario={eu} tamanho={80} presenca={app.estado.status === "invisivel" ? "offline" : app.estado.status} decoracao={app.ehElite ? perfil?.decoracao : undefined} />
          <h3>
            <NomeEstilizado nome={eu.nome} estilo={app.ehElite ? perfil?.estiloNome : null} />
            {usuario?.administrador && <SeloEquipe />}
            {app.ehElite && <SeloElite />}
          </h3>
          <button type="button" className="lb-botao" onClick={() => onIr("perfis")}>
            Editar perfil de usuário
          </button>
        </div>
        <div className="lb-config-dados">
          <div>
            <span className="lb-config-rotulo">Nome de exibição</span>
            <div className="lb-config-valor">
              {editandoNome ? (
                <form className="lb-config-linha-form" onSubmit={salvarNome}>
                  <label className="sr-only" htmlFor="lb-config-nome">
                    Novo nome
                  </label>
                  <input id="lb-config-nome" value={nome} minLength={2} maxLength={80} onChange={(e) => setNome(e.target.value)} autoFocus required />
                  <button type="submit" className="lb-botao" disabled={ocupado === "nome"}>
                    Salvar
                  </button>
                  <button type="button" className="lb-botao lb-botao-secundario" onClick={() => setEditandoNome(false)}>
                    Cancelar
                  </button>
                </form>
              ) : (
                eu.nome
              )}
            </div>
            {!editandoNome && (
              <button type="button" className="lb-botao lb-botao-secundario" onClick={() => setEditandoNome(true)}>
                Editar
              </button>
            )}
          </div>
          <div>
            <span className="lb-config-rotulo">Nome de usuário</span>
            <div className="lb-config-valor">
              {eu.nome}#{eu.id}
            </div>
          </div>
          <div>
            <span className="lb-config-rotulo">E-mail</span>
            <div className="lb-config-valor">
              {mostrarEmail ? usuario?.email : mascararEmail(usuario?.email)}{" "}
              <button type="button" className="lb-link" onClick={() => setMostrarEmail((v) => !v)}>
                {mostrarEmail ? "Esconder" : "Mostrar"}
              </button>
            </div>
          </div>
          <div>
            <span className="lb-config-rotulo">Foto</span>
            <div className="lb-config-valor">{eu.temFoto ? "Foto do ARENA" : "Sem foto (mostra as iniciais)"}</div>
            <span className="lb-config-botoes">
              <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={escolherFoto} />
              <button type="button" className="lb-botao lb-botao-secundario" onClick={() => arquivo.current?.click()} disabled={ocupado === "foto"}>
                {ocupado === "foto" ? "Enviando…" : "Trocar foto"}
              </button>
              {eu.temFoto && (
                <button type="button" className="lb-link lb-perigo" onClick={removerFoto}>
                  Remover
                </button>
              )}
            </span>
          </div>
        </div>
      </section>
      <Retorno ok={ok} erro={erro} />

      <section className="lb-config-bloco" aria-labelledby="lb-config-seguranca">
        <h3 id="lb-config-seguranca">Senha e autenticação</h3>
        {usuario?.senhaDefinida ? (
          senhaAberta ? (
            <form className="lb-config-form" onSubmit={trocarSenha}>
              <label htmlFor="lb-senha-atual">Senha atual</label>
              <input id="lb-senha-atual" type="password" autoComplete="current-password" maxLength={128} value={senha.atual} onChange={(e) => setSenha({ ...senha, atual: e.target.value })} required />
              <label htmlFor="lb-senha-nova">Nova senha</label>
              <input id="lb-senha-nova" type="password" autoComplete="new-password" minLength={12} maxLength={15} value={senha.nova} onChange={(e) => setSenha({ ...senha, nova: e.target.value })} required />
              <label htmlFor="lb-senha-confirmar">Confirmar nova senha</label>
              <input id="lb-senha-confirmar" type="password" autoComplete="new-password" minLength={12} maxLength={15} value={senha.confirmar} onChange={(e) => setSenha({ ...senha, confirmar: e.target.value })} required />
              <p className="lb-dica">De 12 a 15 caracteres, com maiúscula, número e caractere especial, sem espaços. Ao trocar, você entra de novo.</p>
              <div className="lb-config-botoes">
                <button type="button" className="lb-botao lb-botao-secundario" onClick={() => setSenhaAberta(false)}>
                  Cancelar
                </button>
                <button type="submit" className="lb-botao" disabled={ocupado === "senha"}>
                  {ocupado === "senha" ? "Trocando…" : "Trocar senha"}
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="lb-botao" onClick={() => setSenhaAberta(true)}>
              Mudar senha
            </button>
          )
        ) : (
          <p className="lb-dica">Sua conta entra pelo Google ou pela Riot. Para criar também uma senha, use “Esqueci minha senha” na tela de entrada.</p>
        )}
      </section>

      <section className="lb-config-bloco" aria-labelledby="lb-config-status">
        <h3 id="lb-config-status">Status da conta</h3>
        <div className="lb-config-status">
          <span className="lb-config-status-icone" aria-hidden="true">
            <Icone nome="check" tamanho={20} />
          </span>
          <div>
            <strong>Conta ativa</strong>
            <p>
              E-mail {usuario?.emailVerificado ? "confirmado" : "ainda não confirmado"}.
              {app.ehElite && (vitalicio(app.eliteInfo?.ate) ? " ARENA Elite vitalício." : ` ARENA Elite até ${dataLonga(app.eliteInfo?.ate)}.`)}
              {usuario?.administrador && " Você faz parte da equipe do ARENA."}
            </p>
          </div>
        </div>
      </section>

      <section className="lb-config-bloco" aria-labelledby="lb-config-dados-titulo">
        <h3 id="lb-config-dados-titulo">Seus dados</h3>
        <p className="lb-dica">Baixe uma cópia de tudo o que o ARENA guarda sobre você, em JSON (sem senhas nem códigos).</p>
        <a className="lb-botao lb-botao-secundario" href={urlMeusDados()} download>
          Baixar meus dados
        </a>
      </section>

      <section className="lb-config-bloco lb-config-perigo" aria-labelledby="lb-config-excluir">
        <h3 id="lb-config-excluir">Excluir conta</h3>
        <p className="lb-dica">A exclusão é feita na página da conta do ARENA, com a sua senha e a confirmação.</p>
        <a className="lb-botao lb-perigo" href="/configuracoes" onClick={(e) => abrirNoArena("/configuracoes") && e.preventDefault()}>
          Excluir conta
        </a>
      </section>
    </>
  );
}

// ------------------------------------------------------------------
// Perfis (editor com prévia ao vivo)
// ------------------------------------------------------------------
function SecaoPerfis({ app, onPendente, alerta, onIr }) {
  const salvo = useMemo(() => app.meuPerfil ?? {}, [app.meuPerfil]);
  const elite = app.ehElite;
  const inicial = useMemo(
    () => ({
      bio: salvo.bio ?? "",
      pronomes: salvo.pronomes ?? "",
      statusEmoji: salvo.statusEmoji ?? "",
      statusTexto: salvo.statusTexto ?? "",
      bannerDe: salvo.bannerDe ?? "",
      bannerAte: salvo.bannerAte ?? "",
      corDestaque: salvo.corDestaque ?? "",
      decoracao: salvo.decoracao ?? "nenhuma",
      tema: salvo.tema ?? "padrao",
      estiloNome: salvo.estiloNome ?? "padrao",
      efeito: salvo.efeito ?? "nenhum",
    }),
    [salvo]
  );
  const [f, setF] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const mudou = JSON.stringify(f) !== JSON.stringify(inicial);

  useEffect(() => {
    onPendente(mudou);
  }, [mudou, onPendente]);
  useEffect(() => () => onPendente(false), [onPendente]);

  const muda = (campo) => (e) => setF((x) => ({ ...x, [campo]: e?.target ? e.target.value : e }));

  async function salvar() {
    setOcupado(true);
    setErro("");
    setOk("");
    try {
      await lobby.salvarPerfil({
        bio: f.bio,
        pronomes: f.pronomes,
        statusEmoji: f.statusEmoji,
        statusTexto: f.statusTexto,
        ...(elite
          ? {
              bannerDe: f.bannerDe || null,
              bannerAte: f.bannerAte || null,
              corDestaque: f.corDestaque || null,
              decoracao: f.decoracao,
              tema: f.tema,
              estiloNome: f.estiloNome,
              efeito: f.efeito,
            }
          : {}),
      });
      await app.recarregarPerfil(app.estado.eu.id);
      setOk("Perfil salvo.");
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  const eu = app.estado.eu;
  const previa = { ...eu, ...f, elite };

  return (
    <div className="lb-config-perfis">
      <div className="lb-config-perfis-campos">
        <section className="lb-config-bloco">
          <label htmlFor="lb-p-pronomes">Pronomes</label>
          <input id="lb-p-pronomes" value={f.pronomes} maxLength={40} placeholder="ele/dele, ela/dela…" onChange={muda("pronomes")} />
          <label htmlFor="lb-p-bio">Sobre mim</label>
          <textarea id="lb-p-bio" rows={4} maxLength={190} value={f.bio} onChange={muda("bio")} placeholder="Conte um pouco sobre você" />
          <small className="lb-dica">{190 - f.bio.length} caracteres restantes · aceita a formatação do chat</small>
          <label htmlFor="lb-p-status">Status personalizado</label>
          <div className="lb-status-linha">
            <input aria-label="Emoji do status" className="lb-status-emoji" value={f.statusEmoji} maxLength={4} placeholder="🎮" onChange={muda("statusEmoji")} />
            <input id="lb-p-status" value={f.statusTexto} maxLength={60} placeholder="Ranqueando no TFT" onChange={muda("statusTexto")} />
          </div>
        </section>

        <fieldset className="lb-config-bloco lb-config-elite" disabled={!elite}>
          <legend>
            <SeloElite /> Personalização Elite
          </legend>
          {!elite && (
            <p className="lb-dica">
              Eleve seu visual com o ARENA Elite.{" "}
              <button type="button" className="lb-link" onClick={() => onIr("elite")}>
                Conhecer o Elite
              </button>
            </p>
          )}

          <span className="lb-rotulo">Cor da faixa (banner)</span>
          <div className="lb-cores">
            <label>
              Início <input type="color" value={f.bannerDe || "#6b4ef0"} onChange={muda("bannerDe")} />
            </label>
            <label>
              Fim <input type="color" value={f.bannerAte || "#ff5fa2"} onChange={muda("bannerAte")} />
            </label>
            <label>
              Destaque <input type="color" value={f.corDestaque || "#6b4ef0"} onChange={muda("corDestaque")} />
            </label>
            {(f.bannerDe || f.bannerAte || f.corDestaque) && (
              <button type="button" className="lb-link" onClick={() => setF((x) => ({ ...x, bannerDe: "", bannerAte: "", corDestaque: "" }))}>
                Tirar cores
              </button>
            )}
          </div>

          <span className="lb-rotulo">Decoração do avatar</span>
          <div className="lb-opcoes" role="radiogroup" aria-label="Decoração do avatar">
            {DECORACOES.map((d) => (
              <button key={d.id} type="button" role="radio" aria-checked={f.decoracao === d.id} className="lb-opcao" onClick={() => muda("decoracao")(d.id)}>
                <Avatar usuario={eu} tamanho={36} decoracao={d.id} />
                {d.nome}
              </button>
            ))}
          </div>

          <span className="lb-rotulo">Efeito do perfil</span>
          <div className="lb-opcoes" role="radiogroup" aria-label="Efeito do perfil">
            {EFEITOS.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={f.efeito === x.id} className="lb-opcao lb-opcao-efeito" onClick={() => muda("efeito")(x.id)}>
                <span className="lb-amostra-efeito">
                  <EfeitoPerfil efeito={x.id} />
                </span>
                {x.nome}
              </button>
            ))}
          </div>

          <span className="lb-rotulo">Estilo do nome exibido</span>
          <div className="lb-opcoes" role="radiogroup" aria-label="Estilo do nome exibido">
            {ESTILOS_NOME.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={f.estiloNome === x.id} className="lb-opcao lb-opcao-nome" onClick={() => muda("estiloNome")(x.id)}>
                <strong>
                  <NomeEstilizado nome={eu.nome.split(" ")[0]} estilo={x.id} />
                </strong>
                <small>{x.nome}</small>
              </button>
            ))}
          </div>

          <span className="lb-rotulo">Tema do app</span>
          <div className="lb-opcoes" role="radiogroup" aria-label="Tema do app">
            {TEMAS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={f.tema === t.id} className="lb-opcao" onClick={() => muda("tema")(t.id)}>
                <span className="lb-amostra-tema" style={{ background: `linear-gradient(135deg, ${t.cores[0]} 55%, ${t.cores[1]})` }} />
                {t.nome}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <aside className="lb-config-previa" aria-label="Prévia do perfil">
        <span className="lb-rotulo">Prévia</span>
        <div className="lb-cartao-perfil lb-cartao-previa" style={{ "--lb-destaque-perfil": (elite && previa.corDestaque) || "#6b4ef0" }}>
          <div className="lb-perfil-banner" style={{ background: elite ? fundoBanner({ bannerDe: f.bannerDe || null, bannerAte: f.bannerAte || null, corDestaque: f.corDestaque || null }) : "#3a3550" }} />
          {elite && <EfeitoPerfil efeito={f.efeito} />}
          <div className="lb-perfil-avatar">
            <Avatar usuario={eu} tamanho={80} presenca={app.estado.status === "invisivel" ? "offline" : app.estado.status} decoracao={elite ? f.decoracao : "nenhuma"} />
            {(f.statusEmoji || f.statusTexto) && (
              <span className="lb-balao-status">
                {f.statusEmoji} {f.statusTexto}
              </span>
            )}
          </div>
          <div className="lb-perfil-corpo">
            <h2>
              <NomeEstilizado nome={eu.nome} estilo={elite ? f.estiloNome : null} /> {elite && <SeloElite />}
            </h2>
            <p className="lb-perfil-tag">
              {eu.nome}#{eu.id}
              {f.pronomes && ` · ${f.pronomes}`} · {NOME_STATUS[app.estado.status] ?? "Disponível"}
            </p>
            {f.bio && (
              <>
                <h3>Sobre mim</h3>
                <p className="lb-perfil-bio">{f.bio}</p>
              </>
            )}
          </div>
        </div>
      </aside>

      {(mudou || ok || erro) && (
        <div className="lb-config-salvar" data-alerta={alerta % 2 === 1 ? "a" : alerta > 0 ? "b" : undefined} role="region" aria-label="Alterações do perfil">
          {mudou ? <span>Cuidado — você tem alterações que não foram salvas!</span> : <Retorno ok={ok} erro={erro} />}
          {mudou && (
            <span className="lb-config-botoes">
              <button type="button" className="lb-link" onClick={() => setF(inicial)}>
                Redefinir
              </button>
              <button type="button" className="lb-botao lb-ok" onClick={salvar} disabled={ocupado}>
                {ocupado ? "Salvando…" : "Salvar alterações"}
              </button>
            </span>
          )}
          {mudou && erro && (
            <p className="lb-aviso-inline" role="alert">
              {erro}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Privacidade e segurança
// ------------------------------------------------------------------
function SecaoPrivacidade({ app }) {
  const [dados, setDados] = useState(null);
  const [ok, setOk] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    const controle = new AbortController();
    lobby
      .privacidade(controle.signal)
      .then(setDados)
      .catch((error) => !controle.signal.aborted && setErro(mensagemErro(error)));
    return () => controle.abort();
  }, []);

  async function mudar(mudancas) {
    const novo = { ...dados, ...mudancas };
    setDados(novo);
    setErro("");
    try {
      const r = await lobby.salvarPrivacidade(novo);
      setOk(r.mensagem);
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  const bloqueados = app.estado.bloqueados ?? [];

  return (
    <>
      <section className="lb-config-bloco">
        <h3>Mensagens diretas</h3>
        {dados ? (
          <Interruptor
            id="lb-priv-dm"
            rotulo="Permitir mensagens diretas de membros dos servidores"
            descricao="Quando desligado, só amigos (ou quem já conversa com você) podem abrir uma conversa nova."
            ligado={dados.dmServidores}
            onMudar={(v) => mudar({ dmServidores: v })}
          />
        ) : (
          !erro && <p className="lb-dica" role="status">Carregando…</p>
        )}
      </section>

      {dados && (
        <section className="lb-config-bloco">
          <Escolhas
            nome="lb-priv-pedidos"
            rotulo="Quem pode te mandar pedido de amizade"
            valor={dados.pedidosDe}
            onMudar={(v) => mudar({ pedidosDe: v })}
            opcoes={[
              { id: "todos", nome: "Todos", descricao: "Qualquer pessoa do ARENA." },
              { id: "servidores", nome: "Membros dos meus servidores", descricao: "Só quem está num servidor em comum." },
              { id: "ninguem", nome: "Ninguém", descricao: "Você ainda pode mandar pedidos." },
            ]}
          />
        </section>
      )}
      <Retorno ok={ok} erro={erro} />

      <section className="lb-config-bloco">
        <h3>Pessoas bloqueadas — {bloqueados.length}</h3>
        {bloqueados.length === 0 ? (
          <p className="lb-dica">Ninguém bloqueado. Para bloquear, abra o perfil da pessoa.</p>
        ) : (
          <ul className="lb-lista-amigos">
            {bloqueados.map((u) => (
              <li key={u.id}>
                <Avatar usuario={u} tamanho={32} />
                <div className="lb-amigo-info">
                  <strong>{u.nome}</strong>
                </div>
                <button type="button" className="lb-botao lb-botao-secundario" onClick={() => lobby.desbloquear(u.id).catch((error) => setErro(mensagemErro(error)))}>
                  Desbloquear
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="lb-config-bloco">
        <h3>Seus dados no ARENA</h3>
        <p className="lb-dica">
          Veja como o ARENA trata os seus dados na{" "}
          <a href="/privacidade" target="_blank" rel="noreferrer">
            política de privacidade
          </a>
          .
        </p>
      </section>
    </>
  );
}

// ------------------------------------------------------------------
// Conexões (Google e Riot)
// ------------------------------------------------------------------
const PROVEDORES = { google: { nome: "Google", icone: "G" }, riot: { nome: "Riot Games", icone: "R" } };

function SecaoConexoes({ usuario }) {
  const { setUsuario } = useConta();
  const [plataforma, setPlataforma] = useState(null);
  const [ok, setOk] = useState("");
  const [erro, setErro] = useState("");

  useEffect(() => {
    consultarPlataforma()
      .then(setPlataforma)
      .catch(() => setPlataforma({}));
  }, []);

  const logins = usuario?.logins ?? [];
  const vinculo = (p) => logins.find((l) => l.provedor === p);
  const disponiveis = Object.keys(PROVEDORES).filter((p) => vinculo(p) || (p === "google" ? plataforma?.googleAtivo : plataforma?.riotAtivo));

  async function desvincular(p) {
    setErro("");
    try {
      const r = await desvincularLogin(p);
      setOk(r.mensagem);
      setUsuario(await consultarSessao());
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <>
      <p className="lb-dica">Vincule contas para entrar mais rápido no ARENA. Elas aparecem só para você.</p>
      {!plataforma && <p className="lb-dica" role="status">Carregando…</p>}
      {plataforma && disponiveis.length === 0 && <p className="lb-dica">Nenhuma conexão disponível neste servidor do ARENA.</p>}
      <ul className="lb-config-conexoes">
        {disponiveis.map((p) => (
          <li key={p}>
            <span className="lb-config-conexao-icone" data-provedor={p} aria-hidden="true">
              {PROVEDORES[p].icone}
            </span>
            <div>
              <strong>{PROVEDORES[p].nome}</strong>
              <small>{vinculo(p) ? `Conectada: ${vinculo(p).rotulo}` : "Não conectada"}</small>
            </div>
            {vinculo(p) ? (
              <button type="button" className="lb-botao lb-botao-secundario" onClick={() => desvincular(p)}>
                Desconectar
              </button>
            ) : (
              <a className="lb-botao" href={urlLoginExterno(p, { vincular: true, voltar: "/lobby" })}>
                Conectar
              </a>
            )}
          </li>
        ))}
      </ul>
      <Retorno ok={ok} erro={erro} />
    </>
  );
}

// ------------------------------------------------------------------
// Impulsos de servidor e presentes
// ------------------------------------------------------------------
function SecaoImpulsos({ app, onIr }) {
  const info = app.eliteInfo;
  const usados = info?.impulsos?.usados ?? 0;
  const total = info?.impulsos?.total ?? 0;
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const meus = info?.impulsos?.servidores ?? [];

  async function acao(fn) {
    setErro("");
    setOk("");
    try {
      const r = await fn();
      setOk(r?.mensagem ?? "Pronto.");
      await app.recarregarElite();
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  return (
    <>
      <section className="lb-config-bloco lb-config-impulsos">
        <div className="lb-config-impulsos-topo">
          <Icone nome="foguete" tamanho={34} />
          <div>
            <strong>
              {usados} de {total} impulsos em uso
            </strong>
            <p className="lb-dica">Cada assinante Elite tem 2 impulsos. Com 2, 7 e 14 impulsos o servidor sobe de nível e ganha mais vagas de emoji.</p>
          </div>
        </div>
        {!app.ehElite && (
          <button type="button" className="lb-botao lb-botao-elite" onClick={() => onIr("elite")}>
            Ganhar impulsos com o Elite
          </button>
        )}
      </section>

      {meus.length > 0 && (
        <section className="lb-config-bloco">
          <h3>Servidores que você impulsiona</h3>
          <ul className="lb-lista-amigos">
            {meus.map((s, i) => (
              <li key={`${s.servidorId}-${i}`}>
                <span className="lb-config-icone-servidor" aria-hidden="true">
                  <Icone nome="foguete" tamanho={16} />
                </span>
                <div className="lb-amigo-info">
                  <strong>{s.nome}</strong>
                </div>
                <button type="button" className="lb-botao lb-botao-secundario" onClick={() => acao(() => lobby.removerImpulso(s.servidorId))}>
                  Remover impulso
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {app.ehElite && usados < total && (
        <section className="lb-config-bloco">
          <h3>Impulsionar um servidor</h3>
          {app.estado.servidores.length === 0 && <p className="lb-dica">Entre ou crie um servidor primeiro.</p>}
          <ul className="lb-lista-amigos">
            {app.estado.servidores.map((s) => (
              <li key={s.id}>
                <span className="lb-config-icone-servidor" style={{ boxShadow: `inset 0 0 0 2px ${s.cor}` }} aria-hidden="true">
                  {s.nome.slice(0, 2).toUpperCase()}
                </span>
                <div className="lb-amigo-info">
                  <strong>{s.nome}</strong>
                </div>
                <button type="button" className="lb-botao" onClick={() => acao(() => lobby.impulsionar(s.id))}>
                  Impulsionar
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Retorno ok={ok} erro={erro} />
    </>
  );
}

function SecaoPresentes({ app, usuario, onIr }) {
  const [codigo, setCodigo] = useState("");
  const [ok, setOk] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function resgatar(e) {
    e.preventDefault();
    setOcupado(true);
    setErro("");
    setOk("");
    try {
      const r = await apiElite.resgatar(codigo.trim());
      setOk(r.mensagem);
      setCodigo("");
      await app.recarregarElite();
    } catch (error) {
      setErro(mensagemErro(error));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <section className="lb-config-bloco">
        <h3>Resgatar código de presente</h3>
        <form className="lb-config-linha-form" onSubmit={resgatar}>
          <label className="sr-only" htmlFor="lb-config-codigo">
            Código de presente
          </label>
          <input
            id="lb-config-codigo"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            maxLength={24}
            autoComplete="off"
            required
          />
          <button type="submit" className="lb-botao lb-botao-elite" disabled={ocupado}>
            Resgatar
          </button>
        </form>
        <Retorno ok={ok} erro={erro} />
      </section>
      {usuario?.administrador && (
        <section className="lb-config-bloco">
          <h3>Gerar presentes</h3>
          <p className="lb-dica">Como administrador, você gera códigos e concede o Elite na área de administração da página do Elite.</p>
          <button type="button" className="lb-botao lb-botao-secundario" onClick={() => onIr("elite")}>
            Abrir administração do Elite
          </button>
        </section>
      )}
    </>
  );
}

// ------------------------------------------------------------------
// Aparência, acessibilidade, voz, notificações e atalhos
// ------------------------------------------------------------------
function SecaoAparencia({ app, onIr }) {
  const prefs = usePreferenciasLobby();
  return (
    <>
      <section className="lb-config-bloco">
        <Escolhas
          nome="lb-densidade"
          rotulo="Exibição das mensagens"
          valor={prefs.densidade}
          onMudar={(v) => salvarPreferenciasLobby({ densidade: v })}
          opcoes={[
            { id: "confortavel", nome: "Confortável", descricao: "Moderno, bonito e fácil de ler." },
            { id: "compacta", nome: "Compacta", descricao: "Mais mensagens na tela de uma vez." },
          ]}
        />
      </section>
      <section className="lb-config-bloco">
        <label htmlFor="lb-fonte-chat">
          Tamanho da fonte do chat: <strong>{prefs.fonteChat}px</strong>
        </label>
        <input
          id="lb-fonte-chat"
          type="range"
          min={12}
          max={20}
          step={1}
          value={prefs.fonteChat}
          onChange={(e) => salvarPreferenciasLobby({ fonteChat: Number(e.target.value) })}
        />
        <div className="lb-config-amostra-chat" style={{ fontSize: `${prefs.fonteChat}px` }}>
          <strong>{app.estado.eu.nome}</strong>
          <p>Olha só como as mensagens vão ficar com esse tamanho.</p>
        </div>
      </section>
      <section className="lb-config-bloco">
        <h3>
          Tema do app <SeloElite />
        </h3>
        <p className="lb-dica">
          {app.ehElite ? "O tema fica no seu perfil e vale em todos os aparelhos." : "Os temas de cores são do ARENA Elite."}{" "}
          <button type="button" className="lb-link" onClick={() => onIr(app.ehElite ? "perfis" : "elite")}>
            {app.ehElite ? "Escolher o tema em Perfis" : "Conhecer o Elite"}
          </button>
        </p>
      </section>
    </>
  );
}

function SecaoAcessibilidade() {
  const [prefs, setPrefs] = useState(carregarPreferencias);
  const mudar = (mudancas) => {
    const novo = { ...prefs, ...mudancas };
    setPrefs(novo);
    salvarPreferencias(novo);
  };
  return (
    <>
      <p className="lb-dica">Valem para o Lobby e para o site do ARENA neste aparelho.</p>
      <section className="lb-config-bloco">
        <Escolhas
          nome="lb-acess-texto"
          rotulo="Tamanho do texto"
          valor={prefs.texto}
          onMudar={(v) => mudar({ texto: v })}
          opcoes={[
            { id: "menor", nome: "Menor" },
            { id: "padrao", nome: "Padrão" },
            { id: "grande", nome: "Grande" },
            { id: "maior", nome: "Maior" },
          ]}
        />
      </section>
      <section className="lb-config-bloco">
        <Interruptor id="lb-acess-movimento" rotulo="Reduzir movimento" descricao="Diminui animações, como as decorações e os efeitos de perfil." ligado={prefs.movimento} onMudar={(v) => mudar({ movimento: v })} />
        <Interruptor id="lb-acess-contraste" rotulo="Alto contraste" descricao="Aumenta o contraste das cores do site." ligado={prefs.contraste} onMudar={(v) => mudar({ contraste: v })} />
        <Interruptor id="lb-acess-links" rotulo="Sempre sublinhar links" ligado={prefs.links} onMudar={(v) => mudar({ links: v })} />
        <Interruptor id="lb-acess-leitura" rotulo="Espaçamento de leitura" descricao="Mais espaço entre linhas e letras." ligado={prefs.leitura} onMudar={(v) => mudar({ leitura: v })} />
      </section>
    </>
  );
}

function SecaoVoz({ app }) {
  const prefs = usePreferenciasLobby();
  const [aparelhos, setAparelhos] = useState({ audioinput: [], audiooutput: [], videoinput: [] });
  const [testando, setTestando] = useState(false);
  const [nivel, setNivel] = useState(0);
  const [cameraTeste, setCameraTeste] = useState(null);
  const [erro, setErro] = useState("");
  const video = useRef(null);
  const saidaSuportada = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

  async function listar() {
    try {
      const lista = await navigator.mediaDevices.enumerateDevices();
      const grupos = { audioinput: [], audiooutput: [], videoinput: [] };
      lista.forEach((d) => d.deviceId && grupos[d.kind]?.push(d));
      setAparelhos(grupos);
    } catch {
      setErro("Este navegador não lista os dispositivos.");
    }
  }

  useEffect(() => {
    const t = window.setTimeout(listar, 0);
    navigator.mediaDevices?.addEventListener?.("devicechange", listar);
    return () => {
      window.clearTimeout(t);
      navigator.mediaDevices?.removeEventListener?.("devicechange", listar);
    };
  }, []);

  // Teste do microfone: barra de volume ao vivo.
  useEffect(() => {
    if (!testando) return undefined;
    let parar = false;
    let stream = null;
    let contexto = null;
    let quadro = 0;
    navigator.mediaDevices
      .getUserMedia({ audio: audioDoMicrofone(prefs), video: false })
      .then((s) => {
        if (parar) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        listar();
        contexto = new AudioContext();
        const analisador = contexto.createAnalyser();
        analisador.fftSize = 512;
        contexto.createMediaStreamSource(s).connect(analisador);
        const dados = new Uint8Array(analisador.fftSize);
        const medir = () => {
          analisador.getByteTimeDomainData(dados);
          let pico = 0;
          for (const v of dados) pico = Math.max(pico, Math.abs(v - 128));
          setNivel(Math.min(100, Math.round((pico / 128) * 160)));
          quadro = requestAnimationFrame(medir);
        };
        medir();
      })
      .catch(() => {
        setErro("Não foi possível usar o microfone. Confira a permissão do navegador.");
        setTestando(false);
      });
    return () => {
      parar = true;
      cancelAnimationFrame(quadro);
      stream?.getTracks().forEach((t) => t.stop());
      contexto?.close().catch(() => null);
      setNivel(0);
    };
  }, [testando, prefs]);

  async function testarCamera() {
    if (cameraTeste) {
      cameraTeste.getTracks().forEach((t) => t.stop());
      setCameraTeste(null);
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: prefs.camera ? { deviceId: { ideal: prefs.camera } } : true, audio: false });
      setCameraTeste(s);
      listar();
    } catch {
      setErro("Não foi possível usar a câmera. Confira a permissão do navegador.");
    }
  }

  useEffect(() => {
    if (video.current) video.current.srcObject = cameraTeste;
    return undefined;
  }, [cameraTeste]);

  useEffect(() => () => cameraTeste?.getTracks().forEach((t) => t.stop()), [cameraTeste]);

  const nomeDe = (d, i, tipo) => d.label || `${tipo} ${i + 1}`;
  const qualidade = app.ehElite ? "1920×1080 a 60 fps (Elite)" : "1280×720 a 30 fps";

  return (
    <>
      <section className="lb-config-bloco lb-config-grade">
        <div>
          <label htmlFor="lb-voz-entrada">Dispositivo de entrada</label>
          <select id="lb-voz-entrada" value={prefs.microfone} onChange={(e) => salvarPreferenciasLobby({ microfone: e.target.value })}>
            <option value="">Padrão do sistema</option>
            {aparelhos.audioinput.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {nomeDe(d, i, "Microfone")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="lb-voz-saida">Dispositivo de saída</label>
          <select id="lb-voz-saida" value={prefs.saida} disabled={!saidaSuportada} onChange={(e) => salvarPreferenciasLobby({ saida: e.target.value })}>
            <option value="">Padrão do sistema</option>
            {aparelhos.audiooutput.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {nomeDe(d, i, "Alto-falante")}
              </option>
            ))}
          </select>
          {!saidaSuportada && <small className="lb-dica">Este navegador usa sempre a saída padrão.</small>}
        </div>
      </section>
      {aparelhos.audioinput.length > 0 && !aparelhos.audioinput[0].label && (
        <p className="lb-dica">Os nomes dos dispositivos aparecem depois que você permite o microfone (use o teste abaixo).</p>
      )}

      <section className="lb-config-bloco">
        <h3>Teste de microfone</h3>
        <div className="lb-config-teste">
          <button type="button" className="lb-botao" onClick={() => setTestando((v) => !v)} aria-pressed={testando}>
            {testando ? "Parar o teste" : "Vamos checar"}
          </button>
          <div className="lb-medidor" role="meter" aria-label="Volume do microfone" aria-valuemin={0} aria-valuemax={100} aria-valuenow={nivel}>
            <span style={{ width: `${nivel}%` }} />
          </div>
        </div>
        <p className="lb-dica">{testando ? "Fale algo: a barra deve se mexer." : "Com problemas no microfone? Comece um teste e fale algo."}</p>
      </section>

      <section className="lb-config-bloco">
        <h3>Processamento de voz</h3>
        <Interruptor id="lb-voz-ruido" rotulo="Supressão de ruído" descricao="Tira o barulho de fundo (teclado, ventilador)." ligado={prefs.supressaoRuido} onMudar={(v) => salvarPreferenciasLobby({ supressaoRuido: v })} />
        <Interruptor id="lb-voz-eco" rotulo="Cancelamento de eco" descricao="Evita que os outros ouçam o próprio eco." ligado={prefs.cancelamentoEco} onMudar={(v) => salvarPreferenciasLobby({ cancelamentoEco: v })} />
        <Interruptor id="lb-voz-ganho" rotulo="Controle automático de ganho" descricao="Ajusta o volume da sua voz sozinho." ligado={prefs.ganhoAutomatico} onMudar={(v) => salvarPreferenciasLobby({ ganhoAutomatico: v })} />
        <p className="lb-dica">Valem a partir da próxima vez que você entrar numa chamada.</p>
      </section>

      <section className="lb-config-bloco">
        <h3>Vídeo</h3>
        <label htmlFor="lb-voz-camera">Câmera</label>
        <select id="lb-voz-camera" value={prefs.camera} onChange={(e) => salvarPreferenciasLobby({ camera: e.target.value })}>
          <option value="">Padrão do sistema</option>
          {aparelhos.videoinput.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {nomeDe(d, i, "Câmera")}
            </option>
          ))}
        </select>
        <div className="lb-config-video">
          {cameraTeste ? <video ref={video} autoPlay playsInline muted aria-label="Prévia da câmera" /> : <Icone nome="video" tamanho={40} />}
        </div>
        <button type="button" className="lb-botao lb-botao-secundario" onClick={testarCamera}>
          {cameraTeste ? "Parar a prévia" : "Testar vídeo"}
        </button>
      </section>

      <section className="lb-config-bloco">
        <h3>Transmissão de tela</h3>
        <p>
          Sua qualidade: <strong>{qualidade}</strong>.
        </p>
      </section>
      {erro && (
        <p className="lb-aviso-inline" role="alert">
          {erro}
        </p>
      )}
    </>
  );
}

function SecaoNotificacoes() {
  const prefs = usePreferenciasLobby();
  const suportado = typeof window !== "undefined" && "Notification" in window;
  const [permissao, setPermissao] = useState(suportado ? Notification.permission : "denied");

  async function pedir() {
    if (!suportado) return;
    setPermissao(await Notification.requestPermission());
  }

  return (
    <>
      <section className="lb-config-bloco">
        <Interruptor
          id="lb-not-desktop"
          rotulo="Ativar notificações na área de trabalho"
          descricao={
            !suportado
              ? "Este navegador não mostra notificações."
              : permissao === "granted"
                ? "Aparecem quando o Lobby não está na tela."
                : permissao === "denied"
                  ? "O navegador bloqueou as notificações do ARENA. Libere nas configurações do site."
                  : "O navegador ainda vai pedir a sua permissão."
          }
          ligado={prefs.notificacoesDesktop && permissao === "granted"}
          desativado={!suportado || permissao === "denied"}
          onMudar={(v) => {
            salvarPreferenciasLobby({ notificacoesDesktop: v });
            if (v && permissao === "default") pedir();
          }}
        />
        {suportado && permissao === "default" && (
          <button type="button" className="lb-botao lb-botao-secundario" onClick={pedir}>
            Permitir notificações
          </button>
        )}
      </section>

      <section className="lb-config-bloco">
        <Escolhas
          nome="lb-not-servidores"
          rotulo="Mensagens dos servidores"
          valor={prefs.servidores}
          onMudar={(v) => salvarPreferenciasLobby({ servidores: v })}
          opcoes={[
            { id: "todas", nome: "Todas as mensagens" },
            { id: "mencoes", nome: "Só quando me mencionam (@)", descricao: "Recomendado." },
            { id: "nada", nome: "Nada" },
          ]}
        />
        <p className="lb-dica">Mensagens diretas sempre avisam (a não ser que a conversa esteja silenciada ou você esteja Ocupado).</p>
      </section>

      <section className="lb-config-bloco">
        <h3>Sons</h3>
        <Interruptor id="lb-not-som" rotulo="Som de mensagem" ligado={prefs.somMensagem} onMudar={(v) => salvarPreferenciasLobby({ somMensagem: v })} />
        <Interruptor id="lb-not-chamada" rotulo="Toque de chamada" ligado={prefs.somChamada} onMudar={(v) => salvarPreferenciasLobby({ somChamada: v })} />
      </section>
    </>
  );
}

const ATALHOS = [
  ["Ctrl + K", "Troca rápida: ir para qualquer conversa, canal ou servidor"],
  ["↑", "Editar a sua última mensagem (com a caixa vazia)"],
  ["Enter", "Enviar a mensagem"],
  ["Shift + Enter", "Pular linha na mensagem"],
  ["Esc", "Cancelar resposta, edição, enquete ou fechar janelas"],
  ["Enter (editando)", "Salvar a mensagem editada"],
  ["Ctrl + V", "Colar uma imagem para enviar"],
  ["Shift + F10", "Abrir o menu de opções do item focado (como o botão direito)"],
  ["Tab / Shift + Tab", "Andar pelos botões e campos"],
];

function SecaoAtalhos() {
  return (
    <section className="lb-config-bloco">
      <table className="lb-config-atalhos">
        <caption className="sr-only">Atalhos de teclado</caption>
        <tbody>
          {ATALHOS.map(([tecla, acao]) => (
            <tr key={tecla}>
              <th scope="row">{acao}</th>
              <td>
                {tecla.split(" + ").map((t, i) => (
                  <span key={t}>
                    {i > 0 && " + "}
                    <kbd>{t}</kbd>
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
