package gg.arena.telanativa;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.hardware.display.DisplayManager;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.Display;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;
import org.webrtc.DataChannel;
import org.webrtc.DefaultVideoDecoderFactory;
import org.webrtc.DefaultVideoEncoderFactory;
import org.webrtc.EglBase;
import org.webrtc.IceCandidate;
import org.webrtc.MediaConstraints;
import org.webrtc.MediaStream;
import org.webrtc.PeerConnection;
import org.webrtc.PeerConnectionFactory;
import org.webrtc.RtpParameters;
import org.webrtc.RtpSender;
import org.webrtc.RtpTransceiver;
import org.webrtc.ScreenCapturerAndroid;
import org.webrtc.SdpObserver;
import org.webrtc.SessionDescription;
import org.webrtc.SurfaceTextureHelper;
import org.webrtc.VideoSource;
import org.webrtc.VideoTrack;

/**
 * Transmissão de tela do ARENA Lobby no app Android.
 *
 * O WebView do Android não tem getDisplayMedia(); aqui a tela é capturada
 * pelo MediaProjection e enviada por WebRTC nativo (com codificação em
 * hardware) para cada pessoa da sala. A página cuida da sinalização: pede a
 * oferta de cada par, entrega a resposta e troca os candidatos ICE.
 */
@CapacitorPlugin(name = "TelaNativa")
public class TelaNativaPlugin extends Plugin {

    // Resolução máxima (o plano da pessoa define: Elite 1920×1080, grátis 1280×720).
    private int ladoMaior = 1920;
    private int ladoMenor = 1080;

    private final Map<String, PeerConnection> pares = new HashMap<>();
    private final Map<String, RtpSender> remetentes = new HashMap<>();
    private final List<PeerConnection.IceServer> servidoresIce = new ArrayList<>();

    private EglBase egl;
    private PeerConnectionFactory fabrica;
    private ScreenCapturerAndroid capturador;
    private SurfaceTextureHelper ajudante;
    private VideoSource fonte;
    private VideoTrack faixa;
    private int maxBitrate = 8_000_000;
    private int fps = 60;
    private int largura;
    private int altura;

    // ------------------------------------------------------------------
    // Versão instalada (para o aviso de atualização do app)
    // ------------------------------------------------------------------

    @PluginMethod
    public void informacoes(PluginCall call) {
        JSObject resposta = new JSObject();
        try {
            PackageInfo pacote = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long codigo = android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P
                ? pacote.getLongVersionCode()
                : pacote.versionCode;
            resposta.put("versao", (int) codigo);
            resposta.put("nome", pacote.versionName);
            resposta.put("pacote", getContext().getPackageName());
        } catch (Exception erro) {
            resposta.put("versao", 0);
        }
        call.resolve(resposta);
    }

    /** App do Lobby: abre o app ARENA (se instalado) ou o site no navegador. */
    @PluginMethod
    public void abrirArena(PluginCall call) {
        String url = call.getString("url", "https://arena-tcc.onrender.com/");
        if (url == null || !url.startsWith("https://")) url = "https://arena-tcc.onrender.com/";
        Intent abrir = null;
        if (!"gg.arena.app".equals(getContext().getPackageName())) {
            abrir = getContext().getPackageManager().getLaunchIntentForPackage("gg.arena.app");
        }
        if (abrir == null) abrir = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(abrir);
            call.resolve();
        } catch (Exception erro) {
            call.reject("Não foi possível abrir o ARENA.");
        }
    }

    // ------------------------------------------------------------------
    // Início e fim da captura
    // ------------------------------------------------------------------

    @PluginMethod
    public void iniciar(PluginCall call) {
        if (faixa != null) {
            call.resolve(tamanho());
            return;
        }
        lerOpcoes(call);
        MediaProjectionManager gerenciador = (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (gerenciador == null) {
            call.reject("Este aparelho não permite capturar a tela.");
            return;
        }
        startActivityForResult(call, gerenciador.createScreenCaptureIntent(), "aoPermitir");
    }

    @ActivityCallback
    private void aoPermitir(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        Intent dados = resultado.getData();
        if (resultado.getResultCode() != Activity.RESULT_OK || dados == null) {
            call.reject("Transmissão cancelada.", "CANCELADA");
            return;
        }
        // Android 10+: a captura só pode começar com o serviço em primeiro plano.
        ServicoTela.aoIniciar = () -> comecarCaptura(call, dados);
        try {
            ContextCompat.startForegroundService(getContext(), new Intent(getContext(), ServicoTela.class));
        } catch (Exception erro) {
            ServicoTela.aoIniciar = null;
            call.reject("Não foi possível iniciar a transmissão: " + erro.getMessage());
        }
    }

    private void comecarCaptura(PluginCall call, Intent dados) {
        try {
            prepararFabrica();
            calcularTamanho();
            capturador = new ScreenCapturerAndroid(dados, new MediaProjection.Callback() {
                @Override
                public void onStop() {
                    // A pessoa parou pelo sistema (notificação ou bloqueio de tela).
                    new Handler(Looper.getMainLooper()).post(() -> {
                        if (faixa == null) return;
                        encerrar();
                        notifyListeners("parou", new JSObject());
                    });
                }
            });
            ajudante = SurfaceTextureHelper.create("ArenaCapturaTela", egl.getEglBaseContext());
            fonte = fabrica.createVideoSource(true);
            capturador.initialize(ajudante, getContext(), fonte.getCapturerObserver());
            capturador.startCapture(largura, altura, fps);
            faixa = fabrica.createVideoTrack("arena-tela", fonte);
            faixa.setEnabled(true);
            call.resolve(tamanho());
        } catch (Exception erro) {
            encerrar();
            call.reject("Não foi possível capturar a tela: " + erro.getMessage());
        }
    }

    @PluginMethod
    public void parar(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            encerrar();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        encerrar();
        super.handleOnDestroy();
    }

    private void encerrar() {
        for (PeerConnection pc : pares.values()) fecharConexao(pc);
        pares.clear();
        remetentes.clear();
        if (capturador != null) {
            try {
                capturador.stopCapture();
            } catch (Exception ignorado) {
                // já parado
            }
            capturador.dispose();
            capturador = null;
        }
        if (faixa != null) {
            faixa.dispose();
            faixa = null;
        }
        if (fonte != null) {
            fonte.dispose();
            fonte = null;
        }
        if (ajudante != null) {
            ajudante.dispose();
            ajudante = null;
        }
        getContext().stopService(new Intent(getContext(), ServicoTela.class));
    }

    // ------------------------------------------------------------------
    // Conexões com cada pessoa da sala
    // ------------------------------------------------------------------

    @PluginMethod
    public void criarOferta(PluginCall call) {
        String par = call.getString("par");
        if (par == null || faixa == null) {
            call.reject("A transmissão não está ativa.");
            return;
        }
        fecharConexao(pares.remove(par));

        PeerConnection.RTCConfiguration configuracao = new PeerConnection.RTCConfiguration(servidoresIce);
        configuracao.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN;
        configuracao.continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY;

        PeerConnection pc = fabrica.createPeerConnection(configuracao, new ObservadorPar(par));
        if (pc == null) {
            call.reject("Não foi possível criar a conexão.");
            return;
        }
        pares.put(par, pc);

        RtpTransceiver transceptor = pc.addTransceiver(
            faixa,
            new RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.SEND_ONLY, Collections.singletonList("arena-tela"))
        );
        remetentes.put(par, transceptor.getSender());
        ajustarQualidade(transceptor.getSender());

        pc.createOffer(
            new ObservadorSdp(call) {
                @Override
                public void onCreateSuccess(SessionDescription oferta) {
                    pc.setLocalDescription(
                        new ObservadorSdp(call) {
                            @Override
                            public void onSetSuccess() {
                                JSObject resposta = new JSObject();
                                resposta.put("sdp", oferta.description);
                                call.resolve(resposta);
                            }
                        },
                        oferta
                    );
                }
            },
            new MediaConstraints()
        );
    }

    @PluginMethod
    public void definirResposta(PluginCall call) {
        String par = call.getString("par");
        String sdp = call.getString("sdp");
        PeerConnection pc = par == null ? null : pares.get(par);
        if (pc == null || sdp == null) {
            call.reject("Conexão não encontrada.");
            return;
        }
        pc.setRemoteDescription(
            new ObservadorSdp(call) {
                @Override
                public void onSetSuccess() {
                    RtpSender remetente = remetentes.get(par);
                    if (remetente != null) ajustarQualidade(remetente);
                    call.resolve();
                }
            },
            new SessionDescription(SessionDescription.Type.ANSWER, sdp)
        );
    }

    @PluginMethod
    public void adicionarCandidato(PluginCall call) {
        String par = call.getString("par");
        JSObject candidato = call.getObject("candidato");
        PeerConnection pc = par == null ? null : pares.get(par);
        if (pc == null || candidato == null || candidato.getString("candidate") == null) {
            call.resolve();
            return;
        }
        String mid = candidato.getString("sdpMid");
        Integer indice = candidato.getInteger("sdpMLineIndex");
        pc.addIceCandidate(new IceCandidate(mid == null ? "0" : mid, indice == null ? 0 : indice, candidato.getString("candidate")));
        call.resolve();
    }

    @PluginMethod
    public void fecharPar(PluginCall call) {
        String par = call.getString("par");
        if (par != null) {
            remetentes.remove(par);
            fecharConexao(pares.remove(par));
        }
        call.resolve();
    }

    // ------------------------------------------------------------------
    // Auxiliares
    // ------------------------------------------------------------------

    private void lerOpcoes(PluginCall call) {
        Integer f = call.getInt("fps");
        if (f != null && f > 0 && f <= 60) fps = f;
        Integer maior = call.getInt("ladoMaior");
        Integer menor = call.getInt("ladoMenor");
        if (maior != null && maior >= 320 && maior <= 1920) ladoMaior = maior;
        if (menor != null && menor >= 180 && menor <= 1080) ladoMenor = menor;
        Integer taxa = call.getInt("maxBitrate");
        if (taxa != null && taxa >= 500_000 && taxa <= 12_000_000) maxBitrate = taxa;

        servidoresIce.clear();
        JSArray lista = call.getArray("iceServers");
        try {
            if (lista != null) {
                for (int i = 0; i < lista.length(); i++) {
                    JSONObject servidor = lista.getJSONObject(i);
                    Object urls = servidor.get("urls");
                    List<String> enderecos = new ArrayList<>();
                    if (urls instanceof JSONArray) {
                        JSONArray arr = (JSONArray) urls;
                        for (int j = 0; j < arr.length(); j++) enderecos.add(arr.getString(j));
                    } else {
                        enderecos.add(String.valueOf(urls));
                    }
                    PeerConnection.IceServer.Builder construtor = PeerConnection.IceServer.builder(enderecos);
                    if (servidor.has("username")) construtor.setUsername(servidor.getString("username"));
                    if (servidor.has("credential")) construtor.setPassword(servidor.getString("credential"));
                    servidoresIce.add(construtor.createIceServer());
                }
            }
        } catch (Exception ignorado) {
            // lista inválida: usa o STUN padrão abaixo
        }
        if (servidoresIce.isEmpty()) {
            servidoresIce.add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer());
        }
    }

    private void prepararFabrica() {
        if (fabrica != null) return;
        PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(getContext().getApplicationContext()).createInitializationOptions());
        egl = EglBase.create();
        fabrica = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(new DefaultVideoEncoderFactory(egl.getEglBaseContext(), true, true))
            .setVideoDecoderFactory(new DefaultVideoDecoderFactory(egl.getEglBaseContext()))
            .createPeerConnectionFactory();
    }

    /** Tamanho real da tela, reduzido (sem distorcer) para caber em 1920×1080. */
    private void calcularTamanho() {
        DisplayMetrics metricas = new DisplayMetrics();
        DisplayManager telas = (DisplayManager) getContext().getSystemService(Context.DISPLAY_SERVICE);
        Display tela = telas == null ? null : telas.getDisplay(Display.DEFAULT_DISPLAY);
        if (tela != null) tela.getRealMetrics(metricas);
        else metricas = getContext().getResources().getDisplayMetrics();

        int w = Math.max(1, metricas.widthPixels);
        int h = Math.max(1, metricas.heightPixels);
        double limiteW = w >= h ? ladoMaior : ladoMenor;
        double limiteH = w >= h ? ladoMenor : ladoMaior;
        double escala = Math.min(1.0, Math.min(limiteW / w, limiteH / h));
        largura = ((int) Math.round(w * escala)) & ~1;
        altura = ((int) Math.round(h * escala)) & ~1;
    }

    private JSObject tamanho() {
        JSObject resposta = new JSObject();
        resposta.put("largura", largura);
        resposta.put("altura", altura);
        resposta.put("fps", fps);
        return resposta;
    }

    /** Sem reduzir a resolução; taxa alta para manter a fluidez. */
    private void ajustarQualidade(RtpSender remetente) {
        try {
            RtpParameters parametros = remetente.getParameters();
            if (parametros == null || parametros.encodings == null || parametros.encodings.isEmpty()) return;
            for (RtpParameters.Encoding codificacao : parametros.encodings) {
                codificacao.maxBitrateBps = maxBitrate;
                codificacao.maxFramerate = fps;
                codificacao.scaleResolutionDownBy = 1.0;
            }
            parametros.degradationPreference = RtpParameters.DegradationPreference.MAINTAIN_RESOLUTION;
            remetente.setParameters(parametros);
        } catch (Exception ignorado) {
            // versão sem esses parâmetros: segue com o padrão
        }
    }

    private void fecharConexao(PeerConnection pc) {
        if (pc == null) return;
        try {
            pc.close();
            pc.dispose();
        } catch (Exception ignorado) {
            // já fechada
        }
    }

    private class ObservadorPar implements PeerConnection.Observer {

        private final String par;

        ObservadorPar(String par) {
            this.par = par;
        }

        public void onIceCandidate(IceCandidate candidato) {
            JSObject dados = new JSObject();
            dados.put("candidate", candidato.sdp);
            dados.put("sdpMid", candidato.sdpMid);
            dados.put("sdpMLineIndex", candidato.sdpMLineIndex);
            JSObject evento = new JSObject();
            evento.put("par", par);
            evento.put("candidato", dados);
            notifyListeners("candidato", evento);
        }

        public void onIceConnectionChange(PeerConnection.IceConnectionState estado) {
            JSObject evento = new JSObject();
            evento.put("par", par);
            evento.put("estado", estado.name().toLowerCase());
            notifyListeners("estado", evento);
        }

        public void onSignalingChange(PeerConnection.SignalingState estado) {}

        public void onIceConnectionReceivingChange(boolean recebendo) {}

        public void onIceGatheringChange(PeerConnection.IceGatheringState estado) {}

        public void onIceCandidatesRemoved(IceCandidate[] candidatos) {}

        public void onAddStream(MediaStream stream) {}

        public void onRemoveStream(MediaStream stream) {}

        public void onDataChannel(DataChannel canal) {}

        public void onRenegotiationNeeded() {}
    }

    /** Observador de SDP que recusa a chamada em caso de erro. */
    private abstract static class ObservadorSdp implements SdpObserver {

        private final PluginCall call;

        ObservadorSdp(PluginCall call) {
            this.call = call;
        }

        public void onCreateSuccess(SessionDescription descricao) {}

        public void onSetSuccess() {}

        public void onCreateFailure(String erro) {
            call.reject("Falha na negociação: " + erro);
        }

        public void onSetFailure(String erro) {
            call.reject("Falha na negociação: " + erro);
        }
    }
}
