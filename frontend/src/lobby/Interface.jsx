import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import Icone from "./Icones";
import { lobby } from "./LobbyService";
import { fecharMenu, useMenuAtual } from "./menuContexto";

// ------------------------------------------------------------------
// Dica (tooltip): qualquer elemento com data-dica="texto" ganha a dica
// ao passar o mouse ou focar pelo teclado. data-dica-lado: cima (padrão),
// baixo, direita ou esquerda.
// ------------------------------------------------------------------
export function Dicas() {
  const [dica, setDica] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    let alvo = null;
    let espera = 0;
    const mostrar = (el) => {
      window.clearTimeout(espera);
      alvo = el;
      espera = window.setTimeout(() => {
        if (alvo !== el || !document.contains(el)) return;
        const r = el.getBoundingClientRect();
        setDica({ texto: el.dataset.dica, lado: el.dataset.dicaLado || "cima", r });
      }, 120);
    };
    const esconder = () => {
      window.clearTimeout(espera);
      alvo = null;
      setDica(null);
    };
    const sobre = (e) => {
      const el = e.target.closest?.("[data-dica]");
      if (el && el.dataset.dica) {
        if (el !== alvo) mostrar(el);
      } else if (alvo) esconder();
    };
    const foco = (e) => {
      const el = e.target.closest?.("[data-dica]");
      if (el?.dataset.dica && e.target.matches(":focus-visible")) mostrar(el);
    };
    document.addEventListener("pointerover", sobre);
    document.addEventListener("focusin", foco);
    document.addEventListener("focusout", esconder);
    document.addEventListener("pointerdown", esconder);
    window.addEventListener("scroll", esconder, true);
    window.addEventListener("keydown", esconder);
    return () => {
      window.clearTimeout(espera);
      document.removeEventListener("pointerover", sobre);
      document.removeEventListener("focusin", foco);
      document.removeEventListener("focusout", esconder);
      document.removeEventListener("pointerdown", esconder);
      window.removeEventListener("scroll", esconder, true);
      window.removeEventListener("keydown", esconder);
    };
  }, []);

  // Posição: calculada depois de medir a própria dica (não sai da tela).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !dica) return;
    const { r, lado } = dica;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x;
    let y;
    if (lado === "direita") [x, y] = [r.right + 10, r.top + r.height / 2 - h / 2];
    else if (lado === "esquerda") [x, y] = [r.left - w - 10, r.top + r.height / 2 - h / 2];
    else if (lado === "baixo") [x, y] = [r.left + r.width / 2 - w / 2, r.bottom + 8];
    else [x, y] = [r.left + r.width / 2 - w / 2, r.top - h - 8];
    x = Math.max(6, Math.min(x, window.innerWidth - w - 6));
    y = Math.max(6, Math.min(y, window.innerHeight - h - 6));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.dataset.pronta = "";
  }, [dica]);

  if (!dica) return null;
  return (
    <div ref={ref} className="lb-dica-flutuante" data-lado={dica.lado} role="presentation" aria-hidden="true">
      {dica.texto}
    </div>
  );
}

// ------------------------------------------------------------------
// Menu do botão direito
// ------------------------------------------------------------------
export function MenuContexto() {
  const menu = useMenuAtual();
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !menu) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const x = Math.max(6, Math.min(menu.x, window.innerWidth - w - 6));
    const y = Math.max(6, Math.min(menu.y, window.innerHeight - h - 6));
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    el.querySelector('[role="menuitem"]:not([disabled])')?.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    if (!menu) return undefined;
    const fora = (e) => {
      if (!ref.current?.contains(e.target)) fecharMenu();
    };
    const sair = () => fecharMenu();
    document.addEventListener("pointerdown", fora, true);
    window.addEventListener("resize", sair);
    window.addEventListener("blur", sair);
    return () => {
      document.removeEventListener("pointerdown", fora, true);
      window.removeEventListener("resize", sair);
      window.removeEventListener("blur", sair);
    };
  }, [menu]);

  if (!menu) return null;

  function tecla(e) {
    const itens = [...ref.current.querySelectorAll('[role="menuitem"]:not([disabled])')];
    const i = itens.indexOf(document.activeElement);
    if (e.key === "ArrowDown") itens[(i + 1) % itens.length]?.focus();
    else if (e.key === "ArrowUp") itens[(i - 1 + itens.length) % itens.length]?.focus();
    else if (e.key === "Home") itens[0]?.focus();
    else if (e.key === "End") itens.at(-1)?.focus();
    else if (e.key === "Escape" || e.key === "Tab") fecharMenu();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <div ref={ref} className="lb-menu-contexto" role="menu" aria-label="Opções" onKeyDown={tecla} onContextMenu={(e) => e.preventDefault()}>
      {menu.itens.map((item, i) =>
        item.separador ? (
          <div key={`s${i}`} className="lb-menu-separador" role="separator" />
        ) : (
          <button
            key={item.rotulo}
            type="button"
            role="menuitem"
            className="lb-menu-item"
            data-perigo={item.perigo || undefined}
            disabled={item.desativado}
            onClick={() => {
              fecharMenu();
              item.acao?.();
            }}
          >
            <span>{item.rotulo}</span>
            {item.icone && <Icone nome={item.icone} tamanho={18} />}
          </button>
        )
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// Troca rápida (Ctrl+K): ir para qualquer conversa, canal ou servidor.
// Prefixos como no Discord: @ pessoas, # canais, * servidores.
// ------------------------------------------------------------------
const normalizar = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function pontuar(nome, termo) {
  const n = normalizar(nome);
  if (!termo) return 1;
  if (n.startsWith(termo)) return 3;
  if (n.split(/\s+/).some((p) => p.startsWith(termo))) return 2;
  if (n.includes(termo)) return 1;
  // letras na ordem ("tfx" acha "Time Fênix")
  let j = 0;
  for (const c of n) if (c === termo[j]) j++;
  return j === termo.length ? 0.5 : 0;
}

export function TrocaRapida({ app, onFechar }) {
  const navigate = useNavigate();
  const [busca, setBusca] = useState("");
  const [ativo, setAtivo] = useState(0);
  const [erro, setErro] = useState("");
  const lista = useRef(null);
  const { estado, servidores } = app;

  const resultados = useMemo(() => {
    const prefixo = /^[@#*]/.test(busca) ? busca[0] : "";
    const termo = normalizar(busca.slice(prefixo ? 1 : 0).trim());
    const itens = [];
    if (!prefixo || prefixo === "@") {
      const comConversa = new Set();
      for (const d of estado.diretas) {
        comConversa.add(d.usuario.id);
        itens.push({ tipo: "dm", chave: `dm${d.id}`, nome: d.usuario.nome, usuario: d.usuario, ir: `/lobby/dm/${d.id}`, naoLidas: d.naoLidas, extra: "Mensagem direta" });
      }
      for (const a of estado.amizades.filter((x) => x.status === "aceita" && !comConversa.has(x.usuario.id))) {
        itens.push({ tipo: "amigo", chave: `u${a.usuario.id}`, nome: a.usuario.nome, usuario: a.usuario, usuarioId: a.usuario.id, extra: "Amigo" });
      }
    }
    for (const s of estado.servidores) {
      if (!prefixo || prefixo === "*") {
        itens.push({ tipo: "servidor", chave: `s${s.id}`, nome: s.nome, cor: s.cor, ir: `/lobby/s/${s.id}`, naoLidas: s.naoLidas, extra: "Servidor" });
      }
      if (!prefixo || prefixo === "#") {
        for (const c of servidores[s.id]?.servidor.canais ?? []) {
          itens.push({
            tipo: c.tipo === "voz" ? "voz" : "canal",
            chave: c.chave,
            nome: c.nome,
            ir: `/lobby/s/${s.id}/${c.id}`,
            naoLidas: c.naoLidas,
            extra: s.nome,
          });
        }
      }
    }
    return itens
      .map((i) => ({ ...i, p: pontuar(i.nome, termo) + (i.naoLidas ? 0.3 : 0) }))
      .filter((i) => i.p > (termo ? 0.3 : 0))
      .sort((a, b) => b.p - a.p || a.nome.localeCompare(b.nome))
      .slice(0, termo ? 12 : 8);
  }, [busca, estado, servidores]);

  useEffect(() => {
    lista.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [ativo]);

  async function escolher(item) {
    if (!item) return;
    try {
      if (item.usuarioId) {
        const { chave } = await lobby.abrirDireta(item.usuarioId);
        navigate(`/lobby/dm/${chave.slice(1)}`);
      } else {
        navigate(item.ir);
      }
      onFechar();
    } catch (error) {
      setErro(mensagemErro(error));
    }
  }

  function tecla(e) {
    if (e.key === "ArrowDown") setAtivo((a) => Math.min(a + 1, resultados.length - 1));
    else if (e.key === "ArrowUp") setAtivo((a) => Math.max(a - 1, 0));
    else if (e.key === "Enter") escolher(resultados[ativo]);
    else if (e.key === "Escape") onFechar();
    else return;
    e.preventDefault();
  }

  return (
    <div className="lb-modal-fundo lb-troca-fundo" onPointerDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="lb-troca" role="dialog" aria-modal="true" aria-label="Troca rápida">
        <input
          className="lb-troca-campo"
          autoFocus
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setAtivo(0);
          }}
          onKeyDown={tecla}
          placeholder="Para onde você quer ir?"
          role="combobox"
          aria-expanded="true"
          aria-controls="lb-troca-lista"
          aria-activedescendant={resultados[ativo] ? `lb-troca-${resultados[ativo].chave}` : undefined}
          aria-label="Buscar conversa, canal ou servidor"
          autoComplete="off"
        />
        <p className="lb-troca-titulo">{busca ? "Resultados" : "Conversas e canais"}</p>
        <ul id="lb-troca-lista" ref={lista} role="listbox" aria-label="Resultados">
          {resultados.length === 0 && <li className="lb-troca-vazio">Nada encontrado. Tente outro nome.</li>}
          {resultados.map((r, i) => (
            <li
              key={r.chave}
              id={`lb-troca-${r.chave}`}
              role="option"
              aria-selected={i === ativo}
              onPointerMove={() => setAtivo(i)}
              onClick={() => escolher(r)}
            >
              <span className="lb-troca-icone" aria-hidden="true">
                {r.usuario ? (
                  <Avatar usuario={r.usuario} tamanho={20} />
                ) : r.tipo === "servidor" ? (
                  <span className="lb-troca-servidor" style={{ background: r.cor }}>
                    {r.nome.slice(0, 1).toUpperCase()}
                  </span>
                ) : (
                  <Icone nome={r.tipo === "voz" ? "voz" : "hash"} tamanho={18} />
                )}
              </span>
              <span className="lb-troca-nome">{r.nome}</span>
              {r.naoLidas > 0 && <span className="lb-contador">{r.naoLidas}</span>}
              <span className="lb-troca-extra">{r.extra}</span>
            </li>
          ))}
        </ul>
        {erro && (
          <p className="lb-aviso-inline" role="alert">
            {erro}
          </p>
        )}
        <p className="lb-troca-dica">
          <strong>Dica:</strong> comece com <kbd>@</kbd> para pessoas, <kbd>#</kbd> para canais ou <kbd>*</kbd> para servidores. Use{" "}
          <kbd>↑</kbd> <kbd>↓</kbd> e <kbd>Enter</kbd>.
        </p>
      </div>
    </div>
  );
}
