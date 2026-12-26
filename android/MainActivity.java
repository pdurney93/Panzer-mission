package io.github.pdurney93.ironfront;

import android.app.Activity;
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

/** An asset-only WebView. No HTTP server, native JS bridge, or internet permission. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private WebView game;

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
        settings.setUserAgentString(settings.getUserAgentString() + " IronFrontAndroid/16");
        game.setWebViewClient(new LocalClient(getAssets()));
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
            game.destroy();
            game = null;
        }
        super.onDestroy();
    }
}
