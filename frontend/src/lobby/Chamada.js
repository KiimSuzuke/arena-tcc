import { lobby } from "./LobbyService";
import { audioDoMicrofone, lerPreferenciasLobby, salvarPreferenciasLobby } from "./preferenciasLobby";

// Chamada de voz com transmissão de tela e câmera (WebRTC em malha: cada
// pessoa conecta direto com as outras; até 10 por sala). O servidor do
// ARENA só repassa a sinalização (ofertas, respostas e candidatos ICE).
//
// Negociação "perfeita" (padrão do W3C): os dois lados podem renegociar a
// qualquer momento (ex.: começar a transmitir a tela) sem conflito.

const ICE = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  { urls: "stun:stun.cloudflare.com:3478" },
];

// Taxa de bits inicial alta para o vídeo já começar em Full HD (sem isso o
// navegador começa em ~300 kbit/s e leva muitos segundos para subir).
function sdpAltaQualidade(sdp) {
  const tipos = [
    ...sdp.matchAll(/^a=rtpmap:(\d+) (VP8|VP9|H264|AV1)\/90000/gm),
  ].map((m) => m[1]);
  let saida = sdp;
  for (const pt of tipos) {
    const extra =
      "x-google-start-bitrate=6000;x-google-min-bitrate=2500;x-google-max-bitrate=8000";
    const linha = new RegExp(`^a=fmtp:${pt} (.*)$`, "m");
    if (linha.test(saida)) {
      saida = saida.replace(linha, (l, p) =>
        p.includes("x-google-start-bitrate") ? l : `a=fmtp:${pt} ${p};${extra}`,
      );
    } else {
      saida = saida.replace(
        new RegExp(`^(a=rtpmap:${pt} .*)$`, "m"),
        `$1\r\na=fmtp:${pt} ${extra}`,
      );
    }
  }
  return saida;
}

// App Android do ARENA: o WebView não tem getDisplayMedia(); o app traz a
// captura de tela nativa (plugin "TelaNativa": MediaProjection + WebRTC
// nativo). Quem assiste recebe por uma conexão própria só para a tela.
function pluginTela() {
  const cap = typeof window === "undefined" ? null : window.Capacitor;
  if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "android")
    return null;
  return cap.Plugins?.TelaNativa ?? null;
}

export const telaNativaDisponivel = () => Boolean(pluginTela());
export const podeTransmitirTela = () =>
  Boolean(navigator.mediaDevices?.getDisplayMedia) || telaNativaDisponivel();

class Par {
  constructor(chamada, outroId) {
    this.chamada = chamada;
    this.outroId = outroId;
    this.educado = chamada.eu < outroId;
    this.fazendoOferta = false;
    this.ignorarOferta = false;
    this.audio = null;
    this.video = null;
    this.remetenteVideo = null;
    this.remetenteAudioTela = null;
    this.audioTela = null;
    // Transmissão nativa (app Android) recebida desta pessoa.
    this.telaRecebida = null;
    this.videoTela = null;
    this.filaTela = Promise.resolve();

    const pc = new RTCPeerConnection({ iceServers: ICE });
    this.pc = pc;

    pc.ontrack = ({ track, streams }) => {
      const stream = streams[0] ?? new MediaStream([track]);
      // A transmissão traz vídeo e, às vezes, o som do computador no mesmo
      // stream: cada um é limpo quando a sua faixa sai.
      const aoSair = () => {
        if (
          track.kind === "video" &&
          this.video === stream &&
          stream.getVideoTracks().length === 0
        )
          this.video = null;
        if (
          track.kind === "audio" &&
          this.audioTela === stream &&
          stream.getAudioTracks().length === 0
        )
          this.audioTela = null;
        chamada.notificar();
      };
      stream.addEventListener("removetrack", aoSair);
      track.addEventListener("ended", () => {
        if (track.kind === "video" && this.video === stream) this.video = null;
        if (track.kind === "audio" && this.audioTela === stream)
          this.audioTela = null;
        chamada.notificar();
      });
      if (track.kind === "audio") {
        // O primeiro áudio é o microfone; um áudio a mais é o som da tela.
        if (this.audio && this.audio.id !== stream.id) this.audioTela = stream;
        else this.audio = stream;
      } else {
        this.video = stream;
      }
      if (track.kind === "audio" && this.audio === stream)
        chamada.monitorarFala(outroId, stream);
      chamada.notificar();
    };

    pc.onicecandidate = ({ candidate }) => {
      if (candidate)
        this.enviar({ tipo: "ice", candidato: candidate.toJSON() });
    };

    pc.onnegotiationneeded = async () => {
      try {
        this.fazendoOferta = true;
        const oferta = await pc.createOffer();
        if (pc.signalingState !== "stable") return; // outra negociação começou
        await pc.setLocalDescription({
          type: "offer",
          sdp: sdpAltaQualidade(oferta.sdp),
        });
        this.enviar({ tipo: "descricao", sdp: pc.localDescription.toJSON() });
      } catch {
        // tenta de novo na próxima mudança
      } finally {
        this.fazendoOferta = false;
      }
    };

    pc.onsignalingstatechange = () => {
      if (pc.signalingState === "stable") this.ajustarQualidade();
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") pc.restartIce();
      chamada.notificar();
    };

    // Áudio local (ou só recebimento, se não houver microfone).
    const faixas = chamada.local?.getAudioTracks() ?? [];
    if (faixas.length) faixas.forEach((t) => pc.addTrack(t, chamada.local));
    else pc.addTransceiver("audio", { direction: "recvonly" });

    if (chamada.videoLocal) this.adicionarVideo(chamada.videoLocal);
  }

  enviar(dados) {
    lobby.sinal(this.outroId, this.chamada.sala, dados).catch(() => null);
  }

  adicionarVideo(stream) {
    const faixa = stream.getVideoTracks()[0];
    if (!faixa) return;
    this.removerVideo();
    this.remetenteVideo = this.pc.addTrack(faixa, stream);
    // Som do computador junto da transmissão (quando a pessoa escolheu).
    const som = stream.getAudioTracks()[0];
    if (som) this.remetenteAudioTela = this.pc.addTrack(som, stream);
    this.ajustarQualidade();
  }

  // Full HD a 60 fps: sem reduzir a resolução, até 8 Mbit/s por pessoa
  // (dividido quando há muita gente na sala, porque cada um envia para todos).
  ajustarQualidade() {
    const remetente = this.remetenteVideo;
    if (!remetente) return;
    const outros = Math.max(1, this.chamada.pares.size);
    // Cada pessoa envia para todas: divide a taxa quando a sala enche.
    const { maxBitrate: teto, fps } = this.chamada.qualidade;
    const maxBitrate = Math.round(
      Math.max(Math.min(teto, 2_500_000), Math.min(teto, (teto * 2) / outros)),
    );
    const parametros = remetente.getParameters();
    // Antes da negociação ainda não há codificação: ajusta quando estabilizar.
    if (!parametros.encodings?.length) return;
    for (const codificacao of parametros.encodings) {
      codificacao.maxBitrate = maxBitrate;
      codificacao.maxFramerate = fps;
      codificacao.scaleResolutionDownBy = 1;
    }
    // Transmissão: mantém 1920×1080; a taxa alta segura os 60 fps.
    parametros.degradationPreference =
      this.chamada.tipoVideo === "tela" ? "maintain-resolution" : "balanced";
    remetente.setParameters(parametros).catch(() => null);
  }

  removerVideo() {
    for (const remetente of [this.remetenteVideo, this.remetenteAudioTela]) {
      if (!remetente) continue;
      try {
        this.pc.removeTrack(remetente);
      } catch {
        // conexão já fechada
      }
    }
    this.remetenteVideo = null;
    this.remetenteAudioTela = null;
  }

  async receber({ tipo, sdp, candidato }) {
    const pc = this.pc;
    if (tipo === "descricao") {
      const colisao =
        sdp.type === "offer" &&
        (this.fazendoOferta || pc.signalingState !== "stable");
      this.ignorarOferta = !this.educado && colisao;
      if (this.ignorarOferta) return;
      await pc.setRemoteDescription(sdp);
      if (sdp.type === "offer") {
        const resposta = await pc.createAnswer();
        await pc.setLocalDescription({
          type: "answer",
          sdp: sdpAltaQualidade(resposta.sdp),
        });
        this.enviar({ tipo: "descricao", sdp: pc.localDescription.toJSON() });
      }
    } else if (tipo === "ice" && candidato) {
      try {
        await pc.addIceCandidate(candidato);
      } catch (erro) {
        if (!this.ignorarOferta) throw erro;
      }
    }
  }

  // Mensagens da transmissão nativa, sempre em ordem (oferta antes dos ICE).
  receberTela(dados) {
    this.filaTela = this.filaTela
      .then(() => this.tratarTela(dados))
      .catch(() => null);
    return this.filaTela;
  }

  async tratarTela({ tipo, sdp, candidato }) {
    if (tipo === "tela-oferta") {
      // Esta pessoa transmite pelo app Android: conexão só de recebimento.
      this.encerrarTelaRecebida();
      const pc = new RTCPeerConnection({ iceServers: ICE });
      this.telaRecebida = pc;
      pc.addTransceiver("video", { direction: "recvonly" });
      pc.ontrack = ({ track, streams }) => {
        this.videoTela = streams[0] ?? new MediaStream([track]);
        track.onended = () => {
          if (this.telaRecebida === pc) this.videoTela = null;
          this.chamada.notificar();
        };
        this.chamada.notificar();
      };
      pc.onicecandidate = ({ candidate }) => {
        if (candidate)
          this.enviar({ tipo: "tela-ice-r", candidato: candidate.toJSON() });
      };
      pc.onconnectionstatechange = () => this.chamada.notificar();
      await pc.setRemoteDescription(sdp);
      const resposta = await pc.createAnswer();
      await pc.setLocalDescription({
        type: "answer",
        sdp: sdpAltaQualidade(resposta.sdp),
      });
      this.enviar({ tipo: "tela-resposta", sdp: pc.localDescription.toJSON() });
    } else if (tipo === "tela-ice-e" && candidato) {
      await this.telaRecebida?.addIceCandidate(candidato);
    } else if (tipo === "tela-fim") {
      this.encerrarTelaRecebida();
      this.chamada.notificar();
    } else if (tipo === "tela-resposta" && this.chamada.telaNativa) {
      // Sou eu quem transmite pelo app: entrega a resposta ao módulo nativo.
      await pluginTela()?.definirResposta({
        par: String(this.outroId),
        sdp: sdp.sdp,
      });
    } else if (tipo === "tela-ice-r" && candidato && this.chamada.telaNativa) {
      await pluginTela()?.adicionarCandidato({
        par: String(this.outroId),
        candidato,
      });
    }
  }

  encerrarTelaRecebida() {
    if (!this.telaRecebida) return;
    this.telaRecebida.ontrack = null;
    this.telaRecebida.onicecandidate = null;
    this.telaRecebida.close();
    this.telaRecebida = null;
    this.videoTela = null;
  }

  fechar() {
    this.encerrarTelaRecebida();
    this.pc.ontrack = null;
    this.pc.onsignalingstatechange = null;
    this.pc.onicecandidate = null;
    this.pc.onnegotiationneeded = null;
    this.pc.close();
  }
}

// Qualidade de transmissão por plano (ARENA Elite: Full HD a 60 fps).
export const QUALIDADE = {
  elite: { largura: 1920, altura: 1080, fps: 60, maxBitrate: 8_000_000 },
  gratis: { largura: 1280, altura: 720, fps: 30, maxBitrate: 2_500_000 },
};

export class Chamada {
  constructor({ sala, eu, aoMudar, elite = false }) {
    this.sala = sala;
    this.eu = eu;
    this.qualidade = elite ? QUALIDADE.elite : QUALIDADE.gratis;
    this.aoMudar = aoMudar;
    this.pares = new Map();
    this.local = null;
    this.videoLocal = null;
    this.tipoVideo = null; // "tela" | "camera"
    this.telaNativa = false; // transmitindo pelo app Android
    this.ouvintesNativos = [];
    this.mudo = false;
    this.surdo = false;
    this.falando = new Set();
    this.semMicrofone = false;
    this.encerrada = false;
    this.analisadores = new Map();
    this.contextoAudio = null;
    this.relogioFala = null;
  }

  notificar() {
    if (!this.encerrada) this.aoMudar?.();
  }

  async entrar() {
    try {
      // Microfone escolhido nas configurações; se ele sumiu, usa o padrão.
      this.local = await navigator.mediaDevices
        .getUserMedia({ audio: audioDoMicrofone(), video: false })
        .catch((erro) =>
          lerPreferenciasLobby().microfone && erro?.name === "OverconstrainedError"
            ? navigator.mediaDevices.getUserMedia({ audio: audioDoMicrofone({ ...lerPreferenciasLobby(), microfone: "" }), video: false })
            : Promise.reject(erro)
        );
      this.monitorarFala(this.eu, this.local);
    } catch {
      // Sem microfone (ou permissão negada): entra só para ouvir/assistir.
      this.local = new MediaStream();
      this.semMicrofone = true;
      this.mudo = true;
    }

    // Microfone e áudio desligados no painel do usuário continuam assim na chamada.
    const { mudoAoEntrar, surdoAoEntrar } = lerPreferenciasLobby();
    if (surdoAoEntrar) this.surdo = true;
    if (surdoAoEntrar || mudoAoEntrar) this.mudo = true;
    this.local.getAudioTracks().forEach((t) => (t.enabled = !this.mudo));

    const resposta = await lobby.entrarVoz(this.sala);
    this.atualizarParticipantes(resposta.participantes);
    await this.publicarEstado();
    this.iniciarRelogioFala();
    this.notificar();
  }

  atualizarParticipantes(participantes) {
    if (this.encerrada) return;
    const ids = new Set(participantes.map((p) => p.usuarioId));
    for (const id of ids) {
      if (id !== this.eu && !this.pares.has(id)) this.novoPar(id);
    }
    for (const [id, par] of this.pares) {
      if (!ids.has(id)) {
        par.fechar();
        this.pares.delete(id);
        this.analisadores.delete(id);
        if (this.telaNativa)
          pluginTela()
            ?.fecharPar({ par: String(id) })
            .catch(() => null);
      }
    }
    for (const par of this.pares.values()) par.ajustarQualidade();
    this.notificar();
  }

  novoPar(id) {
    const par = new Par(this, id);
    this.pares.set(id, par);
    if (this.telaNativa) this.ofertarTelaNativa(id);
    return par;
  }

  async receberSinal(de, dados) {
    if (this.encerrada) return;
    const par = this.pares.get(de) ?? this.novoPar(de);
    if (typeof dados?.tipo === "string" && dados.tipo.startsWith("tela-"))
      return par.receberTela(dados);
    try {
      await par.receber(dados);
    } catch {
      // sinal fora de ordem: a renegociação seguinte corrige
    }
  }

  async publicarEstado() {
    await lobby
      .estadoVoz(this.sala, {
        mudo: this.mudo,
        surdo: this.surdo,
        tela: this.tipoVideo === "tela",
        camera: this.tipoVideo === "camera",
      })
      .catch(() => null);
  }

  alternarMudo() {
    if (this.semMicrofone) return;
    this.mudo = !this.mudo;
    if (!this.mudo && this.surdo) this.surdo = false;
    this.local?.getAudioTracks().forEach((t) => (t.enabled = !this.mudo));
    salvarPreferenciasLobby({ mudoAoEntrar: this.mudo, surdoAoEntrar: this.surdo });
    this.publicarEstado();
    this.notificar();
  }

  alternarSurdo() {
    this.surdo = !this.surdo;
    // Ensurdecer também silencia o microfone (como no Discord).
    if (this.surdo && !this.semMicrofone) {
      this.mudo = true;
      this.local?.getAudioTracks().forEach((t) => (t.enabled = false));
    }
    salvarPreferenciasLobby({ mudoAoEntrar: this.mudo, surdoAoEntrar: this.surdo });
    this.publicarEstado();
    this.notificar();
  }

  async compartilharTela() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (pluginTela()) return this.compartilharTelaNativa();
      throw new Error("Este navegador não permite transmitir a tela.");
    }
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: this.qualidade.largura, max: this.qualidade.largura },
        height: { ideal: this.qualidade.altura, max: this.qualidade.altura },
        frameRate: { ideal: this.qualidade.fps, max: this.qualidade.fps },
      },
      // Som do computador/aba (opcional, a pessoa escolhe). Sem processamento
      // de voz, para música e jogo saírem como são; sem o som do próprio ARENA.
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        restrictOwnAudio: true,
      },
      systemAudio: "include",
    });
    const faixa = stream.getVideoTracks()[0];
    // Jogo: prioriza a fluidez (60 fps) em vez da nitidez de texto parado.
    if (faixa && "contentHint" in faixa) faixa.contentHint = "motion";
    await faixa
      ?.applyConstraints({
        width: { ideal: this.qualidade.largura, max: this.qualidade.largura },
        height: { ideal: this.qualidade.altura, max: this.qualidade.altura },
        frameRate: { ideal: this.qualidade.fps, max: this.qualidade.fps },
      })
      .catch(() => null);
    this.definirVideo(stream, "tela");
    stream.getVideoTracks()[0].onended = () => {
      if (this.tipoVideo === "tela") this.pararVideo();
    };
  }

  // App Android: captura nativa, enviada a cada pessoa por uma conexão própria.
  async compartilharTelaNativa() {
    const tela = pluginTela();
    if (this.videoLocal || this.telaNativa) this.pararVideo();
    if (this.ouvintesNativos.length === 0) {
      this.ouvintesNativos.push(
        await tela.addListener("candidato", ({ par, candidato }) => {
          this.pares
            .get(Number(par))
            ?.enviar({ tipo: "tela-ice-e", candidato });
        }),
        await tela.addListener("parou", () => {
          if (this.telaNativa) this.pararVideo({ nativoJaParou: true });
        }),
      );
    }
    const q = this.qualidade;
    await tela.iniciar({
      iceServers: ICE,
      fps: q.fps,
      maxBitrate: q.maxBitrate,
      ladoMaior: q.largura,
      ladoMenor: q.altura,
    });
    if (this.encerrada) {
      tela.parar().catch(() => null);
      return;
    }
    this.telaNativa = true;
    this.tipoVideo = "tela";
    for (const id of this.pares.keys()) this.ofertarTelaNativa(id);
    this.publicarEstado();
    this.notificar();
  }

  async ofertarTelaNativa(id) {
    try {
      const { sdp } = await pluginTela().criarOferta({ par: String(id) });
      this.pares
        .get(id)
        ?.enviar({ tipo: "tela-oferta", sdp: { type: "offer", sdp } });
    } catch {
      // a pessoa saiu ou a transmissão parou
    }
  }

  async ligarCamera() {
    if (this.telaNativa) this.pararVideo();
    const { camera } = lerPreferenciasLobby();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        ...(camera ? { deviceId: { ideal: camera } } : {}),
        width: { ideal: this.qualidade.largura },
        height: { ideal: this.qualidade.altura },
        frameRate: { ideal: this.qualidade.fps, max: this.qualidade.fps },
      },
      audio: false,
    });
    this.definirVideo(stream, "camera");
  }

  definirVideo(stream, tipo) {
    this.videoLocal?.getTracks().forEach((t) => t.stop());
    this.videoLocal = stream;
    this.tipoVideo = tipo;
    for (const par of this.pares.values()) par.adicionarVideo(stream);
    this.publicarEstado();
    this.notificar();
  }

  pararVideo({ nativoJaParou = false } = {}) {
    if (this.telaNativa) {
      this.telaNativa = false;
      if (!nativoJaParou)
        pluginTela()
          ?.parar()
          .catch(() => null);
      for (const par of this.pares.values()) par.enviar({ tipo: "tela-fim" });
    }
    this.videoLocal?.getTracks().forEach((t) => t.stop());
    this.videoLocal = null;
    this.tipoVideo = null;
    for (const par of this.pares.values()) par.removerVideo();
    this.publicarEstado();
    this.notificar();
  }

  // Quem está falando (anel verde): mede o volume de cada áudio.
  monitorarFala(id, stream) {
    if (!stream || stream.getAudioTracks().length === 0) return;
    try {
      this.contextoAudio ??= new AudioContext();
      const fonte = this.contextoAudio.createMediaStreamSource(stream);
      const analisador = this.contextoAudio.createAnalyser();
      analisador.fftSize = 512;
      fonte.connect(analisador);
      this.analisadores.set(id, analisador);
    } catch {
      // sem Web Audio: segue sem o indicador
    }
  }

  iniciarRelogioFala() {
    const dados = new Uint8Array(256);
    this.relogioFala = window.setInterval(() => {
      const agora = new Set();
      for (const [id, analisador] of this.analisadores) {
        if (id === this.eu && this.mudo) continue;
        analisador.getByteTimeDomainData(dados);
        let soma = 0;
        for (const v of dados) soma += (v - 128) * (v - 128);
        if (Math.sqrt(soma / dados.length) > 6) agora.add(id);
      }
      const mudou =
        agora.size !== this.falando.size ||
        [...agora].some((id) => !this.falando.has(id));
      this.falando = agora;
      if (mudou) this.notificar();
    }, 200);
  }

  // Vídeo que esta pessoa mostra (transmissão nativa tem prioridade).
  videoDe(id) {
    const par = this.pares.get(id);
    return par?.videoTela ?? par?.video ?? null;
  }

  conectado(id) {
    const estado = this.pares.get(id)?.pc.connectionState;
    return estado === "connected";
  }

  async sair() {
    this.encerrada = true;
    window.clearInterval(this.relogioFala);
    if (this.telaNativa) {
      this.telaNativa = false;
      pluginTela()
        ?.parar()
        .catch(() => null);
    }
    for (const ouvinte of this.ouvintesNativos)
      Promise.resolve(ouvinte?.remove?.()).catch(() => null);
    this.ouvintesNativos = [];
    for (const par of this.pares.values()) par.fechar();
    this.pares.clear();
    this.local?.getTracks().forEach((t) => t.stop());
    this.videoLocal?.getTracks().forEach((t) => t.stop());
    this.contextoAudio?.close().catch(() => null);
    await lobby.sairVoz(this.sala).catch(() => null);
  }
}

// A página recarregou no meio de uma transmissão pelo app: encerra a captura
// que ficou ativa no Android (ninguém mais estaria recebendo).
pluginTela()
  ?.parar?.()
  ?.catch?.(() => null);
