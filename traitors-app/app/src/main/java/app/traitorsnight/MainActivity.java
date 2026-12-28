package app.traitorsnight;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.util.regex.Pattern;

/** The game's window: shows the game files that are inside the app and gives them alerts, camera, sharing and updates. */
public class MainActivity extends Activity {
    static volatile boolean visible;
    private static final int ASK_ALERTS = 1, ASK_CAMERA = 2, PICK = 3;
    private static final Pattern ROOM = Pattern.compile("[A-Za-z0-9]{3,8}"), TOKEN = Pattern.compile("[A-Za-z0-9_-]{20,60000}");

    private FrameLayout root;
    private WebView web;
    private WebFiles files;
    private PermissionRequest camera;
    private ValueCallback<Uri[]> picker;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        AlertService.channels(this);
        if (BuildConfig.DEBUG && getIntent().hasExtra("release")) Prefs.of(this).edit().putString("release", getIntent().getStringExtra("release")).commit();
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.night));
        root.setOnApplyWindowInsetsListener(MainActivity::insets);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        build(start(getIntent()));
        AlertService.sync(this);
        lookForUpdate();
    }

    @SuppressWarnings("deprecation")
    private static WindowInsets insets(View v, WindowInsets w) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = w.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        }
        v.setPadding(w.getSystemWindowInsetLeft(), w.getSystemWindowInsetTop(), w.getSystemWindowInsetRight(), w.getSystemWindowInsetBottom());
        return w.consumeSystemWindowInsets();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void build(String url) {
        files = new WebFiles(this);
        root.removeAllViews();
        try { web = new WebView(this); } catch (RuntimeException e) {
            TextView t = new TextView(this);
            t.setText(R.string.no_webview); t.setTextColor(0xFFF5E9D6); t.setTextSize(18); t.setGravity(Gravity.CENTER); t.setPadding(60, 60, 60, 60);
            root.addView(t);
            return;
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.setBackgroundColor(getColor(R.color.night));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setTextZoom(Math.min(120, s.getTextZoom()));
        web.addJavascriptInterface(new Bridge(), "TNApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.loadUrl(url);
    }

    private void lookForUpdate() {
        if (files == null) return;
        WebFiles f = files;
        new Thread(() -> { String r = f.update(); if (!r.isEmpty()) runOnUiThread(() -> js("window.TNUpdate&&TNUpdate('" + r + "')")); }, "update").start();
    }

    private void js(String code) { if (web != null) web.evaluateJavascript(code, null); }

    // ---- links ----

    /** Which page to open: a server from an alert or an "open in the app" link, or the last one. */
    private String start(Intent i) {
        Uri u = link(i);
        if (u == null) return WebFiles.HOME;
        String room = param(u, "room", ROOM), owner = param(u, "owner", TOKEN);
        return WebFiles.HOME + (room == null ? "" : "?room=" + room) + (owner == null ? "" : "#owner=" + owner);
    }

    private static Uri link(Intent i) {
        if (i == null) return null;
        String click = i.getStringExtra("click");
        if (click != null) { Uri u = Uri.parse(click); return u.isHierarchical() ? u.buildUpon().appendQueryParameter("fromAlert", "1").build() : null; }
        Uri d = i.getData();
        return Intent.ACTION_VIEW.equals(i.getAction()) && d != null && "traitorsnight".equals(d.getScheme()) && d.isHierarchical() ? d : null;
    }

    private static String param(Uri u, String k, Pattern ok) { String v = u.getQueryParameter(k); return v != null && ok.matcher(v).matches() ? v : null; }

    private void moveSeat(Intent i) {
        Uri u = link(i);
        String move = u == null || u.getQueryParameter("fromAlert") != null ? null : param(u, "move", TOKEN);
        if (move == null) return;
        setIntent(new Intent(this, MainActivity.class));
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert).setTitle(R.string.move_title).setMessage(R.string.move_txt)
                .setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.move_yes, (d, w) -> load(WebFiles.HOME + "#move=" + move)).show();
    }

    /** A page address that only differs after the # does not reload by itself. */
    private void load(String url) { if (web == null) return; web.loadUrl("about:blank"); web.loadUrl(url); }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        Uri u = link(i);
        if (u == null) return;
        String room = param(u, "room", ROOM), here = web == null || web.getUrl() == null ? null : Uri.parse(web.getUrl()).getQueryParameter("room");
        if (param(u, "owner", TOKEN) != null || (room != null && !room.equalsIgnoreCase(here))) load(start(i));
    }

    @Override protected void onResume() {
        super.onResume();
        visible = true;
        if (web != null) web.onResume();
        js("window.TNResume&&TNResume()");
        moveSeat(getIntent());
    }

    @Override protected void onPause() {
        visible = false;
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (web != null) { root.removeAllViews(); web.destroy(); web = null; }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation") @SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        // the page closes whatever is open; if nothing is, the game steps into the background and keeps running
        web.evaluateJavascript("!!(window.TNBack&&TNBack())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    // ---- alerts, camera, pictures ----

    @SuppressLint("BatteryLife")
    private void keepAlive() {
        SharedPreferences p = Prefs.of(this);
        if (p.getBoolean("askedBattery", false) || getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
        p.edit().putBoolean("askedBattery", true).apply();
        try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); } catch (ActivityNotFoundException ignored) { }
    }

    private void alertsReady(boolean asked) {
        if (Prefs.mayNotify(this)) { AlertService.sync(this); if (asked) keepAlive(); }
        else if (asked) {
            // refused before: Android no longer shows its question, so open the settings page
            try { startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); } catch (ActivityNotFoundException ignored) { }
        }
        js("window.TNResume&&TNResume()");
    }

    @Override public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        boolean ok = res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED;
        if (code == ASK_ALERTS) { if (ok) alertsReady(true); else js("window.TNResume&&TNResume()"); }
        if (code == ASK_CAMERA && camera != null) { PermissionRequest r = camera; camera = null; if (ok) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); else r.deny(); }
    }

    @SuppressWarnings("deprecation")
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || picker == null) return;
        ValueCallback<Uri[]> cb = picker;
        picker = null;
        Uri u = result == RESULT_OK && data != null ? data.getData() : null;
        cb.onReceiveValue(u == null ? null : new Uri[]{u});
    }

    private final class Chrome extends WebChromeClient {
        @Override public void onPermissionRequest(PermissionRequest r) {
            boolean ours = WebFiles.HOST.equals(r.getOrigin().getHost()), cam = false;
            for (String x : r.getResources()) cam |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(x);
            if (!ours || !cam) { r.deny(); return; }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else { camera = r; requestPermissions(new String[]{Manifest.permission.CAMERA}, ASK_CAMERA); }
        }

        @SuppressWarnings("deprecation")
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (picker != null) picker.onReceiveValue(null);
            picker = cb;
            try { startActivityForResult(Intent.createChooser(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), getString(R.string.pick)), PICK); }
            catch (ActivityNotFoundException e) { picker = null; return false; }
            return true;
        }
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return WebFiles.HOST.equals(r.getUrl().getHost()) ? files.open(r.getUrl()) : null;
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (WebFiles.HOST.equals(u.getHost())) return false;
            outside(u);
            return true;
        }

        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            // the phone needed the memory: open the same page again
            String url = v.getUrl();
            root.removeAllViews();
            v.destroy();
            web = null;
            build(url != null && url.startsWith("https://" + WebFiles.HOST) ? url : WebFiles.HOME);
            return true;
        }
    }

    private void outside(Uri u) {
        if (!"https".equals(u.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (ActivityNotFoundException ignored) { }
    }

    /** What the game page may ask the phone to do. Only the app's own files ever run in this window. */
    private final class Bridge {
        @JavascriptInterface public int build() { return files.build(); }

        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }

        @JavascriptInterface public String alertsState() { return Prefs.wantAlerts(MainActivity.this) && Prefs.mayNotify(MainActivity.this) ? "on" : "off"; }

        @JavascriptInterface public void alertsOn(String topic, String ntfy) { alerts(topic, ntfy, true); }

        /** At every start: the same topic again, without asking for anything. */
        @JavascriptInterface public void alertsKeep(String topic, String ntfy) { alerts(topic, ntfy, false); }

        private void alerts(String topic, String ntfy, boolean ask) {
            if (topic == null || !topic.matches("tn-[a-z0-9]{12,30}") || ntfy == null || !(ntfy.startsWith("https://") || BuildConfig.DEBUG)) return;
            SharedPreferences p = Prefs.of(MainActivity.this);
            SharedPreferences.Editor e = p.edit().putBoolean("alerts", true).putString("ntfy", ntfy);
            if (!topic.equals(p.getString("topic", null)) || !ntfy.equals(p.getString("ntfy", null))) e.putString("topic", topic).remove("last");
            if (ask) e.remove("last");
            e.commit();
            runOnUiThread(() -> {
                if (ask && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && (!p.getBoolean("askedNotify", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
                    p.edit().putBoolean("askedNotify", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK_ALERTS);
                } else alertsReady(ask);
            });
        }

        @JavascriptInterface public void alertsOff() {
            Prefs.of(MainActivity.this).edit().putBoolean("alerts", false).commit();
            AlertService.sync(MainActivity.this);
        }

        @JavascriptInterface public void mute(String room, String game) { if (room != null && ROOM.matcher(room).matches()) Prefs.of(MainActivity.this).edit().putString("mute:" + room, game).apply(); }

        @JavascriptInterface public void copy(String text) { runOnUiThread(() -> getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Traitors Night", text))); }

        @JavascriptInterface public void share(String text) { runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))); }

        @JavascriptInterface public void browse(String url) { runOnUiThread(() -> outside(Uri.parse(url))); }

        /** Loads the newer game files that update() put in place. */
        @JavascriptInterface public void reload() { runOnUiThread(() -> { String u = web == null ? null : web.getUrl(); if (web != null) { root.removeAllViews(); web.destroy(); web = null; } MainActivity.this.build(u == null ? WebFiles.HOME : u); }); }
    }
}
