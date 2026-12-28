package app.traitorsnight;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

/** What this phone remembers outside the game page. */
final class Prefs {
    private Prefs() {}

    static SharedPreferences of(Context c) { return c.getSharedPreferences("app", Context.MODE_PRIVATE); }

    static boolean wantAlerts(Context c) { return of(c).getBoolean("alerts", false) && of(c).getString("topic", null) != null; }

    static boolean mayNotify(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }
}
