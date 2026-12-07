import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import {
  listarNotificacoes,
  marcarNotificacaoLida,
  marcarTodasLidas,
} from "../../services/PlataformaService";

const INTERVALO = 60_000;

function tempoRelativo(valor) {
  const segundos = Math.max(0, (Date.now() - new Date(valor).getTime()) / 1000);
  if (segundos < 60) return "agora";
  if (segundos < 3600) return `há ${Math.floor(segundos / 60)} min`;
  if (segundos < 86400) return `há ${Math.floor(segundos / 3600)} h`;
  if (segundos < 86400 * 7) return `há ${Math.floor(segundos / 86400)} d`;
  return new Date(valor).toLocaleDateString("pt-BR");
}

// Busca as notificações da conta e atualiza a cada minuto com a aba visível.
// eslint-disable-next-line react-refresh/only-export-components
export function useNotificacoes(usuario) {
  const [dados, setDados] = useState({ naoLidas: 0, itens: [] });
  const [erro, setErro] = useState("");

  const atualizar = useCallback(async (signal) => {
    try {
      const resposta = await listarNotificacoes(signal);
      setDados(resposta);
      setErro("");
    } catch (error) {
      if (!signal?.aborted) setErro(error.message);
    }
  }, []);

  useEffect(() => {
    if (!usuario) return undefined;

    const controller = new AbortController();
    listarNotificacoes(controller.signal)
      .then((resposta) => {
        setDados(resposta);
        setErro("");
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErro(error.message);
      });

    const relogio = setInterval(() => {
      if (document.visibilityState === "visible") atualizar();
    }, INTERVALO);

    return () => {
      controller.abort();
      clearInterval(relogio);
    };
  }, [usuario, atualizar]);

  return { ...(usuario ? dados : { naoLidas: 0, itens: [] }), erro, atualizar };
}

export function PainelNotificacoes({ usuario, notificacoes, aoFechar }) {
  const { itens, naoLidas, erro, atualizar } = notificacoes;

  if (!usuario) {
    return (
      <>
        <strong>Notificações</strong>
        <p>Entre na sua conta para receber avisos de candidaturas, partidas, Drafts e anúncios.</p>
        <Link to="/login" onClick={aoFechar}>Entrar</Link>
      </>
    );
  }

  async function abrir(item) {
    if (!item.lida) {
      await marcarNotificacaoLida(item.id).catch(() => null);
      atualizar();
    }
    aoFechar();
  }

  return (
    <>
      <div className="nt-topo">
        <strong>Notificações</strong>
        {naoLidas > 0 && (
          <button
            type="button"
            className="nt-marcar"
            onClick={async () => {
              await marcarTodasLidas().catch(() => null);
              atualizar();
            }}
          >
            Marcar todas como lidas
          </button>
        )}
      </div>

      {erro && <p role="alert">{erro}</p>}

      {itens.length === 0 ? (
        <p>Nenhuma notificação por enquanto.</p>
      ) : (
        <ul className="nt-lista">
          {itens.slice(0, 12).map((item) => {
            const conteudo = (
              <>
                <span className="nt-titulo">{item.titulo}</span>
                {item.texto && <span className="nt-texto">{item.texto}</span>}
                <span className="nt-quando">{tempoRelativo(item.criadoEm)}</span>
              </>
            );

            return (
              <li key={item.id} data-lida={item.lida}>
                {item.link ? (
                  <Link to={item.link} onClick={() => abrir(item)}>{conteudo}</Link>
                ) : (
                  <button type="button" onClick={() => abrir(item)}>{conteudo}</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
