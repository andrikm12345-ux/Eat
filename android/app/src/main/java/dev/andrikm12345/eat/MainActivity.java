package dev.andrikm12345.eat;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int CHOOSE_FILE = 1;
    private static final int TAKE_PHOTO = 2;
    private static final int CAMERA_PERMISSION = 3;
    private static final int CREATE_DOCUMENT = 4;
    private static final int INSTALL_PERMISSION = 5;
    private static final long DAY_MS = 24 * 60 * 60 * 1000L;
    private static final int MAX_EXPORT_BASE64 = 48 * 1024 * 1024;

    private final ExecutorService background = Executors.newSingleThreadExecutor();
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;
    private String exportData;
    private String exportId;
    private boolean updating;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout content = new FrameLayout(this);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        content.setBackgroundColor(dark ? 0xff111513 : 0xfff4f1ec);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            content.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets padding = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(padding.left, padding.top, padding.right, padding.bottom);
                return WindowInsets.CONSUMED;
            });
        }

        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        // System picker grants access to content:// photos and documents selected by the user.
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new AndroidActions(), "EatAndroid");
        web.setWebViewClient(new AppClient());
        web.setWebChromeClient(new Chrome());
        content.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(LocalWeb.ORIGIN + "/");
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        checkUpdates(false);
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (cameraRequest != null) cameraRequest.deny();
        finishPicker(null);
        background.shutdownNow();
        if (web != null) {
            web.removeJavascriptInterface("EatAndroid");
            ((FrameLayout) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    private final class AppClient extends WebViewClient {
        private final LocalWeb local = new LocalWeb(getAssets());

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return local.respond(request);
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return true;
            Uri url = request.getUrl();
            if (LocalWeb.isApp(url)) return LocalWeb.isApi(url.getPath());
            if (request.hasGesture() && Arrays.asList("https", "http", "mailto", "tel").contains(url.getScheme())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                    message("Нет приложения для этой ссылки.");
                }
            }
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                    FileChooserParams params) {
            finishPicker(null);
            fileCallback = callback;
            if (params.isCaptureEnabled()) {
                if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION);
                } else takePhoto();
                return true;
            }
            try {
                startActivityForResult(params.createIntent(), CHOOSE_FILE);
            } catch (ActivityNotFoundException ignored) {
                finishPicker(null);
                message("Не удалось открыть выбор файлов.");
            }
            return true;
        }

        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!LocalWeb.isApp(request.getOrigin())
                    || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                return;
            }
            if (cameraRequest != null) cameraRequest.deny();
            cameraRequest = request;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION);
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (cameraRequest == request) cameraRequest = null;
        }
    }

    private void takePhoto() {
        Uri output = AppFiles.uri(AppFiles.CAMERA);
        try (FileOutputStream ignored = new FileOutputStream(new File(getCacheDir(), AppFiles.CAMERA))) {
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, output);
            intent.setClipData(ClipData.newRawUri("photo", output));
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, TAKE_PHOTO);
        } catch (Exception ignored) {
            finishPicker(null);
            message("Не удалось открыть камеру.");
        }
    }

    private void finishPicker(Uri[] files) {
        ValueCallback<Uri[]> callback = fileCallback;
        fileCallback = null;
        if (callback != null) callback.onReceiveValue(files);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != CAMERA_PERMISSION) return;
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (cameraRequest != null) {
            if (granted) cameraRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else cameraRequest.deny();
            cameraRequest = null;
        }
        if (fileCallback != null) {
            if (granted) takePhoto();
            else finishPicker(null);
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == CHOOSE_FILE) finishPicker(WebChromeClient.FileChooserParams.parseResult(result, data));
        if (code == TAKE_PHOTO) finishPicker(result == RESULT_OK
                ? new Uri[]{AppFiles.uri(AppFiles.CAMERA)} : null);
        if (code == CREATE_DOCUMENT) {
            String base64 = exportData;
            String id = exportId;
            exportData = null;
            exportId = null;
            Uri uri = data == null ? null : data.getData();
            if (id != null && result == RESULT_OK && uri != null && "content".equals(uri.getScheme())) {
                background.execute(() -> writeDocument(id, uri, base64));
            } else if (id != null) {
                documentResult(id, "cancelled");
            }
        }
        if (code == INSTALL_PERMISSION) {
            if (getPackageManager().canRequestPackageInstalls()) install();
            else message("Android не разрешил установку обновления.");
        }
    }

    private void writeDocument(String id, Uri uri, String base64) {
        try (OutputStream output = getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IllegalStateException("Could not open output");
            output.write(Base64.decode(base64, Base64.DEFAULT));
        } catch (Exception ignored) {
            documentResult(id, "error");
            return;
        }
        documentResult(id, "saved");
    }

    private void documentResult(String id, String result) {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed()) return;
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('eat-document-result', {detail: {id: "
                    + JSONObject.quote(id) + ", result: " + JSONObject.quote(result) + "}}))", null);
        });
    }

    private final class AndroidActions {
        @JavascriptInterface public void checkForUpdates() { runOnUiThread(() -> checkUpdates(true)); }

        @JavascriptInterface public void copyText(String text) {
            if (text == null || text.length() > 100_000) return;
            runOnUiThread(() -> getSystemService(ClipboardManager.class)
                    .setPrimaryClip(ClipData.newPlainText("Дневник", text)));
        }

        @JavascriptInterface public void shareText(String text) {
            if (text == null || text.length() > 100_000) return;
            runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                    .setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null)));
        }

        @JavascriptInterface public void saveDocument(String id, String name, String mime, String base64) {
            if (id == null || !id.matches("[a-f0-9-]{36}")) return;
            if (base64 == null || base64.length() > MAX_EXPORT_BASE64 || name == null || name.length() > 240
                    || !Arrays.asList("text/csv", "text/calendar", "application/json").contains(mime)) {
                documentResult(id, "error");
                return;
            }
            runOnUiThread(() -> {
                if (exportData != null) {
                    documentResult(id, "error");
                    return;
                }
                try {
                    exportData = base64;
                    exportId = id;
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
                            .putExtra(Intent.EXTRA_TITLE, name), CREATE_DOCUMENT);
                } catch (ActivityNotFoundException ignored) {
                    exportData = null;
                    exportId = null;
                    documentResult(id, "error");
                }
            });
        }
    }

    private void checkUpdates(boolean manual) {
        if (updating) {
            if (manual) message("Проверка или загрузка уже идёт.");
            return;
        }
        long now = System.currentTimeMillis();
        android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        if (!manual && now - prefs.getLong("checkedAt", 0) < DAY_MS) return;
        updating = true;
        background.execute(() -> {
            try {
                int code = (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                ReleaseUpdater.Release release = ReleaseUpdater.check(code);
                prefs.edit().putLong("checkedAt", now).apply();
                runOnUiThread(() -> {
                    updating = false;
                    if (isFinishing() || isDestroyed()) return;
                    if (release == null) {
                        if (manual) message("Установлена актуальная версия «Дневника».");
                    } else {
                        new AlertDialog.Builder(this).setTitle("Доступно обновление «Дневника»")
                                .setMessage("Версия " + release.version)
                                .setNegativeButton("Позже", null)
                                .setPositiveButton("Обновить", (dialog, button) -> download(release))
                                .show();
                    }
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    updating = false;
                    if (manual) message("Не удалось проверить обновления. Проверьте интернет.");
                });
            }
        });
    }

    private void download(ReleaseUpdater.Release release) {
        if (updating) return;
        updating = true;
        message("Скачиваем обновление…");
        background.execute(() -> {
            try {
                ReleaseUpdater.download(this, release);
                runOnUiThread(() -> {
                    updating = false;
                    if (!isFinishing() && !isDestroyed()) install();
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    updating = false;
                    message("Не удалось скачать обновление.");
                });
            }
        });
    }

    private void install() {
        try {
            if (!getPackageManager().canRequestPackageInstalls()) {
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())), INSTALL_PERMISSION);
                return;
            }
            Intent installer = new Intent(Intent.ACTION_VIEW);
            installer.setDataAndType(AppFiles.uri(AppFiles.UPDATE), "application/vnd.android.package-archive");
            installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(installer);
        } catch (ActivityNotFoundException ignored) {
            message("Не удалось открыть установку Android.");
        }
    }

    private void message(String text) {
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) Toast.makeText(this, text, Toast.LENGTH_LONG).show();
        });
    }
}
