import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { elite, lobby } from "./LobbyService";
import { Chamada } from "./Chamada";
import { lerPreferenciasLobby } from "./preferenciasLobby";
import { textoSimples } from "./utils";

// Estado do ARENA Lobby: conta, amigos, conversas, servidores, presença,
// mensagens por conversa, "digitando", salas de voz e a chamada atual.
// Tudo é atualizado pelos eventos em tempo real (/api/lobby/eventos).
export default function useLobby(ativo) {
  const [estado, setEstado] = useState(null);
  const [erro, setErro] = useState("");
  const [conexao, setConexao] = useState("conectando");
  const [servidores, setServidores] = useState({}); // id -> { servidor, presencas }
  const [mensagens, setMensagens] = useState({}); // chave -> { lista, fim }
  const [digitando, setDigitando] = useState({}); // chave -> { usuarioId: horário }
  const [chamada, setChamada] = useState(null); // instância de Chamada
  const [, setVersaoChamada] = useState(0);
  const [tocando, setTocando] = useState(null); // { sala, de }
  const [eliteInfo, setEliteInfo] = useState(null); // situação do ARENA Elite
  const [meuPerfil, setMeuPerfil] = useState(null); // perfil do Lobby (tema, decoração…)
  const [meusEmojis, setMeusEmojis] = useState(null); // emojis dos meus servidores
  const [fixadasVersao, setFixadasVersao] = useState({}); // chave -> nº (recarrega as fixadas)

  const abertaRef = useRef(null); // conversa aberta na tela
  const chamadaRef = useRef(null);
  const estadoRef = useRef(null);
  const servidoresRef = useRef({});
  const eliteRef = useRef(false);

  useEffect(() => {
    estadoRef.current = estado;
    servidoresRef.current = servidores;
    chamadaRef.current = chamada;
    eliteRef.current = Boolean(eliteInfo?.elite);
  }, [estado, servidores, chamada, eliteInfo]);

  const recarregar = useCallback(async () => {
    try {
      const dados = await lobby.estado();
      setEstado(dados);
      setErro("");
    } catch (error) {
      setErro(error.message);
    }
  }, []);

  const carregarServidor = useCallback(async (id) => {
    try {
      const dados = await lobby.servidor(id);
      setServidores((atual) => ({ ...atual, [id]: dados }));
      return dados;
    } catch (error) {
      if (error.status === 404) {
        setServidores((atual) => {
          const copia = { ...atual };
          delete copia[id];
          return copia;
        });
      }
      return null;
    }
  }, []);

  const recarregarElite = useCallback(async () => {
    try {
      setEliteInfo(await elite.situacao());
    } catch {
      // sem a situação do Elite: segue com os limites grátis
    }
  }, []);

  const recarregarPerfil = useCallback(async (id) => {
    try {
      const { perfil } = await lobby.perfil(id);
      setMeuPerfil(perfil);
    } catch {
      // perfil padrão
    }
  }, []);

  const carregarEmojis = useCallback(async () => {
    try {
      setMeusEmojis(await lobby.meusEmojis());
    } catch {
      setMeusEmojis([]);
    }
  }, []);

  // Estado inicial.
  useEffect(() => {
    if (!ativo) return undefined;
    const controle = new AbortController();
    lobby
      .estado(controle.signal)
      .then((dados) => {
        setEstado(dados);
        setErro("");
        lobby
          .perfil(dados.eu.id, controle.signal)
          .then(({ perfil }) => setMeuPerfil(perfil))
          .catch(() => null);
      })
      .catch((error) => {
        if (!controle.signal.aborted) setErro(error.message);
      });
    elite
      .situacao(controle.signal)
      .then(setEliteInfo)
      .catch(() => null);
    return () => controle.abort();
  }, [ativo]);

  const contarNaoLida = useCallback(
    (chave) => {
    if (chave.startsWith("d")) {
      setEstado((e) =>
        e ? { ...e, diretas: e.diretas.map((d) => (d.chave === chave ? { ...d, naoLidas: d.naoLidas + 1 } : d)) } : e
      );
      return;
    }
    const servidorId = Object.values(servidoresRef.current).find((s) =>
      s.servidor.canais.some((c) => c.chave === chave)
    )?.servidor.id;
    if (!servidorId) {
      recarregar();
      return;
    }
    setServidores((atual) => {
      const s = atual[servidorId];
      if (!s) return atual;
      const canais = s.servidor.canais.map((c) => (c.chave === chave ? { ...c, naoLidas: c.naoLidas + 1 } : c));
      return { ...atual, [servidorId]: { ...s, servidor: { ...s.servidor, canais } } };
    });
    setEstado((e) =>
      e ? { ...e, servidores: e.servidores.map((s) => (s.id === servidorId ? { ...s, naoLidas: s.naoLidas + 1 } : s)) } : e
    );
    },
    [recarregar]
  );

  const avisar = useCallback((mensagem, chave) => {
    const atual = estadoRef.current;
    if (silenciadoEm(atual, chave, mensagem.servidorId)) return;
    if (atual?.bloqueados?.some((b) => b.id === mensagem.autor.id)) return;
    const eu = atual?.eu;
    const preferencias = lerPreferenciasLobby();
    const mencao = eu && mensagem.texto.toLowerCase().includes(`@${eu.nome.toLowerCase()}`);
    if (!chave.startsWith("d")) {
      if (preferencias.servidores === "nada") return;
      if (preferencias.servidores === "mencoes" && !mencao) return;
    }
    if (estadoRef.current?.status === "ocupado") return;
    if (preferencias.somMensagem) tocarSom(false);
    if (
      preferencias.notificacoesDesktop &&
      document.visibilityState !== "visible" &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      const titulo = `${mensagem.autor.nome} · ARENA Lobby`;
      const opcoes = {
        body: (textoSimples(mensagem.texto) || (mensagem.enquete ? `📊 ${mensagem.enquete.pergunta}` : "📎 Imagem")).slice(0, 140),
        icon: "/icone-192.png",
        tag: chave,
        data: { url: chave.startsWith("d") ? `/lobby/dm/${chave.slice(1)}` : "/lobby" },
      };
      // No celular (e no app instalado) só o service worker pode notificar.
      const viaWorker = navigator.serviceWorker?.getRegistration?.().then((r) => (r ? r.showNotification(titulo, opcoes) : Promise.reject()));
      (viaWorker ?? Promise.reject()).catch(() => {
        try {
          new Notification(titulo, opcoes);
        } catch {
          // navegador sem suporte a notificações
        }
      });
    }
  }, []);

  // Eventos em tempo real.
  const tratar = useCallback(
    (evento) => {
      const eu = estadoRef.current?.eu?.id;
      switch (evento.tipo) {
        case "presenca":
          setEstado((e) => (e ? { ...e, presencas: { ...e.presencas, [evento.usuarioId]: evento.status } } : e));
          setServidores((atual) => {
            const copia = { ...atual };
            for (const [id, s] of Object.entries(copia)) {
              if (s.presencas && evento.usuarioId in s.presencas) {
                copia[id] = { ...s, presencas: { ...s.presencas, [evento.usuarioId]: evento.status } };
              }
            }
            return copia;
          });
          break;

        case "amizade":
        case "diretas":
        case "silenciados":
          recarregar();
          break;

        case "servidores": {
          // Expulso ou banido: sai da chamada de voz daquele servidor.
          const removido = evento.removido && servidoresRef.current[evento.removido];
          const atual = chamadaRef.current;
          if (removido && atual && removido.servidor.canais.some((c) => c.chave === atual.sala)) {
            chamadaRef.current = null;
            setChamada(null);
            atual.sair();
          }
          recarregar();
          break;
        }

        case "fixadas":
          setFixadasVersao((v) => ({ ...v, [evento.chave]: (v[evento.chave] ?? 0) + 1 }));
          break;

        case "servidor":
          if (servidoresRef.current[evento.servidorId]) carregarServidor(evento.servidorId);
          recarregar();
          setMeusEmojis(null); // recarrega os emojis na próxima vez
          break;

        case "elite":
          recarregarElite();
          recarregar();
          break;

        case "mensagem": {
          const { chave, mensagem } = evento;
          setMensagens((atual) => {
            const conversa = atual[chave];
            if (!conversa || conversa.lista.some((m) => m.id === mensagem.id)) return atual;
            return { ...atual, [chave]: { ...conversa, lista: [...conversa.lista, mensagem] } };
          });
          setDigitando((atual) => {
            if (!atual[chave]?.[mensagem.autor.id]) return atual;
            const copia = { ...atual, [chave]: { ...atual[chave] } };
            delete copia[chave][mensagem.autor.id];
            return copia;
          });

          if (mensagem.autor.id !== eu) {
            const vendo = abertaRef.current === chave && document.visibilityState === "visible";
            if (vendo) {
              lobby.lida(chave).catch(() => null);
            } else {
              contarNaoLida(chave);
              avisar(mensagem, chave);
            }
          }
          break;
        }

        case "mensagem-editada":
          setMensagens((atual) => {
            const conversa = atual[evento.chave];
            if (!conversa) return atual;
            return {
              ...atual,
              [evento.chave]: {
                ...conversa,
                lista: conversa.lista.map((m) => (m.id === evento.mensagem.id ? evento.mensagem : m)),
              },
            };
          });
          break;

        case "mensagem-excluida":
          setMensagens((atual) => {
            const conversa = atual[evento.chave];
            if (!conversa) return atual;
            return {
              ...atual,
              [evento.chave]: { ...conversa, lista: conversa.lista.filter((m) => m.id !== evento.id) },
            };
          });
          break;

        case "digitando":
          setDigitando((atual) => ({
            ...atual,
            [evento.chave]: { ...(atual[evento.chave] ?? {}), [evento.usuarioId]: Date.now() },
          }));
          break;

        case "voz":
          setEstado((e) => {
            if (!e) return e;
            const voz = { ...e.voz };
            if (evento.participantes.length) voz[evento.sala] = evento.participantes;
            else delete voz[evento.sala];
            return { ...e, voz };
          });
          if (chamadaRef.current?.sala === evento.sala) chamadaRef.current.atualizarParticipantes(evento.participantes);
          if (evento.participantes.length === 0) setTocando((t) => (t?.sala === evento.sala ? null : t));
          break;

        case "sinal":
          if (chamadaRef.current?.sala === evento.sala) chamadaRef.current.receberSinal(evento.de, evento.dados);
          break;

        case "chamada":
          if (chamadaRef.current?.sala !== evento.sala) {
            setTocando({ sala: evento.sala, de: evento.de });
            if (lerPreferenciasLobby().somChamada) tocarSom(true);
          }
          break;

        default:
          break;
      }
    },
    [recarregar, carregarServidor, contarNaoLida, avisar, recarregarElite]
  );

  useEffect(() => {
    if (!ativo) return undefined;
    return lobby.eventos(
      tratar,
      (situacao) => setConexao(situacao),
      () => recarregar()
    );
  }, [ativo, tratar, recarregar]);

  // "Digitando" some sozinho depois de 6 s.
  useEffect(() => {
    const relogio = window.setInterval(() => {
      setDigitando((atual) => {
        const agora = Date.now();
        let mudou = false;
        const copia = {};
        for (const [chave, pessoas] of Object.entries(atual)) {
          const vivas = Object.fromEntries(Object.entries(pessoas).filter(([, t]) => agora - t < 6000));
          if (Object.keys(vivas).length !== Object.keys(pessoas).length) mudou = true;
          if (Object.keys(vivas).length) copia[chave] = vivas;
        }
        return mudou ? copia : atual;
      });
    }, 1500);
    return () => window.clearInterval(relogio);
  }, []);

  // Abre/fecha uma conversa: carrega as mensagens e marca como lida.
  const abrirConversa = useCallback(async (chave) => {
    abertaRef.current = chave;
    if (!chave) return;
    // Marca como lida no servidor e atualiza os contadores.
    lobby.lida(chave).then(recarregar).catch(() => null);
    setEstado((e) =>
      e && chave.startsWith("d")
        ? { ...e, diretas: e.diretas.map((d) => (d.chave === chave ? { ...d, naoLidas: 0 } : d)) }
        : e
    );
    setServidores((atual) => {
      const copia = {};
      for (const [id, s] of Object.entries(atual)) {
        copia[id] = s.servidor.canais.some((c) => c.chave === chave && c.naoLidas)
          ? {
              ...s,
              servidor: {
                ...s.servidor,
                canais: s.servidor.canais.map((c) => (c.chave === chave ? { ...c, naoLidas: 0 } : c)),
              },
            }
          : s;
      }
      return copia;
    });

    try {
      const lista = await lobby.mensagens(chave);
      setMensagens((atual) => ({ ...atual, [chave]: { lista, fim: lista.length < 50 } }));
    } catch (error) {
      setMensagens((atual) => ({ ...atual, [chave]: { lista: [], fim: true, erro: error.message } }));
    }
  }, [recarregar]);

  const mensagensAtuais = useRef(mensagens);
  useEffect(() => {
    mensagensAtuais.current = mensagens;
  }, [mensagens]);
  function mensagensRef(chave) {
    return mensagensAtuais.current[chave];
  }

  // Devolve as mensagens carregadas (vazio quando já chegou ao começo).
  const carregarAntigas = useCallback(async (chave) => {
    const conversa = mensagensRef(chave);
    if (!conversa || conversa.fim || !conversa.lista.length) return [];
    const antigas = await lobby.mensagens(chave, conversa.lista[0].id);
    mensagensAtuais.current = {
      ...mensagensAtuais.current,
      [chave]: { lista: [...antigas, ...conversa.lista], fim: antigas.length < 50 },
    };
    setMensagens((atual) => ({
      ...atual,
      [chave]: { lista: [...antigas, ...(atual[chave]?.lista ?? [])], fim: antigas.length < 50 },
    }));
    return antigas;
  }, []);


  // Chamadas
  const entrarNaChamada = useCallback(
    async (sala) => {
      if (chamadaRef.current?.sala === sala) return chamadaRef.current;
      if (chamadaRef.current) await chamadaRef.current.sair();
      setTocando((t) => (t?.sala === sala ? null : t));
      const nova = new Chamada({
        sala,
        eu: estadoRef.current.eu.id,
        elite: eliteRef.current,
        aoMudar: () => setVersaoChamada((v) => v + 1),
      });
      chamadaRef.current = nova;
      setChamada(nova);
      try {
        await nova.entrar();
      } catch (error) {
        await nova.sair();
        chamadaRef.current = null;
        setChamada(null);
        throw error;
      }
      return nova;
    },
    []
  );

  const sairDaChamada = useCallback(async () => {
    const atual = chamadaRef.current;
    chamadaRef.current = null;
    setChamada(null);
    if (atual) await atual.sair();
  }, []);

  // Sai da chamada ao fechar a aba ou ao sair do Lobby (nada fica ligado escondido).
  useEffect(() => {
    const sair = () => chamadaRef.current?.sair();
    window.addEventListener("pagehide", sair);
    return () => {
      window.removeEventListener("pagehide", sair);
      sair();
      chamadaRef.current = null;
    };
  }, []);

  const naoLidasTotais = useMemo(() => {
    if (!estado) return { diretas: 0, servidores: 0 };
    return {
      diretas: estado.diretas.reduce((t, d) => t + d.naoLidas, 0),
      servidores: estado.servidores.reduce((t, s) => t + s.naoLidas, 0),
    };
  }, [estado]);

  const bloqueados = useMemo(() => new Set((estado?.bloqueados ?? []).map((b) => b.id)), [estado]);
  const estaSilenciado = useCallback((chave, servidorId) => silenciadoEm(estado, chave, servidorId), [estado]);

  return {
    estado,
    setEstado,
    bloqueados,
    estaSilenciado,
    fixadasVersao,
    erro,
    conexao,
    recarregar,
    servidores,
    carregarServidor,
    mensagens,
    setMensagens,
    abrirConversa,
    carregarAntigas,
    digitando,
    chamada,
    entrarNaChamada,
    sairDaChamada,
    tocando,
    setTocando,
    naoLidasTotais,
    eliteInfo,
    ehElite: Boolean(eliteInfo?.elite),
    recarregarElite,
    meuPerfil,
    setMeuPerfil,
    recarregarPerfil,
    meusEmojis,
    carregarEmojis,
  };
}

// Conversa (ou o servidor dela) com as notificações silenciadas.
function silenciadoEm(estado, chave, servidorId) {
  const lista = estado?.silenciados ?? [];
  return lista.includes(chave) || (servidorId != null && lista.includes(`s${servidorId}`));
}

// Sons curtos gerados no navegador (sem arquivos de áudio).
let contextoSom = null;
export function tocarSom(chamada) {
  try {
    contextoSom ??= new AudioContext();
    const agora = contextoSom.currentTime;
    const notas = chamada ? [659, 784, 988, 784] : [880, 1175];
    notas.forEach((freq, i) => {
      const osc = contextoSom.createOscillator();
      const ganho = contextoSom.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      ganho.gain.setValueAtTime(0.0001, agora + i * 0.12);
      ganho.gain.exponentialRampToValueAtTime(0.08, agora + i * 0.12 + 0.02);
      ganho.gain.exponentialRampToValueAtTime(0.0001, agora + i * 0.12 + 0.11);
      osc.connect(ganho).connect(contextoSom.destination);
      osc.start(agora + i * 0.12);
      osc.stop(agora + i * 0.12 + 0.12);
    });
  } catch {
    // sem áudio
  }
}
