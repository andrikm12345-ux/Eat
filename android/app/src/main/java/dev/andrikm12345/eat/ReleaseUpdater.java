package dev.andrikm12345.eat;

import android.content.Context;
import android.content.pm.PackageInfo;
import org.json.JSONArray;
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
    private static final String REPOSITORY = "andrikm12345-ux/Eat";
    private static final String RELEASES = "https://api.github.com/repos/" + REPOSITORY + "/releases?per_page=25";
    private static final String DOWNLOADS = "https://github.com/" + REPOSITORY + "/releases/download/";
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
        HttpsURLConnection connection = connect(RELEASES);
        connection.setRequestProperty("Accept", "application/vnd.github+json");
        JSONArray releases;
        try (InputStream stream = connection.getInputStream();
             ByteArrayOutputStream data = new ByteArrayOutputStream()) {
            copy(stream, data, 1024 * 1024);
            releases = new JSONArray(new String(data.toByteArray(), StandardCharsets.UTF_8));
        } finally {
            connection.disconnect();
        }
        Release latest = null;
        for (int i = 0; i < releases.length(); i++) {
            JSONObject release = releases.getJSONObject(i);
            if (release.optBoolean("draft") || release.optBoolean("prerelease")) continue;
            String tag = release.optString("tag_name");
            if (!tag.startsWith("android-v")) continue;
            String version = tag.substring("android-v".length());
            int code = versionCode(version);
            if (code <= installed || (latest != null && code <= latest.code)) continue;
            JSONArray assets = release.getJSONArray("assets");
            for (int j = 0; j < assets.length(); j++) {
                JSONObject asset = assets.getJSONObject(j);
                String url = DOWNLOADS + tag + "/Eat.apk";
                String digest = asset.optString("digest");
                if (url.equals(asset.optString("browser_download_url"))
                        && digest.matches("sha256:[a-fA-F0-9]{64}")) {
                    latest = new Release(code, version, url, digest.substring(7).toLowerCase(Locale.ROOT));
                    break;
                }
            }
        }
        return latest;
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
            PackageInfo apk = context.getPackageManager().getPackageArchiveInfo(partial.getPath(), 0);
            if (apk == null || !context.getPackageName().equals(apk.packageName)
                    || apk.getLongVersionCode() != release.code) throw new IOException("Invalid package");
            if (!partial.renameTo(destination)) throw new IOException("Could not store update");
        } finally {
            connection.disconnect();
            partial.delete();
        }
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
