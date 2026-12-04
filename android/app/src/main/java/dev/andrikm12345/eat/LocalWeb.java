package dev.andrikm12345.eat;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URLConnection;
import java.util.HashMap;
import java.util.Map;

/** An HTTPS origin for the bundled app, with the existing API handled normally by WebView. */
final class LocalWeb {
    static final String HOST = "eat.andrikm12345.workers.dev";
    static final String ORIGIN = "https://" + HOST;
    private static final Map<String, String> HEADERS = new HashMap<>();
    static {
        HEADERS.put("Cache-Control", "no-store");
        HEADERS.put("X-Content-Type-Options", "nosniff");
        HEADERS.put("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
        HEADERS.put("Content-Security-Policy", "default-src 'self'; script-src 'self'; "
                + "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; "
                + "connect-src 'self' https: wss://" + HOST + "; media-src 'self' blob: mediastream:; "
                + "frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'");
    }
    private final AssetManager assets;

    LocalWeb(AssetManager assets) { this.assets = assets; }

    static boolean isApp(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getHost())
                && url.getUserInfo() == null && (url.getPort() == -1 || url.getPort() == 443);
    }

    static boolean isApi(String path) { return path != null && path.startsWith("/api/"); }

    WebResourceResponse respond(WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!isApp(url)) return request.isForMainFrame() ? notFound() : null;
        String path = url.getPath();
        if (isApi(path)) return request.isForMainFrame() ? notFound() : null;
        if (!"GET".equals(request.getMethod()) || path == null || !path.startsWith("/")
                || path.contains("\\") || path.indexOf(0) >= 0) return notFound();
        for (String segment : path.split("/"))
            if ("..".equals(segment) || ".".equals(segment)) return notFound();
        // Android has no service worker. Resolve full-page routes from the APK, even offline.
        String asset = request.isForMainFrame() ? "index.html" : path.substring(1);
        try {
            return new WebResourceResponse(mime(asset), "UTF-8", 200, "OK", HEADERS,
                    assets.open("web/" + asset, AssetManager.ACCESS_STREAMING));
        } catch (IOException ignored) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", HEADERS,
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String name) {
        if (name.endsWith(".js")) return "application/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".svg")) return "image/svg+xml";
        if (name.endsWith(".woff2")) return "font/woff2";
        if (name.endsWith(".json")) return "application/json";
        String type = URLConnection.guessContentTypeFromName(name);
        return type != null ? type : "application/octet-stream";
    }
}
