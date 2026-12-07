import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { consultarStatusAdmin } from "../../services/JogadoresService";
import { listarConversas, ouvirEventos } from "../../services/SuporteService";

// Bipe curto gerado no navegador (sem arquivo de áudio).
function tocarAviso() {
  try {
    const Contexto = window.AudioContext ?? window.webkitAudioContext;
    if (!Contexto) return;
    const audio = new Contexto();
    const agora = audio.currentTime;
    [0, 0.18].forEach((atraso, i) => {
      const osc = audio.createOscillator();
      const volume = audio.createGain();
      osc.frequency.value = i === 0 ? 880 : 1175;
      volume.gain.setValueAtTime(0.0001, agora + atraso);
      volume.gain.exponentialRampToValueAtTime(0.18, agora + atraso + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, agora + atraso + 0.16);
      osc.connect(volume).connect(audio.destination);
      osc.start(agora + atraso);
      osc.stop(agora + atraso + 0.18);
    });
    window.setTimeout(() => audio.close(), 600);
  } catch {
    // navegador sem áudio: só o contador
  }
}

// Para administradores: mostra no topo quantas pessoas esperam atendimento
// no chat e avisa (som + notificação do navegador) quando chega uma nova.
export default function AlertaSuporte() {
  const [administrador, setAdministrador] = useState(false);
  const [aguardando, setAguardando] = useState(0);
  const anterior = useRef(0);

  useEffect(() => {
    const controle = new AbortController();
    consultarStatusAdmin(controle.signal)
      .then((r) => setAdministrador(Boolean(r?.administrador)))
      .catch(() => setAdministrador(false));
    return () => controle.abort();
  }, []);

  useEffect(() => {
    if (!administrador) return undefined;

    let espera = null;
    const contar = () =>
      listarConversas("abertas")
        .then((r) => {
          const n = r.conversas.filter((c) => c.status === "aguardando").length;
          if (n > anterior.current) {
            tocarAviso();
            if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
              new Notification("ARENA — novo atendimento no chat", {
                body: "Uma pessoa pediu para falar com o suporte.",
                icon: "/icone-192.png",
                tag: "arena-suporte",
              });
            }
          }
          anterior.current = n;
          setAguardando(n);
        })
        .catch(() => null);

    contar();
    const pare = ouvirEventos("/admin/suporte/eventos", {
      aoReconectar: contar,
      aoEvento: (evento) => {
        if (evento.tipo === "status" || evento.tipo === "mensagem") {
          window.clearTimeout(espera);
          espera = window.setTimeout(contar, 500);
        }
      },
    });

    return () => {
      window.clearTimeout(espera);
      pare();
    };
  }, [administrador]);

  // "(2) Título" na aba enquanto houver gente esperando.
  useEffect(() => {
    const atualizar = () => {
      const base = document.title.replace(/^\(\d+\) /, "");
      document.title = aguardando > 0 ? `(${aguardando}) ${base}` : base;
    };
    atualizar();
    const observador = new MutationObserver(() => {
      if (aguardando > 0 && !document.title.startsWith(`(${aguardando}) `)) atualizar();
    });
    const titulo = document.querySelector("title");
    if (titulo) observador.observe(titulo, { childList: true });
    return () => observador.disconnect();
  }, [aguardando]);

  if (!administrador || aguardando === 0) return null;

  return (
    <Link
      to="/admin?aba=suporte"
      className="as-alerta"
      title="Pessoas aguardando atendimento no chat"
    >
      <span aria-hidden="true">💬</span> {aguardando}
      <span className="sr-only"> pessoa(s) aguardando atendimento no chat</span>
    </Link>
  );
}
