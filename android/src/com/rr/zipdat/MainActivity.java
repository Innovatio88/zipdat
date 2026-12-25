package com.rr.zipdat;

import android.app.Activity;
import android.content.*;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.*;

/** Shows the Zipdat pages packed inside the app, and saves or shares the finished video. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";   // reserved by Android for pages packed in an app; never contacted
    static final int PICK = 1;
    WebView web;
    ValueCallback<Uri[]> picking;

    SharedPreferences prefs() { return getSharedPreferences("log", 0); }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Thread.UncaughtExceptionHandler old = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            StackTraceElement[] s = e.getStackTrace();
            prefs().edit().putString("crash", e + (s.length > 0 ? " at " + s[0] : "")).commit();
            if (old != null) old.uncaughtException(t, e);
        });
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0C0220);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setAllowFileAccess(false); s.setAllowContentAccess(true); s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "ZipdatAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return page(r.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !HOST.equals(r.getUrl().getHost()); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                prefs().edit().putString("crash", d.didCrash() ? "The page crashed" : "The phone ran out of memory").commit();
                recreate(); return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = cb;
                String[] a = p.getAcceptTypes();
                Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(a.length > 0 && a[0].startsWith("image") ? "image/*" : "audio/*");
                try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException e) { picking = null; return false; }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    WebResourceResponse page(Uri u) {
        String path = u.getPath() == null ? "" : u.getPath().substring(1), ext = path.substring(path.lastIndexOf('.') + 1);
        String type = ext.equals("html") ? "text/html" : ext.equals("js") ? "text/javascript" : ext.equals("css") ? "text/css" : ext.equals("svg") ? "image/svg+xml" : ext.equals("png") ? "image/png" : "application/json";
        try {
            if (HOST.equals(u.getHost())) return new WebResourceResponse(type, "utf-8", getAssets().open("site/" + path));
        } catch (IOException e) { /* not packed: answered as missing below */ }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || picking == null) return;
        picking.onReceiveValue(result == RESULT_OK && data != null && data.getData() != null ? new Uri[]{data.getData()} : null);
        picking = null;
    }

    @Override protected void onDestroy() { if (web != null) web.destroy(); super.onDestroy(); }

    class Bridge {
        Uri uri; OutputStream out;

        @JavascriptInterface public String crash() { String c = prefs().getString("crash", ""); prefs().edit().remove("crash").commit(); return c; }

        @JavascriptInterface public void awake(boolean on) {
            runOnUiThread(() -> { if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }

        /** The video arrives in pieces: begin, chunk..., end. Each returns "" or what went wrong. */
        @JavascriptInterface public String begin(String name) {
            try {
                drop();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Movies/Zipdat"); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                uri = getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
                out = getContentResolver().openOutputStream(uri);
                return "";
            } catch (Exception e) { drop(); return String.valueOf(e.getMessage()); }
        }

        @JavascriptInterface public String chunk(String b64) {
            try { out.write(Base64.decode(b64, Base64.DEFAULT)); return ""; } catch (Exception e) { drop(); return String.valueOf(e.getMessage()); }
        }

        @JavascriptInterface public String end() {
            try {
                out.close(); out = null;
                ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(uri, v, null, null);
                return "";
            } catch (Exception e) { return String.valueOf(e.getMessage()); }
        }

        @JavascriptInterface public void share() {
            if (uri == null || out != null) return;
            Intent i = new Intent(Intent.ACTION_SEND).setType("video/mp4").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", uri));
            runOnUiThread(() -> startActivity(Intent.createChooser(i, null)));
        }

        /** Removes a half-written file. Finished videos are never touched. */
        void drop() {
            if (out == null) return;
            try { out.close(); } catch (IOException e) { /* already failed */ }
            out = null;
            if (uri != null) getContentResolver().delete(uri, null, null);
            uri = null;
        }
    }
}
