package app.traitorsnight;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After a restart, an update, or a phone that stopped the listener: listen again. */
public class WakeReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { if (Prefs.wantAlerts(c)) AlertService.sync(c); }
}
