import {
  BrowserRouter,
  Link,
  Route,
  Routes,
} from "react-router";

import Campeonatos from "./pages/Campeonatos";
import NovoCampeonato from "./pages/NovoCampeonato";
import DetalhesCampeonato from "./pages/DetalhesCampeonato";
import Inicio from "./pages/Inicio";
import Cadastro from "./pages/Cadastro";
import Login from "./pages/Login";
import Perfil from "./pages/Perfil";
import NovaEquipe from "./pages/NovaEquipe";
import Equipes from "./pages/Equipes";
import DetalhesEquipe from "./pages/DetalhesEquipe";
import TimeArena from "./pages/TimeArena";
import PaginaArena from "./pages/PaginaArena";
import Servicos from "./pages/Servicos";
import Contato from "./pages/Contato";
import Torneios from "./pages/Torneios";
import InscricaoTorneio from "./pages/InscricaoTorneio";
import ClassificacaoLiga from "./pages/ClassificacaoLiga";
import Campeoes from "./pages/Campeoes";
import DraftArena from "./pages/DraftArena";
import HistoricoDrafts from "./pages/HistoricoDrafts";
import PartidaArena from "./pages/PartidaArena";
import PerfilJogador from "./pages/PerfilJogador";
import Rankings from "./pages/Rankings";
import Administracao from "./pages/Administracao";
import PaginaLegal from "./pages/PaginaLegal";
import { EsqueciSenha, RedefinirSenha } from "./pages/RecuperarSenha";
import Coach from "./pages/Coach";
import Blog, { BlogEditor, BlogPost } from "./pages/Blog";
import Transmissoes from "./pages/Transmissoes";
import Academia, { CursoAcademia } from "./pages/Academia";
import Analise from "./pages/Analise";
import VerificarEmail from "./pages/VerificarEmail";
import DraftRapido, { SalaDraft } from "./pages/DraftRapido";
import { AvisoVerificacao } from "./components/LoginExterno";

import Cabecalho from "./components/Cabecalho";
import RodapeArena from "./components/RodapeArena";
import SomenteVisitante from "./components/SomenteVisitante";
import { ContaProvider } from "./context/ContaContext";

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
            element={
              <main className="conteudo">
                <h1>Página não encontrada</h1>

                <Link to="/" className="botao-secundario">
                  Voltar ao início
                </Link>
              </main>
            }
          />
        </Routes>

        <RodapeArena />
      </ContaProvider>
    </BrowserRouter>
  );
}