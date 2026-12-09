import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { mensagemErro } from "../services/api";
import Avatar from "./Avatar";
import { lobby } from "./LobbyService";
import { NOME_STATUS } from "./utils";
import Icone from "./Icones";

const ABAS = [
  { id: "online", nome: "Disponível" },
  { id: "todos", nome: "Todos" },
  { id: "pendentes", nome: "Pendentes" },
  { id: "bloqueados", nome: "Bloqueados" },
  { id: "adicionar", nome: "Adicionar amigo" },
];

// Página inicial do Lobby: amigos (online, todos, pedidos) e busca de pessoas.
export default function Amigos({ app, onLigar }) {
  const { estado } = app;
  const navigate = useNavigate();
  const [aba, setAba] = useState("online");
  const [aviso, setAviso] = useState("");

  const amigos = estado.amizades.filter((a) => a.status === "aceita");
  const pendentes = estado.amizades.filter((a) => a.status === "pendente");
  const presenca = (id) => estado.presencas[id] ?? "offline";
  const lista = aba === "online" ? amigos.filter((a) => presenca(a.usuario.id) !== "offline") : amigos;

  async function acao(fn, mensagemOk) {
    setAviso("");
    try {
      const resposta = await fn();
      setAviso(resposta?.mensagem ?? mensagemOk ?? "");
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  async function conversar(usuarioId) {
    try {
      const { chave } = await lobby.abrirDireta(usuarioId);
      navigate(`/lobby/dm/${chave.slice(1)}`);
    } catch (error) {
      setAviso(mensagemErro(error));
    }
  }

  return (
    <section className="lb-conversa" aria-label="Amigos">
      <header className="lb-topo">
        <span className="lb-topo-icone" aria-hidden="true">
          <Icone nome="amigos" tamanho={24} />
        </span>
        <h1>Amigos</h1>
        <div className="lb-abas" role="tablist" aria-label="Lista de amigos">
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={aba === a.id}
              className={a.id === "adicionar" ? "lb-aba-destaque" : undefined}
              onClick={() => {
                setAba(a.id);
                setAviso("");
              }}
            >
              {a.nome}
              {a.id === "pendentes" && pendentes.length > 0 && <span className="lb-contador">{pendentes.length}</span>}
            </button>
          ))}
        </div>
      </header>

      <div className="lb-amigos">
        {aviso && <p className="lb-aviso-inline" role="status">{aviso}</p>}

        {aba === "adicionar" ? (
          <AdicionarAmigo estado={estado} onAcao={acao} />
        ) : aba === "bloqueados" ? (
          <>
            <h2 className="lb-subtitulo">Bloqueados — {(estado.bloqueados ?? []).length}</h2>
            {(estado.bloqueados ?? []).length === 0 && (
              <Vazio texto="Você não bloqueou ninguém. Para bloquear, abra o perfil da pessoa." />
            )}
            <ul className="lb-lista-amigos">
              {(estado.bloqueados ?? []).map((u) => (
                <li key={u.id}>
                  <Avatar usuario={u} tamanho={36} />
                  <div className="lb-amigo-info">
                    <strong>{u.nome}</strong>
                    <small>Não manda mensagens diretas nem pedidos de amizade para você</small>
                  </div>
                  <div className="lb-amigo-acoes">
                    <button type="button" className="lb-botao lb-botao-secundario" onClick={() => acao(() => lobby.desbloquear(u.id))}>
                      Desbloquear
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : aba === "pendentes" ? (
          <>
            <h2 className="lb-subtitulo">Pendentes — {pendentes.length}</h2>
            {pendentes.length === 0 && <Vazio texto="Nenhum pedido de amizade por enquanto." />}
            <ul className="lb-lista-amigos">
              {pendentes.map((a) => (
                <li key={a.usuario.id}>
                  <Avatar usuario={a.usuario} tamanho={36} />
                  <div className="lb-amigo-info">
                    <strong>{a.usuario.nome}</strong>
                    <small>{a.enviada ? "Pedido enviado" : "Quer ser seu amigo"}</small>
                  </div>
                  <div className="lb-amigo-acoes">
                    {!a.enviada && (
                      <button type="button" className="lb-ok" onClick={() => acao(() => lobby.aceitarAmizade(a.usuario.id))} aria-label={`Aceitar ${a.usuario.nome}`} data-dica="Aceitar">
                        <Icone nome="check" tamanho={20} />
                      </button>
                    )}
                    <button type="button" className="lb-perigo" onClick={() => acao(() => lobby.removerAmizade(a.usuario.id), "Pedido removido.")} aria-label={`${a.enviada ? "Cancelar pedido para" : "Recusar"} ${a.usuario.nome}`} data-dica={a.enviada ? "Cancelar" : "Recusar"}>
                      <Icone nome="fechar" tamanho={20} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2 className="lb-subtitulo">
              {aba === "online" ? "Disponível" : "Todos os amigos"} — {lista.length}
            </h2>
            {lista.length === 0 && (
              <Vazio
                texto={
                  amigos.length === 0
                    ? "Você ainda não tem amigos no Lobby. Que tal adicionar alguém?"
                    : "Ninguém disponível agora. Volte mais tarde!"
                }
              />
            )}
            <ul className="lb-lista-amigos">
              {lista.map((a) => (
                <li key={a.usuario.id}>
                  <Avatar usuario={a.usuario} tamanho={36} presenca={presenca(a.usuario.id)} />
                  <div className="lb-amigo-info">
                    <strong>{a.usuario.nome}</strong>
                    <small>{NOME_STATUS[presenca(a.usuario.id)]}</small>
                  </div>
                  <div className="lb-amigo-acoes">
                    <button type="button" onClick={() => conversar(a.usuario.id)} aria-label={`Conversar com ${a.usuario.nome}`} data-dica="Mensagem">
                      <Icone nome="inicio" tamanho={20} />
                    </button>
                    <button type="button" onClick={() => onLigar(a.usuario.id)} aria-label={`Ligar para ${a.usuario.nome}`} data-dica="Chamada de voz">
                      <Icone nome="telefone" tamanho={20} />
                    </button>
                    <button type="button" className="lb-perigo" onClick={() => acao(() => lobby.removerAmizade(a.usuario.id), "Amizade desfeita.")} aria-label={`Desfazer amizade com ${a.usuario.nome}`} data-dica="Desfazer amizade">
                      <Icone nome="fechar" tamanho={20} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function Vazio({ texto }) {
  return (
    <div className="lb-vazio-grande">
      <img src="/icone-192.png" alt="" width="96" height="96" />
      <p>{texto}</p>
    </div>
  );
}

function AdicionarAmigo({ estado, onAcao }) {
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState([]);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    const busca = termo.trim();
    if (busca.length < 2) return undefined;
    const controle = new AbortController();
    const espera = window.setTimeout(() => {
      setBuscando(true);
      lobby
        .buscarUsuarios(busca, controle.signal)
        .then(setResultados)
        .catch(() => null)
        .finally(() => setBuscando(false));
    }, 300);
    return () => {
      controle.abort();
      window.clearTimeout(espera);
    };
  }, [termo]);

  const relacao = (id) => estado.amizades.find((a) => a.usuario.id === id);
  const visiveis = termo.trim().length >= 2 ? resultados : [];

  return (
    <div className="lb-adicionar">
      <h2>Adicionar amigo</h2>
      <p>Procure pelo nome ou pelo código (ex.: <code>Nome#{estado.eu.id}</code>). O seu é <strong>{estado.eu.nome}#{estado.eu.id}</strong>.</p>
      <label className="sr-only" htmlFor="lb-busca-amigo">Nome ou código</label>
      <input
        id="lb-busca-amigo"
        type="search"
        value={termo}
        onChange={(e) => setTermo(e.target.value)}
        placeholder="Digite um nome ou Nome#123"
        autoComplete="off"
      />
      {buscando && <p className="lb-dica" role="status">Procurando…</p>}
      <ul className="lb-lista-amigos">
        {visiveis.map((u) => {
          const r = relacao(u.id);
          return (
            <li key={u.id}>
              <Avatar usuario={u} tamanho={36} />
              <div className="lb-amigo-info">
                <strong>{u.nome}</strong>
                <small>#{u.id}</small>
              </div>
              <div className="lb-amigo-acoes">
                {r?.status === "aceita" ? (
                  <span className="lb-dica">Amigos</span>
                ) : r?.enviada ? (
                  <span className="lb-dica">Pedido enviado</span>
                ) : (
                  <button type="button" className="lb-botao" onClick={() => onAcao(() => lobby.pedirAmizade(u.id))}>
                    {r ? "Aceitar pedido" : "Adicionar"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {termo.trim().length >= 2 && !buscando && visiveis.length === 0 && <p className="lb-dica">Ninguém encontrado.</p>}
    </div>
  );
}
