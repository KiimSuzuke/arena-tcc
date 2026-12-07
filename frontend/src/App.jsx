import { Suspense, lazy } from "react";
import {
  BrowserRouter,
  Route,
  Routes,
} from "react-router";

import Inicio from "./pages/Inicio";
import { AvisoVerificacao } from "./components/LoginExterno";

import Cabecalho from "./components/Cabecalho";
import RodapeArena from "./components/RodapeArena";
import SomenteVisitante from "./components/SomenteVisitante";
import { ContaProvider } from "./context/ContaContext";
import LimiteDeErro from "./components/LimiteDeErro";
import ChatSuporte from "./components/ChatSuporte";
import PaginaNaoEncontrada from "./pages/PaginaNaoEncontrada";

// Cada página é baixada só quando a pessoa abre (site inicial mais leve).
const Campeonatos = lazy(() => import("./pages/Campeonatos"));
const NovoCampeonato = lazy(() => import("./pages/NovoCampeonato"));
const DetalhesCampeonato = lazy(() => import("./pages/DetalhesCampeonato"));
const Cadastro = lazy(() => import("./pages/Cadastro"));
const Login = lazy(() => import("./pages/Login"));
const Perfil = lazy(() => import("./pages/Perfil"));
const NovaEquipe = lazy(() => import("./pages/NovaEquipe"));
const Equipes = lazy(() => import("./pages/Equipes"));
const DetalhesEquipe = lazy(() => import("./pages/DetalhesEquipe"));
const TimeArena = lazy(() => import("./pages/TimeArena"));
const PaginaArena = lazy(() => import("./pages/PaginaArena"));
const Servicos = lazy(() => import("./pages/Servicos"));
const Contato = lazy(() => import("./pages/Contato"));
const Torneios = lazy(() => import("./pages/Torneios"));
const InscricaoTorneio = lazy(() => import("./pages/InscricaoTorneio"));
const ClassificacaoLiga = lazy(() => import("./pages/ClassificacaoLiga"));
const Campeoes = lazy(() => import("./pages/Campeoes"));
const DraftArena = lazy(() => import("./pages/DraftArena"));
const HistoricoDrafts = lazy(() => import("./pages/HistoricoDrafts"));
const PartidaArena = lazy(() => import("./pages/PartidaArena"));
const PerfilJogador = lazy(() => import("./pages/PerfilJogador"));
const Rankings = lazy(() => import("./pages/Rankings"));
const Administracao = lazy(() => import("./pages/Administracao"));
const PaginaLegal = lazy(() => import("./pages/PaginaLegal"));
const EsqueciSenha = lazy(() => import("./pages/RecuperarSenha").then((m) => ({ default: m.EsqueciSenha })));
const RedefinirSenha = lazy(() => import("./pages/RecuperarSenha").then((m) => ({ default: m.RedefinirSenha })));
const Coach = lazy(() => import("./pages/Coach"));
const Blog = lazy(() => import("./pages/Blog"));
const BlogEditor = lazy(() => import("./pages/Blog").then((m) => ({ default: m.BlogEditor })));
const BlogPost = lazy(() => import("./pages/Blog").then((m) => ({ default: m.BlogPost })));
const Transmissoes = lazy(() => import("./pages/Transmissoes"));
const Academia = lazy(() => import("./pages/Academia"));
const CursoAcademia = lazy(() => import("./pages/Academia").then((m) => ({ default: m.CursoAcademia })));
const Analise = lazy(() => import("./pages/Analise"));
const VerificarEmail = lazy(() => import("./pages/VerificarEmail"));
const DraftRapido = lazy(() => import("./pages/DraftRapido"));
const SalaDraft = lazy(() => import("./pages/DraftRapido").then((m) => ({ default: m.SalaDraft })));

import "./App.css";
import "./VisualArena.css";
import "./EstruturaArena.css";
import "./ServicosContato.css";
import "./pages/Torneios.css";
import "./GestaoArena.css";
import "./LolArena.css";
import "./PlataformaArena.css";

export default function App() {
  return (
    <BrowserRouter>
      <ContaProvider>
        <Cabecalho />
        <AvisoVerificacao />

        <LimiteDeErro>
        <Suspense fallback={<CarregandoPagina />}>
        <Routes>
          <Route path="/" element={<Inicio />} />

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

        <RodapeArena />
        <ChatSuporte />
      </ContaProvider>
    </BrowserRouter>
  );
}
function CarregandoPagina() {
  return (
    <main className="conteudo ar-carregando-pagina" aria-busy="true">
      <span className="ar-girador" aria-hidden="true" />
      <p role="status">Carregando...</p>
    </main>
  );
}
