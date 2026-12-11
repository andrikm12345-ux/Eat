package dev.andrikm12345.eat;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.util.Locale;

import javax.net.ssl.HttpsURLConnection;

final class ReleaseUpdater {
    private static final String DOWNLOADS = "https://raw.githubusercontent.com/andrikm12345-ux/Eat/";
    private static final String MANIFEST = DOWNLOADS + "android-releases/latest-caloriq.json";
    private static final int MAX_APK_BYTES = 50 * 1024 * 1024;

    static final class Release {
        final int code;
        final String version;
        final String url;
        final String digest;

        Release(int code, String version, String url, String digest) {
            this.code = code;
            this.version = version;
            this.url = url;
            this.digest = digest;
        }
    }

    static int versionCode(String version) {
        if (!version.matches("[1-9][0-9]{0,2}\\.[0-9]{1,2}\\.[0-9]{1,2}")) return 0;
        String[] parts = version.split("\\.");
        return Integer.parseInt(parts[0]) * 10000 + Integer.parseInt(parts[1]) * 100
                + Integer.parseInt(parts[2]);
    }

    private static HttpsURLConnection connect(String url) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setRequestProperty("User-Agent", "Eat-Android");
        return connection;
    }

    static Release check(int installed) throws Exception {
        HttpsURLConnection connection = connect(MANIFEST);
        connection.setRequestProperty("Cache-Control", "no-cache");
        JSONObject manifest;
        try (InputStream stream = connection.getInputStream();
             ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            copy(stream, data, 4096);
            manifest = new JSONObject(new String(data.toByteArray(), StandardCharsets.UTF_8));
        } finally {
            connection.disconnect();
        }
        String version = manifest.getString("version");
        int code = versionCode(version);
        if (code == 0) throw new IOException("Invalid version");
        if (code <= installed) return null;
        String commit = manifest.getString("commit");
        String digest = manifest.getString("sha256");
        if (!commit.matches("[a-f0-9]{40}") || !digest.matches("[a-f0-9]{64}"))
            throw new IOException("Invalid release manifest");
        return new Release(code, version, DOWNLOADS + commit + "/CaloriQ.apk", digest);
    }

    static void download(Context context, Release release) throws Exception {
        File destination = new File(context.getCacheDir(), AppFiles.UPDATE);
        File partial = File.createTempFile("update-", ".apk", context.getCacheDir());
        HttpsURLConnection connection = connect(release.url);
        MessageDigest checksum = MessageDigest.getInstance("SHA-256");
        try {
            try (DigestInputStream stream = new DigestInputStream(connection.getInputStream(), checksum);
                 FileOutputStream output = new FileOutputStream(partial)) {
                copy(stream, output, MAX_APK_BYTES);
            }
            StringBuilder digest = new StringBuilder();
            for (byte value : checksum.digest()) digest.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            if (!release.digest.contentEquals(digest)) throw new IOException("Invalid checksum");
            PackageManager packages = context.getPackageManager();
            PackageInfo apk = packages.getPackageArchiveInfo(
                    partial.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (apk == null || !context.getPackageName().equals(apk.packageName)
                    || apk.getLongVersionCode() != release.code) throw new IOException("Invalid package");

            PackageInfo installed = packages.getPackageInfo(
                    context.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (!sameSigner(installed, apk)) throw new IOException("Invalid signing certificate");
            if (!partial.renameTo(destination)) throw new IOException("Could not store update");
        } finally {
            connection.disconnect();
            partial.delete();
        }
    }

    private static boolean sameSigner(PackageInfo installed, PackageInfo update) {
        if (installed.signingInfo == null || update.signingInfo == null) return false;
        Signature[] installedSigners = installed.signingInfo.getApkContentsSigners();
        Signature[] updateSigners = update.signingInfo.getApkContentsSigners();
        return installedSigners.length == 1 && updateSigners.length == 1
                && installedSigners[0].equals(updateSigners[0]);
    }

    private static void copy(InputStream input, java.io.OutputStream output, int maxBytes) throws IOException {
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            total += read;
            if (total > maxBytes) throw new IOException("File too large");
            output.write(buffer, 0, read);
        }
    }
}
