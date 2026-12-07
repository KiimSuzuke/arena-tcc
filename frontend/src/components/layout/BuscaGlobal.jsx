import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { IconeArena } from "../ui/IdentidadeArena";
import { buscarGlobal } from "../../services/PlataformaService";

// Páginas do site (achadas sem consultar o servidor).
const PAGINAS = [
  ["Início", "/", "home pagina inicial"],
  ["Campeonatos", "/campeonatos", "torneio liga competicao"],
  ["Equipes", "/equipes", "times clan"],
  ["Meu time", "/time", "equipe minha"],
  ["Torneios", "/torneios", "inscricao copa"],
  ["Rankings", "/rankings", "score classificacao melhores jogadores"],
  ["Draft", "/draft", "picks bans sala fearless"],
  ["Ao vivo", "/transmissoes", "live stream twitch youtube transmissao"],
  ["Coach", "/coach", "aula mid katarina coaching matchup"],
  ["Academia ARENA", "/academia", "cursos aulas aprender"],
  ["Análise de desempenho", "/analise", "estatisticas kda"],
  ["Campeões", "/campeoes", "champions lol"],
  ["Blog", "/blog", "noticias anuncios"],
  ["Serviços", "/servicos", "planos"],
  ["Contato", "/contato", "discord email suporte ajuda"],
  ["Minha conta", "/perfil", "perfil senha dados"],
  ["Termos de uso", "/termos", "regras"],
  ["Política de privacidade", "/privacidade", "lgpd dados"],
];

const GRUPOS = [
  ["paginas", "Páginas"],
  ["jogadores", "Jogadores"],
  ["equipes", "Equipes"],
  ["campeonatos", "Campeonatos"],
  ["campeoes", "Campeões"],
  ["posts", "Blog"],
];

const normalizar = (texto) =>
  texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function montarItens(termo, remoto) {
  const t = normalizar(termo.trim());
  const paginas = PAGINAS
    .filter(([nome, , extra]) => !t || normalizar(`${nome} ${extra}`).includes(t))
    .slice(0, t ? 5 : 8)
    .map(([nome, destino]) => ({ grupo: "paginas", titulo: nome, destino }));

  const itens = [...paginas];
  if (!remoto) return itens.map((item, posicao) => ({ ...item, posicao }));

  for (const j of remoto.jogadores ?? []) {
    itens.push({ grupo: "jogadores", titulo: j.nome, detalhe: j.equipe, destino: `/jogadores/${j.id}` });
  }
  for (const e of remoto.equipes ?? []) {
    itens.push({ grupo: "equipes", titulo: e.nome, detalhe: e.sigla, destino: `/equipes/${e.id}` });
  }
  for (const c of remoto.campeonatos ?? []) {
    itens.push({ grupo: "campeonatos", titulo: c.nome, detalhe: c.status, destino: `/campeonatos/${c.id}` });
  }
  for (const c of remoto.campeoes ?? []) {
    itens.push({ grupo: "campeoes", titulo: c.nome, imagem: c.imagem, destino: `/campeoes?campeao=${encodeURIComponent(c.id)}` });
  }
  for (const p of remoto.posts ?? []) {
    itens.push({ grupo: "posts", titulo: p.titulo, destino: `/blog/${p.slug}` });
  }

  return itens.map((item, posicao) => ({ ...item, posicao }));
}

function abrirDialogo(dialogo, campoRef) {
  if (!dialogo || dialogo.open) return;
  dialogo.showModal();
  window.setTimeout(() => campoRef.current?.select(), 0);
}

// Busca de tudo do site: botão no cabeçalho, Ctrl+K ou "/" em qualquer página.
export default function BuscaGlobal() {
  const dialogoRef = useRef(null);
  const campoRef = useRef(null);
  const navegar = useNavigate();

  const [termo, setTermo] = useState("");
  const [remoto, setRemoto] = useState(null);
  const [estado, setEstado] = useState("ocioso"); // ocioso | buscando | erro
  const [ativo, setAtivo] = useState(0);

  const abrir = () => abrirDialogo(dialogoRef.current, campoRef);

  useEffect(() => {
    const abrir = () => abrirDialogo(dialogoRef.current, campoRef);

    const atalho = (evento) => {
      const alvo = evento.target;
      const digitando =
        alvo instanceof HTMLElement &&
        (alvo.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(alvo.tagName));

      if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === "k") {
        evento.preventDefault();
        abrir();
      } else if (evento.key === "/" && !digitando && !evento.ctrlKey && !evento.metaKey) {
        evento.preventDefault();
        abrir();
      }
    };

    document.addEventListener("keydown", atalho);
    return () => document.removeEventListener("keydown", atalho);
  }, []);

  // Consulta o servidor 250 ms depois da última tecla.
  useEffect(() => {
    const t = termo.trim();
    if (t.length < 2) return undefined;

    const controle = new AbortController();
    const espera = window.setTimeout(() => {
      setEstado("buscando");
      buscarGlobal(t, controle.signal)
        .then((dados) => {
          setRemoto({ termo: t, dados });
          setEstado("ocioso");
        })
        .catch(() => {
          if (!controle.signal.aborted) setEstado("erro");
        });
    }, 250);

    return () => {
      window.clearTimeout(espera);
      controle.abort();
    };
  }, [termo]);

  const t = termo.trim();
  const resultados = t.length >= 2 && remoto?.termo === t ? remoto.dados : null;
  const itens = useMemo(() => montarItens(termo, resultados), [termo, resultados]);
  const indice = Math.min(ativo, Math.max(itens.length - 1, 0));
  const buscando = t.length >= 2 && (estado === "buscando" || remoto?.termo !== t) && estado !== "erro";

  const ir = (item) => {
    dialogoRef.current?.close();
    setTermo("");
    navegar(item.destino);
  };

  const teclas = (evento) => {
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      setAtivo((indice + 1) % Math.max(itens.length, 1));
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      setAtivo((indice - 1 + itens.length) % Math.max(itens.length, 1));
    } else if (evento.key === "Home" && evento.ctrlKey) {
      setAtivo(0);
    } else if (evento.key === "Enter" && itens[indice]) {
      evento.preventDefault();
      ir(itens[indice]);
    }
  };

  useEffect(() => {
    document.getElementById(`bg-item-${indice}`)?.scrollIntoView({ block: "nearest" });
  }, [indice]);

  return (
    <>
      <button
        type="button"
        className="ar-botao-icone bg-gatilho"
        title="Buscar (Ctrl + K)"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K /"
        onClick={abrir}
      >
        <IconeArena nome="lupa" />
        <span className="sr-only">Buscar no ARENA</span>
      </button>

      <dialog
        ref={dialogoRef}
        className="bg-dialogo"
        aria-labelledby="bg-titulo"
        onClick={(evento) => {
          if (evento.target === dialogoRef.current) dialogoRef.current.close();
        }}
      >
        <div className="bg-caixa">
          <h2 id="bg-titulo" className="sr-only">Buscar no ARENA</h2>

          <div className="bg-campo">
            <IconeArena nome="lupa" />
            <input
              ref={campoRef}
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls="bg-lista"
              aria-autocomplete="list"
              aria-activedescendant={itens.length ? `bg-item-${indice}` : undefined}
              aria-label="Buscar jogadores, equipes, campeonatos, campeões e páginas"
              placeholder="Buscar jogadores, equipes, campeonatos, campeões..."
              autoComplete="off"
              spellCheck="false"
              maxLength={60}
              value={termo}
              onChange={(evento) => {
                setTermo(evento.target.value);
                setAtivo(0);
                if (estado === "erro") setEstado("ocioso");
              }}
              onKeyDown={teclas}
            />
            <kbd className="bg-esc" aria-hidden="true">Esc</kbd>
          </div>

          <div id="bg-lista" role="listbox" aria-label="Resultados" className="bg-lista">
            {GRUPOS.map(([grupo, rotulo]) => {
              const doGrupo = itens.filter((item) => item.grupo === grupo);
              if (!doGrupo.length) return null;

              return (
                <div key={grupo} role="group" aria-labelledby={`bg-grupo-${grupo}`} className="bg-grupo">
                  <p id={`bg-grupo-${grupo}`} className="bg-grupo-titulo" role="presentation">
                    {rotulo}
                  </p>
                  {doGrupo.map((item) => {
                    const { posicao } = item;
                    return (
                      <div
                        key={`${grupo}-${item.destino}`}
                        id={`bg-item-${posicao}`}
                        role="option"
                        aria-selected={posicao === indice}
                        className="bg-item"
                        onPointerMove={() => posicao !== indice && setAtivo(posicao)}
                        onClick={() => ir(item)}
                      >
                        {item.imagem ? (
                          <img src={item.imagem} alt="" width="28" height="28" loading="lazy" />
                        ) : (
                          <span className="bg-inicial" aria-hidden="true">{item.titulo.slice(0, 1)}</span>
                        )}
                        <span className="bg-textos">
                          <strong>{item.titulo}</strong>
                          {item.detalhe && <small>{item.detalhe}</small>}
                        </span>
                        <span className="bg-ir" aria-hidden="true">↵</span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>

          <p className="bg-estado" role="status" aria-live="polite">
            {estado === "erro"
              ? "Não foi possível buscar agora. Tente de novo em instantes."
              : buscando
                ? "Buscando..."
                : t.length >= 2
                  ? `${itens.length} resultado(s) para “${t}”.`
                  : "Digite ao menos 2 letras. Use ↑ ↓ para escolher e Enter para abrir."}
          </p>
        </div>
      </dialog>
    </>
  );
}
