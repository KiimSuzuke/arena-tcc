import { Link } from "react-router";
import { useEffect, useState } from "react";
import { useConta } from "../../context/ContaContext";
import { consultarStatusAdmin } from "../../services/JogadoresService";
import { CardsServicos } from "../equipes/TimeArena";

const paginas = {
  rankings: {
    titulo: "Rankings",
    texto:
      "O ranking competitivo está em desenvolvimento. As classificações serão exibidas quando houver uma integração com resultados reais.",
  },
  contato: {
    titulo: "Contato",
    texto:
      "O canal oficial de atendimento do ARENA ainda está sendo preparado.",
  },
  privacidade: {
    titulo: "Política de Privacidade",
    texto:
      "A política de privacidade do ARENA ainda está em elaboração.",
  },
  termos: {
    titulo: "Termos de Uso",
    texto:
      "Os termos de uso do ARENA ainda estão em elaboração.",
  },
};

function LinkAdministracao() {
  const [administrador, setAdministrador] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    consultarStatusAdmin(controller.signal)
      .then((dados) => setAdministrador(dados.administrador))
      .catch(() => setAdministrador(false));

    return () => controller.abort();
  }, []);

  return administrador ? <Link to="/admin">Administração ↗</Link> : null;
}

export default function PaginaArena({ tipo }) {
  const { usuario, carregando, erroSessao } = useConta();

  if (tipo === "servicos") {
    return (
      <main className="ar-pagina ar-estrelado">
        <h1 className="ar-titulo">Nossos Serviços</h1>
        <CardsServicos />
      </main>
    );
  }

  if (tipo === "dashboard" || tipo === "configuracoes") {
    return (
      <main className="ar-pagina ar-estrelado">
        <h1 className="ar-titulo">
          {tipo === "dashboard" ? "Meu Dashboard" : "Configurações"}
        </h1>

        <div className="ar-painel-pagina">
          {carregando ? (
            <p role="status">Verificando sessão...</p>
          ) : erroSessao ? (
            <p role="alert">{erroSessao}</p>
          ) : !usuario ? (
            <>
              <p>Entre na sua conta para acessar esta página.</p>
              <Link to="/login" className="botao-primario">
                Entrar
              </Link>
            </>
          ) : tipo === "dashboard" ? (
            <>
              <h2>Olá, {usuario.nome}.</h2>
              <p>Escolha o que deseja acessar no ARENA.</p>

              <div className="ar-atalhos">
                <Link to="/perfil">Minha conta ↗</Link>
                <Link to="/equipes">Explorar equipes ↗</Link>
                <Link to="/equipes/nova">Criar equipe ↗</Link>
                <Link to="/campeonatos">Explorar torneios ↗</Link>
                <Link to="/campeonatos/novo">Criar campeonato ↗</Link>
                <Link to={`/jogadores/${usuario.id}`}>Meu perfil público ↗</Link>
                <Link to="/campeoes">Biblioteca de campeões ↗</Link>
                <Link to="/drafts">Drafts ↗</Link>
                <Link to="/rankings">Rankings ↗</Link>
                <Link to="/analise">Minha análise ↗</Link>
                <Link to="/academia">Academia ↗</Link>
                <Link to="/coach">Coach ↗</Link>
                <Link to="/transmissoes">Transmissões ↗</Link>
                {!usuario.emailVerificado && <Link to="/verificar-email">Confirmar e-mail ↗</Link>}
                <LinkAdministracao />
              </div>
            </>
          ) : (
            <>
              <h2>Personalização da conta</h2>
              <p>
                A alteração da sua foto está disponível na página
                Minha Conta. Outras configurações serão adicionadas
                nas próximas etapas.
              </p>
              <Link to="/perfil" className="botao-primario">
                Personalizar meu perfil
              </Link>
            </>
          )}
        </div>
      </main>
    );
  }

  const pagina = paginas[tipo];

  return (
    <main className="ar-pagina ar-estrelado">
      <h1 className="ar-titulo">{pagina.titulo}</h1>

      <div className="ar-painel-pagina">
        <span className="ar-planejado">Em desenvolvimento</span>
        <p>{pagina.texto}</p>

        <Link to="/" className="botao-secundario">
          Voltar ao início
        </Link>
      </div>
    </main>
  );
}