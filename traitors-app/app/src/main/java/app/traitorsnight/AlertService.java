package app.traitorsnight;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Listens for this phone's alerts while the game is closed. It holds one quiet connection to the ntfy relay the game
 * already uses, so no Google service and no account is needed. Alerts never say who the Traitors are.
 */
public class AlertService extends Service {
    static final String TAG = "TraitorsAlerts";
    private static final String CH_RUN = "run", CH_GAME = "game";
    private static final int RUN_ID = 1;
    private static final long CHECK_MS = 15 * 60_000L;

    private final Object lock = new Object();
    private volatile boolean stop;
    private volatile HttpURLConnection open;
    private Thread worker;
    private ConnectivityManager.NetworkCallback netCb;

    /** Starts listening if the player turned alerts on. Safe to call at any time. */
    static void sync(Context c) {
        Intent i = new Intent(c, AlertService.class);
        try {
            if (Prefs.wantAlerts(c) && Prefs.mayNotify(c)) c.startForegroundService(i);
            else c.stopService(i);
        } catch (RuntimeException e) {
            // Android refuses this from the background on some phones; the game starts it again when it is opened
            Log.w(TAG, "start refused: " + e.getClass().getSimpleName());
        }
    }

    static void channels(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel run = new NotificationChannel(CH_RUN, c.getString(R.string.ch_run), NotificationManager.IMPORTANCE_MIN);
        run.setDescription(c.getString(R.string.ch_run_txt));
        run.setShowBadge(false);
        NotificationChannel game = new NotificationChannel(CH_GAME, c.getString(R.string.ch_game), NotificationManager.IMPORTANCE_HIGH);
        game.setDescription(c.getString(R.string.ch_game_txt));
        game.enableVibration(true);
        game.setVibrationPattern(new long[]{0, 120, 60, 220});
        nm.createNotificationChannel(run);
        nm.createNotificationChannel(game);
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        channels(this);
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        netCb = new ConnectivityManager.NetworkCallback() {
            @Override public void onAvailable(Network n) { poke(); }
        };
        try { cm.registerDefaultNetworkCallback(netCb); } catch (RuntimeException e) { netCb = null; }
    }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        Notification n = new Notification.Builder(this, CH_RUN)
                .setSmallIcon(R.drawable.ic_stat).setContentTitle(getString(R.string.run_txt))
                .setContentIntent(openGame(this, null, 0)).setOngoing(true).setShowWhen(false)
                .setColor(0xFFD1A84F).setCategory(Notification.CATEGORY_SERVICE).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(RUN_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(RUN_ID, n);
        if (!Prefs.wantAlerts(this)) { stopSelf(); return START_NOT_STICKY; }
        synchronized (lock) {
            if (worker == null || !worker.isAlive()) { stop = false; worker = new Thread(this::listen, "alerts"); worker.start(); }
            else poke();
        }
        scheduleCheck();
        return START_STICKY;
    }

    @Override public void onDestroy() {
        stop = true;
        poke();
        HttpURLConnection c = open;
        if (c != null) new Thread(c::disconnect).start();
        if (netCb != null) try { getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCb); } catch (RuntimeException ignored) { }
        super.onDestroy();
    }

    /** Ends the waiting time between two tries. */
    private void poke() { synchronized (lock) { lock.notifyAll(); } }

    /** Some phones stop services overnight: this wakes the listener up again. */
    private void scheduleCheck() {
        PendingIntent p = PendingIntent.getBroadcast(this, 2, new Intent(this, WakeReceiver.class).setAction("check"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + CHECK_MS, p);
    }

    private void listen() {
        SharedPreferences prefs = Prefs.of(this);
        PowerManager.WakeLock wl = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "traitorsnight:alert");
        wl.setReferenceCounted(false);
        int fails = 0;
        while (!stop) {
            String topic = prefs.getString("topic", ""), base = prefs.getString("ntfy", "https://ntfy.sh");
            String since = prefs.getString("last", null);
            if (since == null) { since = String.valueOf(System.currentTimeMillis() / 1000); prefs.edit().putString("last", since).apply(); }
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(base + "/" + topic + "/json?since=" + Uri.encode(since)).openConnection();
                open = c;
                c.setConnectTimeout(20_000);
                c.setReadTimeout(100_000); // the relay sends a sign of life every 45 seconds
                if (c.getResponseCode() == 400) prefs.edit().remove("last").apply(); // the relay doesn't know our bookmark: start from now
                if (c.getResponseCode() != 200) throw new java.io.IOException("HTTP " + c.getResponseCode());
                Log.i(TAG, "listening");
                BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
                for (String line; !stop && (line = r.readLine()) != null; ) {
                    fails = 0;
                    if (line.isEmpty()) continue;
                    if (!topic.equals(prefs.getString("topic", ""))) break;
                    wl.acquire(10_000);
                    try { handle(new JSONObject(line), prefs); } catch (org.json.JSONException ignored) { }
                }
            } catch (Exception e) {
                if (!stop) Log.i(TAG, "retry after " + e.getClass().getSimpleName());
            } finally {
                open = null;
                if (c != null) c.disconnect();
            }
            if (stop) break;
            long pause = Math.min(5 * 60_000L, 3_000L << Math.min(fails++, 7));
            synchronized (lock) { try { lock.wait(pause); } catch (InterruptedException e) { return; } }
        }
    }

    private void handle(JSONObject m, SharedPreferences prefs) {
        if (!"message".equals(m.optString("event"))) return;
        prefs.edit().putString("last", m.optString("id")).apply();
        // after a long time offline, old news is no longer worth a buzz
        if (m.optLong("time") > 0 && System.currentTimeMillis() / 1000 - m.optLong("time") > 2 * 3600) return;
        String title = m.optString("title", getString(R.string.app_name)), click = m.optString("click", "");
        if (!click.isEmpty()) {
            Uri u = Uri.parse(click);
            String room = u.getQueryParameter("room"), g = u.getQueryParameter("g");
            String muted = room == null ? null : prefs.getString("mute:" + room, null);
            if (muted != null && (g == null || g.equals(muted)) && !"Game over".equals(title)) return;
        }
        // when the game is on screen, the page itself shows what happened
        if (MainActivity.visible) return;
        int id = m.optString("id").hashCode() | 2;
        getSystemService(NotificationManager.class).notify(id, new Notification.Builder(this, CH_GAME)
                .setSmallIcon(R.drawable.ic_stat).setColor(0xFFB3202A)
                .setContentTitle(title).setContentText(m.optString("message"))
                .setStyle(new Notification.BigTextStyle().bigText(m.optString("message")))
                .setContentIntent(openGame(this, click, id)).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_EVENT).build());
        Log.i(TAG, "shown");
    }

    private static PendingIntent openGame(Context c, String click, int id) {
        Intent i = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (click != null && !click.isEmpty()) i.putExtra("click", click);
        return PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
