import { useEffect, useRef, useState } from "react";
import Avatar from "./Avatar";
import { podeTransmitirTela } from "./Chamada";
import { usePreferenciasLobby } from "./preferenciasLobby";
import Icone from "./Icones";

function Midia({ stream, tipo = "video", mudo = false, className, rotulo }) {
  const ref = useRef(null);
  const { saida } = usePreferenciasLobby();
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream)
      ref.current.srcObject = stream ?? null;
  }, [stream]);
  // Alto-falante escolhido nas configurações (onde o navegador permite).
  useEffect(() => {
    if (tipo === "audio" && ref.current?.setSinkId) ref.current.setSinkId(saida || "").catch(() => null);
  }, [saida, tipo]);
  if (tipo === "audio") return <audio ref={ref} autoPlay muted={mudo} />;
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={className}
      aria-label={rotulo}
    />
  );
}

// Palco da chamada: uma "telinha" por pessoa (vídeo da tela/câmera ou o
// avatar com o anel de quem está falando), transmissões em destaque e os
// áudios de cada participante.
export default function PainelChamada({
  chamada,
  participantes,
  usuarios,
  eu,
  compacto = false,
}) {
  const [foco, setFoco] = useState(null);
  const caixas = useRef({});

  const pessoas = participantes.map((p) => {
    const ehEu = p.usuarioId === eu.id;
    const par = chamada?.pares.get(p.usuarioId);
    const video = ehEu ? chamada?.videoLocal : chamada?.videoDe(p.usuarioId);
    return {
      ...p,
      ehEu,
      usuario: usuarios[p.usuarioId] ?? {
        id: p.usuarioId,
        nome: `Pessoa ${p.usuarioId}`,
      },
      video,
      audio: ehEu ? null : par?.audio,
      audioTela: ehEu ? null : par?.audioTela,
      // Transmitindo pelo app Android: a própria tela não aparece aqui.
      telaNativa: ehEu && chamada?.telaNativa,
      conectando: !ehEu && chamada && !chamada.conectado(p.usuarioId),
      falando: chamada?.falando.has(p.usuarioId),
    };
  });

  const focada = pessoas.find((p) => p.usuarioId === foco && p.video) ?? null;

  function telaCheia(id) {
    const caixa = caixas.current[id];
    if (caixa?.requestFullscreen) caixa.requestFullscreen().catch(() => null);
  }

  return (
    <div className="lb-palco" data-compacto={compacto || undefined}>
      {pessoas.map((p) =>
        p.audio ? (
          <Midia
            key={`a-${p.usuarioId}`}
            stream={p.audio}
            tipo="audio"
            mudo={chamada?.surdo}
          />
        ) : null,
      )}
      {pessoas.map((p) =>
        p.audioTela ? (
          <Midia
            key={`s-${p.usuarioId}`}
            stream={p.audioTela}
            tipo="audio"
            mudo={chamada?.surdo}
          />
        ) : null,
      )}

      {focada && (
        <div
          className="lb-destaque"
          ref={(el) => (caixas.current[`f-${focada.usuarioId}`] = el)}
        >
          <Midia
            stream={focada.video}
            rotulo={`Transmissão de ${focada.usuario.nome}`}
          />
          <div className="lb-telinha-rotulo">
            <Icone nome={focada.tela ? "tela" : "video"} tamanho={14} /> {focada.usuario.nome}
          </div>
          <div className="lb-destaque-acoes">
            <button
              type="button"
              onClick={() => telaCheia(`f-${focada.usuarioId}`)}
            >
              Tela cheia
            </button>
            <button type="button" onClick={() => setFoco(null)}>
              Fechar destaque
            </button>
          </div>
        </div>
      )}

      <ul className="lb-telinhas">
        {pessoas.map((p) => (
          <li
            key={p.usuarioId}
            className="lb-telinha"
            data-falando={p.falando || undefined}
            data-video={Boolean(p.video) || undefined}
            ref={(el) => (caixas.current[p.usuarioId] = el)}
          >
            {p.video ? (
              <button
                type="button"
                className="lb-telinha-video"
                onClick={() => setFoco(p.usuarioId)}
                aria-label={`Destacar a ${p.tela ? "tela" : "câmera"} de ${p.usuario.nome}`}
              >
                <Midia stream={p.video} rotulo={`Vídeo de ${p.usuario.nome}`} />
              </button>
            ) : p.telaNativa ? (
              <div className="lb-telinha-nativa">
                <Icone nome="celular" tamanho={32} />
                <strong>Você está transmitindo a tela</strong>
                <small>Os outros veem o que aparece no seu celular.</small>
              </div>
            ) : (
              <Avatar
                usuario={p.usuario}
                tamanho={compacto ? 56 : 84}
                falando={p.falando}
              />
            )}
            <div className="lb-telinha-rotulo">
              {p.tela && <span className="lb-ao-vivo">AO VIVO</span>}
              <span>
                {p.usuario.nome}
                {p.ehEu ? " (você)" : ""}
              </span>
              {p.mudo && (
                <Icone nome="microfoneMudo" tamanho={14} titulo="microfone desligado" />
              )}
              {p.surdo && (
                <Icone nome="foneMudo" tamanho={14} titulo="áudio desligado" />
              )}
              {p.conectando && (
                <span className="lb-conectando">conectando…</span>
              )}
            </div>
            {p.video && (
              <button
                type="button"
                className="lb-telinha-cheia"
                onClick={() => telaCheia(p.usuarioId)}
                aria-label={`Tela cheia: ${p.usuario.nome}`}
              >
                <Icone nome="tela_cheia" tamanho={18} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Botões da chamada (microfone, áudio, tela, câmera e sair).
export function ControlesChamada({ chamada, onSair, onAviso }) {
  if (!chamada) return null;

  async function alternarTela() {
    if (!podeTransmitirTela()) {
      onAviso?.(
        /iphone|ipad|ipod/i.test(navigator.userAgent)
          ? "O iPhone não permite transmitir a tela pelo navegador. Use um computador ou o app do ARENA para Android."
          : "Para transmitir a tela pelo celular, use o app do ARENA para Android (baixe em arena-tcc.onrender.com/aplicativo).",
      );
      return;
    }
    try {
      if (chamada.tipoVideo === "tela") chamada.pararVideo();
      else await chamada.compartilharTela();
    } catch (erro) {
      // A pessoa cancelou no seletor (navegador, app do PC ou Android).
      const cancelou =
        erro?.code === "CANCELADA" ||
        erro?.name === "NotAllowedError" ||
        erro?.name === "AbortError";
      if (cancelou) return;
      onAviso?.("Não foi possível transmitir a tela. Tente de novo.");
    }
  }

  async function alternarCamera() {
    try {
      if (chamada.tipoVideo === "camera") chamada.pararVideo();
      else await chamada.ligarCamera();
    } catch {
      onAviso?.("Não foi possível abrir a câmera.");
    }
  }

  return (
    <div
      className="lb-controles"
      role="toolbar"
      aria-label="Controles da chamada"
    >
      <button
        type="button"
        aria-pressed={chamada.mudo}
        onClick={() => chamada.alternarMudo()}
        disabled={chamada.semMicrofone}
        data-dica={
          chamada.semMicrofone
            ? "Sem microfone"
            : chamada.mudo
              ? "Ligar microfone"
              : "Desligar microfone"
        }
      >
        <Icone nome={chamada.mudo ? "microfoneMudo" : "microfone"} tamanho={20} />
        <span className="sr-only">
          {chamada.mudo ? "Ligar microfone" : "Desligar microfone"}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={chamada.surdo}
        onClick={() => chamada.alternarSurdo()}
        data-dica={chamada.surdo ? "Ligar áudio" : "Desligar áudio"}
      >
        <Icone nome={chamada.surdo ? "foneMudo" : "fone"} tamanho={20} />
        <span className="sr-only">
          {chamada.surdo ? "Ligar áudio" : "Desligar áudio"}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={chamada.tipoVideo === "tela"}
        onClick={alternarTela}
        data-dica={chamada.tipoVideo === "tela" ? "Parar transmissão" : "Transmitir a tela"}
      >
        <Icone nome="tela" tamanho={20} />
        <span className="sr-only">
          {chamada.tipoVideo === "tela"
            ? "Parar transmissão"
            : "Transmitir a tela"}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={chamada.tipoVideo === "camera"}
        onClick={alternarCamera}
        data-dica={chamada.tipoVideo === "camera" ? "Desligar câmera" : "Ligar câmera"}
      >
        <Icone nome={chamada.tipoVideo === "camera" ? "video" : "videoDesligado"} tamanho={20} />
        <span className="sr-only">
          {chamada.tipoVideo === "camera" ? "Desligar câmera" : "Ligar câmera"}
        </span>
      </button>
      <button
        type="button"
        className="lb-sair-chamada"
        onClick={onSair}
        data-dica="Desconectar"
      >
        <Icone nome="desligar" tamanho={20} />
        <span className="sr-only">Sair da chamada</span>
      </button>
    </div>
  );
}
