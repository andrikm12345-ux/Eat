package dev.andrikm12345.eat;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.HttpsURLConnection;

public final class FriendNotificationJob extends JobService {
    private static final ExecutorService THREADS = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean FOREGROUND_CHECK = new AtomicBoolean();
    private final ConcurrentHashMap<JobParameters, Future<?>> jobs = new ConcurrentHashMap<>();

    @Override public boolean onStartJob(JobParameters params) {
        jobs.put(params, THREADS.submit(() -> {
            boolean retry = false;
            try {
                poll(this);
            } catch (Exception error) {
                retry = !Thread.currentThread().isInterrupted();
            } finally {
                boolean reschedule = retry;
                getMainExecutor().execute(() -> {
                    if (jobs.remove(params) != null) jobFinished(params, reschedule);
                });
            }
        }));
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        Future<?> work = jobs.remove(params);
        if (work != null) work.cancel(true);
        return true;
    }

    static void refreshNow(Context context) {
        Context app = context.getApplicationContext();
        if (!AndroidNotifications.allowed(app) || !FOREGROUND_CHECK.compareAndSet(false, true)) return;
        THREADS.execute(() -> {
            try {
                poll(app);
            } catch (Exception ignored) {
                // A foreground socket signal or the scheduled check can retry.
            } finally {
                FOREGROUND_CHECK.set(false);
            }
        });
    }

    private static void poll(Context context) throws Exception {
        SharedPreferences prefs = AndroidNotifications.state(context);
        String login = prefs.getString("login", "");
        String token = prefs.getString("token", "");
        if (token.isEmpty() || !AndroidNotifications.allowed(context)) return;
        HttpsURLConnection http = (HttpsURLConnection) new URL(LocalWeb.ORIGIN + "/api/friends?notifications=1").openConnection();
        http.setInstanceFollowRedirects(false);
        http.setConnectTimeout(10000);
        http.setReadTimeout(10000);
        http.setRequestProperty("Authorization", "Bearer " + token);
        http.setRequestProperty("X-Account-Login", login);
        JSONArray events;
        try {
            int code = http.getResponseCode();
            if (code == 401 || code == 403 || code == 404) return;
            if (code != 200) throw new IOException("Notification HTTP " + code);
            try (InputStream stream = http.getInputStream(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[4096];
                int size;
                while ((size = stream.read(buffer)) != -1) {
                    if (bytes.size() + size > 8192) throw new IOException("Too many notification bytes");
                    bytes.write(buffer, 0, size);
                }
                events = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8)).getJSONArray("notifications");
            }
        } finally {
            http.disconnect();
        }
        if (Thread.currentThread().isInterrupted()) return;
        synchronized (AndroidNotifications.class) {
            if (!token.equals(prefs.getString("token", "")) || !AndroidNotifications.allowed(context)) return;
            Set<String> known = prefs.getStringSet("seen", null);
            Set<String> next = new HashSet<>();
            int invitations = 0;
            int shares = 0;
            String kind = "";
            for (int i = 0; i < events.length(); i++) {
                JSONObject item = events.getJSONObject(i);
                String id = item.getString("id");
                String type = item.getString("kind");
                next.add(id);
                if (known == null || known.contains(id)) continue;
                if ("invite".equals(type)) invitations++;
                else {
                    shares++;
                    kind = type;
                }
            }
            prefs.edit().putStringSet("seen", next).apply();
            if (invitations > 0) AndroidNotifications.friend(context, "invite", invitations);
            if (shares > 0) AndroidNotifications.friend(context, kind, shares);
        }
    }
}
