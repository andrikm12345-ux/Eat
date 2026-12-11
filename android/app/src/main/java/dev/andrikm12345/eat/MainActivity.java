package dev.andrikm12345.eat;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowInsets;
import android.view.ActionMode;
import android.view.KeyEvent;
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
import java.io.OutputStream;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int CHOOSE_FILE = 1;
    private static final int TAKE_PHOTO = 2;
    private static final int CAMERA_PERMISSION = 3;
    private static final int CREATE_DOCUMENT = 4;
    private static final int INSTALL_PERMISSION = 5;
    private static final int NOTIFICATION_PERMISSION = 6;
    private static final long UPDATE_INTERVAL_MS = 2 * 60 * 1000L;
    private static final long UPDATE_MIN_GAP_MS = 30 * 1000L;
    private static final int MAX_EXPORT_BASE64 = 48 * 1024 * 1024;

    private final ExecutorService background = Executors.newSingleThreadExecutor();
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private File cameraFile;
    private PermissionRequest cameraRequest;
    private String exportData;
    private String exportId;
    private boolean updating;
    private boolean foreground;
    private boolean notificationsAllowed;
    private long lastUpdateCheck;
    private RequiredUpdateDialog updateDialog;
    private ReleaseUpdater.Release requiredRelease;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable periodicUpdate = new Runnable() {
        @Override public void run() {
            checkUpdates(false);
            if (foreground) handler.postDelayed(this, UPDATE_INTERVAL_MS);
        }
    };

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

        AndroidNotifications.setup(this);
        web = new WebView(this);
        // Consume link previews and other long-press menus. Editable fields still support Paste.
        web.setOnLongClickListener(view -> {
            WebView.HitTestResult hit = web.getHitTestResult();
            return hit == null || hit.getType() != WebView.HitTestResult.EDIT_TEXT_TYPE;
        });
        web.setOnKeyListener((view, code, event) -> code == KeyEvent.KEYCODE_COPY || code == KeyEvent.KEYCODE_CUT
                || ((event.isCtrlPressed() || event.isMetaPressed())
                && (code == KeyEvent.KEYCODE_C || code == KeyEvent.KEYCODE_X)));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDisabledActionModeMenuItems(WebSettings.MENU_ITEM_SHARE
                | WebSettings.MENU_ITEM_WEB_SEARCH | WebSettings.MENU_ITEM_PROCESS_TEXT);
        settings.setAllowFileAccess(false);
        // System picker grants access to content:// photos and documents selected by the user.
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.addJavascriptInterface(new AndroidActions(), "EatAndroid");
        web.setWebViewClient(new AppClient());
        web.setWebChromeClient(new Chrome());
        content.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);
        if (saved == null || web.restoreState(saved) == null) openScreen(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.hasExtra(AndroidNotifications.ROUTE)) openScreen(intent);
    }

    private void openScreen(Intent intent) {
        String route = intent.getStringExtra(AndroidNotifications.ROUTE);
        if (!Arrays.asList("/friends?view=people", "/friends?view=received", "/progress").contains(route)) route = "/";
        web.loadUrl(LocalWeb.ORIGIN + route);
    }

    @Override public void onActionModeStarted(ActionMode mode) {
        super.onActionModeStarted(mode);
        mode.getMenu().removeItem(android.R.id.copy);
        mode.getMenu().removeItem(android.R.id.cut);
        mode.getMenu().removeItem(android.R.id.shareText);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        boolean allowed = AndroidNotifications.allowed(this);
        if (allowed != notificationsAllowed) {
            notificationsAllowed = allowed;
            AndroidNotifications.reschedule(this);
            FriendNotificationJob.refreshNow(this);
        }
        if (web != null) web.onResume();
        if (requiredRelease != null) showRequiredUpdate();
        checkUpdates(false);
        handler.removeCallbacks(periodicUpdate);
        handler.postDelayed(periodicUpdate, UPDATE_INTERVAL_MS);
    }

    @Override protected void onPause() {
        foreground = false;
        handler.removeCallbacks(periodicUpdate);
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        handler.removeCallbacks(periodicUpdate);
        if (updateDialog != null) updateDialog.dismiss();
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
            if (GalleryPicker.supports(params.getAcceptTypes())) {
                boolean multiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                try {
                    startActivityForResult(GalleryPicker.createIntent(multiple), CHOOSE_FILE);
                    return true;
                } catch (ActivityNotFoundException ignored) {
                    // Some Android builds only provide a handler for the WebView's default intent.
                }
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
        try {
            // WebView reads earlier File objects when analysis starts, after all captures.
            File cache = getCacheDir();
            long cutoff = System.currentTimeMillis() - 24L * 60 * 60 * 1000;
            File[] stale = cache.listFiles(file ->
                    AppFiles.isCameraFile(file.getName()) && file.lastModified() < cutoff);
            if (stale != null) for (File file : stale) file.delete();
            cameraFile = new File(cache, "photo-" + UUID.randomUUID() + ".jpg");
            if (!cameraFile.createNewFile()) throw new IllegalStateException("Camera output exists");
            Uri output = AppFiles.uri(cameraFile.getName());
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, output);
            intent.setClipData(ClipData.newRawUri("photo", output));
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(intent, TAKE_PHOTO);
        } catch (Exception ignored) {
            if (cameraFile != null) cameraFile.delete();
            cameraFile = null;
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
        if (code == NOTIFICATION_PERMISSION) {
            AndroidNotifications.reschedule(this);
            FriendNotificationJob.refreshNow(this);
            return;
        }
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
        if (code == CHOOSE_FILE) {
            Uri[] files = result == RESULT_OK ? GalleryPicker.selectedFiles(data) : null;
            if (result == RESULT_OK && files == null && fileCallback != null) {
                message("Не удалось получить выбранные файлы. Попробуйте выбрать их ещё раз.");
            }
            finishPicker(files);
        }
        if (code == TAKE_PHOTO) {
            File captured = cameraFile;
            cameraFile = null;
            if (result == RESULT_OK && captured != null && captured.length() > 0) {
                finishPicker(new Uri[]{AppFiles.uri(captured.getName())});
            } else {
                if (captured != null) captured.delete();
                finishPicker(null);
                if (result == RESULT_OK) message("Камера не сохранила снимок. Сделайте фото ещё раз.");
            }
        }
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
            else setUpdateStatus("Разрешите CaloriQ устанавливать обновления в настройках телефона.");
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

        @JavascriptInterface public void syncNotifications(String login, String token, String time, String weighedToday) {
            if (login == null || token == null || time == null || weighedToday == null
                    || login.length() > 32 || token.length() > 1024 || time.length() > 5 || weighedToday.length() > 10) return;
            runOnUiThread(() -> {
                AndroidNotifications.sync(MainActivity.this, login, token, time, weighedToday);
                if (!token.isEmpty() && !updating) MainActivity.this.allowNotifications(false);
            });
        }

        @JavascriptInterface public void refreshFriendNotifications() {
            FriendNotificationJob.refreshNow(MainActivity.this);
        }

        @JavascriptInterface public void allowNotifications() {
            runOnUiThread(() -> MainActivity.this.allowNotifications(true));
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

    private void allowNotifications(boolean manual) {
        if (AndroidNotifications.allowed(this)) return;
        android.content.SharedPreferences prefs = AndroidNotifications.state(this);
        boolean asked = prefs.getBoolean("permissionAsked", false);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && (!asked || (manual && shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)))) {
            if (!foreground || requiredRelease != null) return;
            prefs.edit().putBoolean("permissionAsked", true).apply();
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION);
        } else if (manual) {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        }
    }

    private void checkUpdates(boolean manual) {
        if (updating) return;
        if (requiredRelease != null) {
            showRequiredUpdate();
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (!manual && lastUpdateCheck != 0 && now - lastUpdateCheck < UPDATE_MIN_GAP_MS) return;
        lastUpdateCheck = now;
        updating = true;
        background.execute(() -> {
            try {
                int code = (int) getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                ReleaseUpdater.Release release = ReleaseUpdater.check(code);
                runOnUiThread(() -> {
                    updating = false;
                    if (isFinishing() || isDestroyed()) return;
                    if (release == null) {
                        if (manual) message("Установлена актуальная версия CaloriQ.");
                        else if (!AndroidNotifications.state(this).getString("token", "").isEmpty()) allowNotifications(false);
                    } else {
                        requiredRelease = release;
                        showRequiredUpdate();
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

    private void showRequiredUpdate() {
        if (!foreground || isFinishing() || isDestroyed() || requiredRelease == null
                || (updateDialog != null && updateDialog.isShowing())) return;
        updateDialog = new RequiredUpdateDialog(this, requiredRelease.version, () -> download(requiredRelease));
        updateDialog.show();
    }

    private void setUpdateStatus(String status) {
        if (updateDialog != null) updateDialog.setStatus(status);
    }

    private void download(ReleaseUpdater.Release release) {
        if (updating || release == null) return;
        updating = true;
        updateDialog.setDownloadInProgress(true);
        setUpdateStatus("Скачиваем обновление…");
        background.execute(() -> {
            try {
                ReleaseUpdater.download(this, release);
                runOnUiThread(() -> {
                    updating = false;
                    if (isFinishing() || isDestroyed()) return;
                    updateDialog.setDownloadInProgress(false);
                    setUpdateStatus("Подтвердите установку в системном окне.");
                    install();
                });
            } catch (Exception ignored) {
                runOnUiThread(() -> {
                    updating = false;
                    if (isFinishing() || isDestroyed()) return;
                    updateDialog.setDownloadInProgress(false);
                    setUpdateStatus("Не удалось скачать обновление. Проверьте интернет и попробуйте снова.");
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
            setUpdateStatus("Не удалось открыть установку Android. Попробуйте ещё раз.");
        }
    }

    private void message(String text) {
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) Toast.makeText(this, text, Toast.LENGTH_LONG).show();
        });
    }
}
