package gg.arena.telanativa;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * Serviço em primeiro plano exigido pelo Android para capturar a tela
 * (tipo "mediaProjection"). Mostra a notificação "Transmitindo a sua tela"
 * enquanto a transmissão do ARENA Lobby estiver ativa.
 */
public class ServicoTela extends Service {

    static final String CANAL = "arena_transmissao";
    static final int ID_NOTIFICACAO = 4127;

    /** Executado (na thread principal) assim que o serviço entra em primeiro plano. */
    static volatile Runnable aoIniciar;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager gerenciador = getSystemService(NotificationManager.class);
        if (gerenciador != null && gerenciador.getNotificationChannel(CANAL) == null) {
            NotificationChannel canal = new NotificationChannel(CANAL, "Transmissão de tela", NotificationManager.IMPORTANCE_LOW);
            canal.setDescription("Aviso exibido enquanto você transmite a tela no ARENA Lobby");
            gerenciador.createNotificationChannel(canal);
        }

        Intent abrir = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent toque = abrir == null
            ? null
            : PendingIntent.getActivity(this, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification.Builder construtor = new Notification.Builder(this, CANAL)
            .setContentTitle("ARENA Lobby")
            .setContentText("Transmitindo a sua tela")
            .setSmallIcon(getApplicationInfo().icon)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_SERVICE);
        if (toque != null) construtor.setContentIntent(toque);
        Notification notificacao = construtor.build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(ID_NOTIFICACAO, notificacao, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(ID_NOTIFICACAO, notificacao);
        }

        Runnable acao = aoIniciar;
        aoIniciar = null;
        if (acao != null) new Handler(Looper.getMainLooper()).post(acao);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
