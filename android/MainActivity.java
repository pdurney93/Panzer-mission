package io.github.pdurney93.ironfront;

import android.app.Activity;
import android.content.Intent;
import android.util.Base64;
import android.widget.Toast;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Locale;

/** An asset-only WebView. MP4 export through the system file picker, no internet permission. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private WebView game;

    // The bridge accepts only a bounded stream of MP4 bytes. It exposes no
    // arbitrary paths, file reads, URLs, API keys or network access to the page.
    private static final int CREATE_FILM = 209;
    private final FilmSave filmSave = new FilmSave();
    public final class FilmSave {
        private File file;
        private FileOutputStream stream;
        private long remaining;
        private boolean choosing;

        @JavascriptInterface public synchronized boolean begin(int length) {
            if (choosing || length < 16 || length > 128 * 1024 * 1024) return false;
            cancel();
            try {
                file = File.createTempFile("replay-", ".mp4", getCacheDir());
                stream = new FileOutputStream(file);
                remaining = length;
                return true;
            } catch (IOException e) {
                cancel();
                return false;
            }
        }

        @JavascriptInterface public synchronized boolean write(String chunk) {
            if (stream == null || chunk == null || chunk.length() > 262144) return false;
            try {
                byte[] data = Base64.decode(chunk, Base64.NO_WRAP);
                if (data.length > remaining) return false;
                if (stream.getChannel().position() == 0 && (data.length < 12 ||
                        data[4] != 'f' || data[5] != 't' || data[6] != 'y' || data[7] != 'p')) return false;
                stream.write(data);
                remaining -= data.length;
                return true;
            } catch (IOException | IllegalArgumentException e) { return false; }
        }

        @JavascriptInterface public synchronized void cancel() {
            if (choosing) return;
            if (stream != null) try { stream.close(); } catch (IOException ignored) {}
            if (file != null) file.delete();
            file = null;
            stream = null;
        }

        @JavascriptInterface public synchronized void save() {
            if (remaining != 0 || stream == null || choosing) return;
            try { stream.close(); } catch (IOException e) { cancel(); return; }
            stream = null;
            choosing = true;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    picker.addCategory(Intent.CATEGORY_OPENABLE);
                    picker.setType("video/mp4");
                    picker.putExtra(Intent.EXTRA_TITLE, "Iron-Front-Replay.mp4");
                    try { startActivityForResult(picker, CREATE_FILM); }
                    catch (android.content.ActivityNotFoundException ex) {
                        finishSave(null);
                        Toast.makeText(MainActivity.this, "No file picker installed", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        synchronized void finishSave(Uri destination) {
            if (!choosing || file == null) return;
            choosing = false;
            final File temp = file;
            file = null;
            if (destination == null || !"content".equals(destination.getScheme())) {
                temp.delete();
                return;
            }
            new Thread(new Runnable() {
                @Override public void run() {
                    String message;
                    try (FileInputStream in = new FileInputStream(temp);
                            OutputStream out = getContentResolver().openOutputStream(destination)) {
                        if (out == null) throw new IOException();
                        byte[] bytes = new byte[65536];
                        int count;
                        while ((count = in.read(bytes)) != -1) out.write(bytes, 0, count);
                        message = "Replay saved";
                    } catch (IOException | SecurityException e) {
                        message = "Could not save replay";
                    } finally {
                        temp.delete();
                    }
                    final String text = message;
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            Toast.makeText(getApplicationContext(), text, Toast.LENGTH_SHORT).show();
                        }
                    });
                }
            }, "replay-save").start();
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == CREATE_FILM) filmSave.finishSave(
            result == RESULT_OK && data != null ? data.getData() : null);
    }

    private static String mime(String path) {
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".ttf")) return "font/ttf";
        if (path.endsWith(".jpg")) return "image/jpeg";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".webm")) return "video/webm";
        return "application/octet-stream";
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static final class LocalClient extends WebViewClient {
        private final AssetManager assets;
        LocalClient(AssetManager assets) { this.assets = assets; }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            return !HOME.equals(req.getUrl().toString());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            String path = uri.getPath();
            if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getAuthority()) ||
                    !"GET".equals(req.getMethod()) || path == null || !path.startsWith("/") ||
                    path.contains("..") || path.contains("\\") || path.contains("//")) return missing();
            String name = path.equals("/") ? "index.html" : path.substring(1);
            String type = mime(name.toLowerCase(Locale.ROOT));
            try {
                return new WebResourceResponse(type, type.startsWith("text/") ? "UTF-8" : null,
                    200, "OK", Collections.singletonMap("Cache-Control", "no-store"),
                    assets.open(name, AssetManager.ACCESS_STREAMING));
            } catch (IOException e) { return missing(); }
        }
    }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (WebView.getCurrentWebViewPackage() == null) {
            TextView info = new TextView(this);
            info.setText("Install or enable Android System WebView to play Iron Front Command.");
            setContentView(info);
            return;
        }
        game = new WebView(this);
        game.setBackgroundColor(0xff12181b);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        settings.setUseWideViewPort(true);
        settings.setTextZoom(100);
        settings.setUserAgentString(settings.getUserAgentString() + " IronFrontAndroid/22");
        game.setWebViewClient(new LocalClient(getAssets()));
        game.addJavascriptInterface(filmSave, "FilmSave");
        game.setWebChromeClient(new WebChromeClient());
        setContentView(game);
        game.loadUrl(HOME);
    }

    @SuppressWarnings("deprecation")
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION |
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override public void onBackPressed() {
        if (game == null) { finish(); return; }
        game.evaluateJavascript("Boolean(window.__androidBack?.())", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) {
                if ("false".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    @Override protected void onPause() {
        if (game != null) {
            game.evaluateJavascript("window.__ironSuspend?.()", null);
            game.onPause();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (game != null) {
            game.onResume();
            game.evaluateJavascript("window.__ironResume?.()", null);
        }
    }

    @Override protected void onDestroy() {
        if (game != null) {
            ((android.view.ViewGroup) game.getParent()).removeView(game);
            game.removeJavascriptInterface("FilmSave");
            filmSave.finishSave(null);
            filmSave.cancel();
            game.destroy();
            game = null;
        }
        super.onDestroy();
    }
}
