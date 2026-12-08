import { Suspense, lazy, useEffect } from "react";
import AvisoAtualizacaoApp from "./components/app/AvisoAtualizacaoApp";
import { abrirNoArena, ehPaginaDoLobby, useAppLobby } from "./lobby/appLobby";
import {
  BrowserRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";

import Inicio from "./pages/inicio/Inicio";
import { AvisoVerificacao } from "./components/conta/LoginExterno";

import Cabecalho from "./components/layout/Cabecalho";
import RodapeArena from "./components/layout/RodapeArena";
import SomenteVisitante from "./components/layout/SomenteVisitante";
import { ContaProvider } from "./context/ContaContext";
import LimiteDeErro from "./components/layout/LimiteDeErro";
import ChatSuporte from "./components/suporte/ChatSuporte";
import PaginaNaoEncontrada from "./pages/institucional/PaginaNaoEncontrada";

// Cada página é baixada só quando a pessoa abre (site inicial mais leve).
const Campeonatos = lazy(() => import("./pages/campeonatos/Campeonatos"));
const NovoCampeonato = lazy(() => import("./pages/campeonatos/NovoCampeonato"));
const DetalhesCampeonato = lazy(() => import("./pages/campeonatos/DetalhesCampeonato"));
const Cadastro = lazy(() => import("./pages/conta/Cadastro"));
const Login = lazy(() => import("./pages/conta/Login"));
const Perfil = lazy(() => import("./pages/conta/Perfil"));
const NovaEquipe = lazy(() => import("./pages/equipes/NovaEquipe"));
const Equipes = lazy(() => import("./pages/equipes/Equipes"));
const DetalhesEquipe = lazy(() => import("./pages/equipes/DetalhesEquipe"));
const TimeArena = lazy(() => import("./pages/equipes/TimeArena"));
const PaginaArena = lazy(() => import("./pages/institucional/PaginaArena"));
const Servicos = lazy(() => import("./pages/institucional/Servicos"));
const Contato = lazy(() => import("./pages/institucional/Contato"));
const Aplicativo = lazy(() => import("./pages/institucional/Aplicativo"));
const ChamadoSuporte = lazy(() => import("./pages/institucional/ChamadoSuporte"));
const Torneios = lazy(() => import("./pages/campeonatos/Torneios"));
const InscricaoTorneio = lazy(() => import("./pages/campeonatos/InscricaoTorneio"));
const ClassificacaoLiga = lazy(() => import("./pages/campeonatos/ClassificacaoLiga"));
const Campeoes = lazy(() => import("./pages/lol/Campeoes"));
const DraftArena = lazy(() => import("./pages/draft/DraftArena"));
const HistoricoDrafts = lazy(() => import("./pages/draft/HistoricoDrafts"));
const PartidaArena = lazy(() => import("./pages/campeonatos/PartidaArena"));
const PerfilJogador = lazy(() => import("./pages/competitivo/PerfilJogador"));
const Rankings = lazy(() => import("./pages/competitivo/Rankings"));
const Administracao = lazy(() => import("./pages/admin/Administracao"));
const PaginaLegal = lazy(() => import("./pages/institucional/PaginaLegal"));
const EsqueciSenha = lazy(() => import("./pages/conta/RecuperarSenha").then((m) => ({ default: m.EsqueciSenha })));
const RedefinirSenha = lazy(() => import("./pages/conta/RecuperarSenha").then((m) => ({ default: m.RedefinirSenha })));
const Coach = lazy(() => import("./pages/lol/Coach"));
const Blog = lazy(() => import("./pages/conteudo/Blog"));
const BlogEditor = lazy(() => import("./pages/conteudo/Blog").then((m) => ({ default: m.BlogEditor })));
const BlogPost = lazy(() => import("./pages/conteudo/Blog").then((m) => ({ default: m.BlogPost })));
const Transmissoes = lazy(() => import("./pages/conteudo/Transmissoes"));
const Academia = lazy(() => import("./pages/conteudo/Academia"));
const CursoAcademia = lazy(() => import("./pages/conteudo/Academia").then((m) => ({ default: m.CursoAcademia })));
const Analise = lazy(() => import("./pages/competitivo/Analise"));
const VerificarEmail = lazy(() => import("./pages/conta/VerificarEmail"));
const DraftRapido = lazy(() => import("./pages/draft/DraftRapido"));
const SalaDraft = lazy(() => import("./pages/draft/DraftRapido").then((m) => ({ default: m.SalaDraft })));
const LobbyApp = lazy(() => import("./lobby/LobbyApp"));
const BibliotecaTft = lazy(() => import("./pages/tft/BibliotecaTft"));
const MontadorTft = lazy(() => import("./pages/tft/MontadorTft"));
const ClassificacaoTft = lazy(() => import("./pages/tft/TorneiosTft"));
const InscricaoTft = lazy(() => import("./pages/tft/TorneiosTft").then((m) => ({ default: m.InscricaoTft })));

import "./styles/App.css";
import "./styles/VisualArena.css";
import "./styles/EstruturaArena.css";
import "./styles/ServicosContato.css";
import "./pages/campeonatos/Torneios.css";
import "./styles/GestaoArena.css";
import "./styles/LolArena.css";
import "./styles/PlataformaArena.css";

export default function App() {
  return (
    <BrowserRouter>
      <ContaProvider>
        <ForaDoLobby>
          <Cabecalho />
          <AvisoVerificacao />
        </ForaDoLobby>

        <LimiteDeErro>
        <Suspense fallback={<CarregandoPagina />}>
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/lobby/*" element={<LobbyApp />} />

          <Route
            path="/dashboard"
            element={<PaginaArena tipo="dashboard" />}
          />

          <Route path="/time" element={<TimeArena />} />

          <Route path="/blog" element={<Blog />} />
          <Route path="/blog/novo" element={<BlogEditor />} />
          <Route path="/blog/editar/:id" element={<BlogEditor />} />
          <Route path="/blog/:slug" element={<BlogPost />} />

          <Route path="/coach" element={<Coach />} />
          <Route path="/coach/:campeaoId" element={<Coach />} />
          <Route path="/transmissoes" element={<Transmissoes />} />
          <Route path="/academia" element={<Academia />} />
          <Route path="/academia/:slug" element={<CursoAcademia />} />
          <Route path="/academia/:slug/:aula" element={<CursoAcademia />} />
          <Route path="/analise" element={<Analise />} />
          <Route path="/analise/:id" element={<Analise />} />
          <Route path="/verificar-email" element={<VerificarEmail />} />
          <Route path="/draft" element={<DraftRapido />} />
          <Route path="/draft/:id" element={<SalaDraft />} />

          <Route path="/servicos" element={<Servicos />} />

          <Route path="/rankings" element={<Rankings />} />

          <Route path="/contato" element={<Contato />} />
          <Route path="/aplicativo" element={<Aplicativo />} />
          <Route path="/suporte/chamado/:numero" element={<ChamadoSuporte />} />

          <Route path="/perfil" element={<Perfil />} />

          <Route
            path="/configuracoes"
            element={<Perfil />}
          />

          <Route
            path="/privacidade"
            element={<PaginaLegal tipo="privacidade" />}
          />

          <Route
            path="/termos"
            element={<PaginaLegal tipo="termos" />}
          />

          <Route
            path="/campeonatos"
            element={<Campeonatos />}
          />

          <Route
            path="/campeonatos/novo"
            element={<NovoCampeonato />}
          />

          <Route
            path="/campeonatos/:id"
            element={<DetalhesCampeonato />}
          />

          <Route
            path="/cadastro"
            element={
              <SomenteVisitante>
                <Cadastro />
              </SomenteVisitante>
            }
          />

          <Route
            path="/login"
            element={
              <SomenteVisitante>
                <Login />
              </SomenteVisitante>
            }
          />

          <Route path="/equipes" element={<Equipes />} />

          <Route
            path="/equipes/nova"
            element={<NovaEquipe />}
          />

          <Route
            path="/equipes/:id"
            element={<DetalhesEquipe />}
          />

          <Route path="/torneios" element={<Torneios />} />

          <Route
            path="/torneios/lol/inscricao"
            element={<InscricaoTorneio />}
          />

          <Route
            path="/torneios/lol/classificacao"
            element={<ClassificacaoLiga />}
          />

          <Route path="/campeoes" element={<Campeoes />} />
          <Route path="/tft" element={<BibliotecaTft />} />
          <Route path="/tft/montador" element={<MontadorTft />} />
          <Route path="/tft/composicoes/:id" element={<MontadorTft />} />
          <Route path="/torneios/tft/classificacao" element={<ClassificacaoTft />} />
          <Route path="/torneios/tft/inscricao" element={<InscricaoTft />} />

          <Route path="/drafts" element={<HistoricoDrafts />} />

          <Route path="/drafts/:id" element={<DraftArena />} />

          <Route
            path="/campeonatos/:id/partidas/:partidaId"
            element={<PartidaArena />}
          />

          <Route path="/jogadores/:id" element={<PerfilJogador />} />

          <Route path="/admin" element={<Administracao />} />

          <Route
            path="/esqueci-senha"
            element={
              <SomenteVisitante>
                <EsqueciSenha />
              </SomenteVisitante>
            }
          />

          <Route path="/redefinir-senha" element={<RedefinirSenha />} />

          <Route
            path="*"
            element={<PaginaNaoEncontrada />}
          />
        </Routes>
        </Suspense>
        </LimiteDeErro>

        <ForaDoLobby>
          <RodapeArena />
          <ChatSuporte />
        </ForaDoLobby>
        <AvisoAtualizacaoApp />
        <GuardaAppLobby />
      </ContaProvider>
    </BrowserRouter>
  );
}
// No app separado ARENA Lobby, só o bate-papo (e entrar/cadastrar) abre ali;
// as outras páginas abrem no ARENA e o app volta para o Lobby.
function GuardaAppLobby() {
  const noApp = useAppLobby();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!noApp || ehPaginaDoLobby(pathname)) return;
    if (pathname !== "/") abrirNoArena(pathname + search);
    navigate("/lobby", { replace: true });
  }, [noApp, pathname, search, navigate]);
  return null;
}

// O Lobby tem layout próprio (estilo Discord): sem o cabeçalho, o rodapé e
// o chat de suporte do site.
function ForaDoLobby({ children }) {
  const { pathname } = useLocation();
  return pathname === "/lobby" || pathname.startsWith("/lobby/") ? null : children;
}

function CarregandoPagina() {
  return (
    <main className="conteudo ar-carregando-pagina" aria-busy="true">
      <span className="ar-girador" aria-hidden="true" />
      <p role="status">Carregando...</p>
    </main>
  );
}
