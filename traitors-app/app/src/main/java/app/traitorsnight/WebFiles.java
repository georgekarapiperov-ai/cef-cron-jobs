package app.traitorsnight;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.util.Log;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.CertificateFactory;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** The game files: the ones inside the app, or a newer set the app fetched from GitHub and checked. */
final class WebFiles {
    static final String HOST = "appassets.androidplatform.net"; // reserved by Google for files inside apps
    static final String HOME = "https://" + HOST + "/index.html";
    private static final String RELEASE = "https://github.com/georgekarapiperov-ai/cef-cron-jobs/releases/download/traitors-app/";
    private static final String TAG = "TraitorsFiles";
    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        String[] t = {"html", "text/html", "js", "text/javascript", "mjs", "text/javascript", "json", "application/json", "css", "text/css",
                "png", "image/png", "jpg", "image/jpeg", "wasm", "application/wasm", "tflite", "application/octet-stream", "woff2", "font/woff2"};
        for (int i = 0; i < t.length; i += 2) TYPES.put(t[i], t[i + 1]);
    }

    private final Context app;
    private final File dir; // newer files, or null

    WebFiles(Context c) {
        app = c.getApplicationContext();
        int n = Prefs.of(app).getInt("web", 0);
        File d = new File(app.getFilesDir(), "web/" + n);
        dir = n > BuildConfig.BUILD && Prefs.of(app).getInt("webNative", 0) == BuildConfig.NATIVE && new File(d, "index.html").isFile() ? d : null;
    }

    /** Older files nobody uses any more. Not at the start, so the game opens at once. */
    private void tidy() {
        File[] all = new File(app.getFilesDir(), "web").listFiles();
        if (all != null) for (File f : all) if (!f.equals(dir)) wipe(f);
    }

    int build() { return dir == null ? BuildConfig.BUILD : Prefs.of(app).getInt("web", 0); }

    WebResourceResponse open(Uri u) {
        String p = u.getPath();
        if (p == null || p.contains("..")) return missing();
        p = p.equals("/") ? "index.html" : p.substring(1);
        String type = TYPES.get(p.substring(p.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT));
        if (type == null) return missing();
        InputStream in = null;
        if (dir != null) {
            File f = new File(dir, p);
            try { if (f.isFile() && f.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) in = new FileInputStream(f); } catch (IOException ignored) { }
        }
        if (in == null) try { in = app.getAssets().open("web/" + p); } catch (IOException e) { return missing(); }
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-cache");
        return new WebResourceResponse(type, type.startsWith("text/") || type.endsWith("json") ? "utf-8" : null, 200, "OK", h, in);
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** Looks for newer files. Returns "web" when they are ready for the next start, "app" when a new app is out, else "". */
    String update() {
        // the build test serves its own release; every other build only ever asks GitHub
        String from = BuildConfig.DEBUG ? Prefs.of(app).getString("release", null) : RELEASE;
        if (from == null) return "";
        tidy();
        try {
            JSONObject v = new JSONObject(new String(get(from + "version.json", 20_000), StandardCharsets.UTF_8));
            int build = v.getInt("build");
            if (v.getInt("native") > BuildConfig.NATIVE) return "app";
            if (v.getInt("native") != BuildConfig.NATIVE || build <= build()) return "";
            byte[] zip = get(from + v.getString("zip"), 40_000_000);
            // only files signed with the same key as this app are accepted
            java.security.Signature s = java.security.Signature.getInstance("SHA256withRSA");
            s.initVerify(CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(signer())));
            s.update((build + ":").getBytes(StandardCharsets.UTF_8));
            s.update(zip);
            if (!s.verify(Base64.decode(v.getString("sig"), Base64.DEFAULT))) { Log.w(TAG, "wrong signature"); return ""; }
            File out = new File(app.getFilesDir(), "web/" + build);
            wipe(out);
            unzip(zip, out);
            if (!new File(out, "index.html").isFile()) { wipe(out); return ""; }
            Prefs.of(app).edit().putInt("web", build).putInt("webNative", BuildConfig.NATIVE).apply();
            return "web";
        } catch (Exception e) {
            Log.i(TAG, "no update: " + e.getClass().getSimpleName());
            return "";
        }
    }

    private byte[] signer() throws PackageManager.NameNotFoundException {
        PackageManager pm = app.getPackageManager();
        Signature[] s;
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo i = pm.getPackageInfo(app.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            s = i.signingInfo.getApkContentsSigners();
        } else {
            @SuppressWarnings("deprecation") @android.annotation.SuppressLint("PackageManagerGetSignatures") PackageInfo i = pm.getPackageInfo(app.getPackageName(), PackageManager.GET_SIGNATURES);
            s = i.signatures;
        }
        return s[0].toByteArray();
    }

    private static byte[] get(String url, int max) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setUseCaches(false);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            try (InputStream in = c.getInputStream()) { for (int n; (n = in.read(b)) > 0; ) { o.write(b, 0, n); if (o.size() > max) throw new IOException("too big"); } }
            return o.toByteArray();
        } finally { c.disconnect(); }
    }

    private static void unzip(byte[] zip, File out) throws IOException {
        String root = out.getCanonicalPath() + File.separator;
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(zip))) {
            byte[] b = new byte[16384];
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                File f = new File(out, e.getName());
                if (!f.getCanonicalPath().startsWith(root)) throw new IOException("bad path");
                if (e.isDirectory()) continue;
                File p = f.getParentFile();
                if (p == null || (!p.isDirectory() && !p.mkdirs())) throw new IOException("mkdir");
                try (FileOutputStream o = new FileOutputStream(f)) { for (int n; (n = z.read(b)) > 0; ) o.write(b, 0, n); }
            }
        }
    }

    private static void wipe(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) wipe(x);
        if (!f.delete() && f.exists()) Log.w(TAG, "left over " + f.getName());
    }
}
