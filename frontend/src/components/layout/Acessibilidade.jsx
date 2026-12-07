import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { IconeArena } from "../ui/IdentidadeArena";
import {
  PADRAO,
  carregarPreferencias,
  salvarPreferencias,
} from "../../services/Preferencias";

// Nome de cada página quando ela ainda não mostrou o próprio título (h1).
const TITULOS = [
  ["/campeonatos", "Campeonatos"],
  ["/equipes", "Equipes"],
  ["/torneios", "Torneios"],
  ["/campeoes", "Campeões"],
  ["/rankings", "Rankings"],
  ["/blog", "Blog"],
  ["/coach", "Coach"],
  ["/transmissoes", "Ao vivo"],
  ["/academia", "Academia ARENA"],
  ["/analise", "Análise de desempenho"],
  ["/draft", "Draft"],
  ["/drafts", "Drafts"],
  ["/servicos", "Serviços"],
  ["/contato", "Contato"],
  ["/login", "Entrar"],
  ["/cadastro", "Criar conta"],
  ["/perfil", "Minha conta"],
  ["/configuracoes", "Configurações"],
  ["/termos", "Termos de uso"],
  ["/privacidade", "Política de privacidade"],
  ["/admin", "Administração"],
  ["/jogadores", "Jogador"],
];

function tituloPadrao(caminho) {
  if (caminho === "/") return null;
  return TITULOS.find(([prefixo]) => caminho.startsWith(prefixo))?.[1] ?? null;
}

// Link "Pular para o conteúdo", título da aba por página, rolagem ao topo,
// foco no título da página nova e aviso para leitores de tela.
export function NavegacaoAcessivel() {
  const { pathname, hash } = useLocation();
  const primeiraVez = useRef(true);
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    const inicial = primeiraVez.current;
    primeiraVez.current = false;

    if (!hash) window.scrollTo(0, 0);

    let cancelado = false;

    // A página pode carregar os dados depois; espera o h1 aparecer.
    const aplicar = (tentativa) => {
      if (cancelado) return;

      const principal = document.querySelector("main");
      if (principal && !principal.id) principal.id = "conteudo";

      const titulo = document.querySelector("main h1");
      // Na página inicial o título da aba é o nome da plataforma (o h1 de lá
      // é uma chamada, "ENTRE NA ARENA.").
      const texto = pathname === "/"
        ? ""
        : titulo?.textContent?.replace(/\s+/g, " ").trim() || tituloPadrao(pathname);

      if (!titulo && tentativa < 6) {
        window.setTimeout(() => aplicar(tentativa + 1), 250);
      }

      document.title = texto ? `${texto} · ARENA` : "ARENA — plataforma de e-sports";

      if (!inicial && titulo && !hash) {
        if (!titulo.hasAttribute("tabindex")) titulo.setAttribute("tabindex", "-1");
        titulo.focus({ preventScroll: true });
      }

      if (!inicial && texto && (titulo || tentativa >= 6)) {
        setAviso(`Página carregada: ${texto}`);
      }
    };

    const espera = window.setTimeout(() => aplicar(0), 60);

    return () => {
      cancelado = true;
      window.clearTimeout(espera);
    };
  }, [pathname, hash]);

  return (
    <>
      <a
        className="ar-pular"
        href="#conteudo"
        onClick={(evento) => {
          const alvo = document.querySelector("main");
          if (!alvo) return;
          evento.preventDefault();
          if (!alvo.hasAttribute("tabindex")) alvo.setAttribute("tabindex", "-1");
          alvo.focus();
          alvo.scrollIntoView();
        }}
      >
        Pular para o conteúdo
      </a>

      <p className="sr-only" role="status" aria-live="polite">
        {aviso}
      </p>
    </>
  );
}

const TAMANHOS = [
  ["menor", "A−", "Menor"],
  ["padrao", "A", "Padrão"],
  ["grande", "A+", "Grande"],
  ["maior", "A++", "Maior"],
];

const OPCOES = [
  ["contraste", "Alto contraste", "Textos mais claros e bordas mais fortes."],
  ["movimento", "Reduzir animações", "Desliga transições e efeitos de movimento."],
  ["links", "Sublinhar links", "Deixa todos os links visíveis sem depender da cor."],
  ["leitura", "Espaçamento de leitura", "Mais espaço entre linhas, letras e palavras."],
];

// Botão do cabeçalho com as preferências de acessibilidade.
export function PainelAcessibilidade() {
  const [aberto, setAberto] = useState(false);
  const [preferencias, setPreferencias] = useState(carregarPreferencias);
  const caixaRef = useRef(null);
  const botaoRef = useRef(null);

  useEffect(() => {
    if (!aberto) return undefined;

    const fora = (evento) => {
      if (!caixaRef.current?.contains(evento.target)) setAberto(false);
    };

    document.addEventListener("pointerdown", fora);
    return () => document.removeEventListener("pointerdown", fora);
  }, [aberto]);

  const mudar = (mudanca) => {
    const novas = { ...preferencias, ...mudanca };
    setPreferencias(novas);
    salvarPreferencias(novas);
  };

  const alteradas = JSON.stringify(preferencias) !== JSON.stringify(PADRAO);

  return (
    <div
      className="ac-caixa"
      ref={caixaRef}
      onKeyDown={(evento) => {
        if (evento.key === "Escape" && aberto) {
          evento.stopPropagation();
          setAberto(false);
          botaoRef.current?.focus();
        }
      }}
    >
      <button
        ref={botaoRef}
        type="button"
        className="ar-botao-icone"
        aria-expanded={aberto}
        aria-controls="ac-painel"
        title="Acessibilidade"
        onClick={() => setAberto((atual) => !atual)}
      >
        <IconeArena nome="acessibilidade" />
        <span className="sr-only">Acessibilidade</span>
        {alteradas && <span className="ac-marca" aria-hidden="true" />}
      </button>

      <div id="ac-painel" className="ar-dropdown ac-painel" hidden={!aberto}>
        <h2 className="ac-titulo">Acessibilidade</h2>

        <fieldset className="ac-grupo">
          <legend>Tamanho do texto</legend>
          <div className="ac-tamanhos">
            {TAMANHOS.map(([valor, rotulo, nome]) => (
              <label key={valor} className="ac-tamanho" data-ativo={preferencias.texto === valor}>
                <input
                  type="radio"
                  name="ac-texto"
                  value={valor}
                  checked={preferencias.texto === valor}
                  onChange={() => mudar({ texto: valor })}
                />
                <span aria-hidden="true">{rotulo}</span>
                <span className="sr-only">{nome}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {OPCOES.map(([chave, rotulo, dica]) => (
          <label key={chave} className="ac-opcao">
            <input
              type="checkbox"
              role="switch"
              checked={Boolean(preferencias[chave])}
              onChange={(evento) => mudar({ [chave]: evento.target.checked })}
            />
            <span className="ac-chave" aria-hidden="true" />
            <span className="ac-textos">
              <strong>{rotulo}</strong>
              <small>{dica}</small>
            </span>
          </label>
        ))}

        <div className="ac-rodape">
          <button
            type="button"
            className="ac-restaurar"
            disabled={!alteradas}
            onClick={() => mudar({ ...PADRAO })}
          >
            Restaurar padrão
          </button>
          <small>Atalho: <kbd>Ctrl</kbd> + <kbd>K</kbd> abre a busca.</small>
        </div>
      </div>
    </div>
  );
}
