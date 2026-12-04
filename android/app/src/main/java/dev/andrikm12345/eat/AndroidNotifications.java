package dev.andrikm12345.eat;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;

final class AndroidNotifications {
    static final String REMINDER = "dev.andrikm12345.eat.WEIGH_REMINDER";
    static final String ROUTE = "notificationRoute";
    private static final String FRIENDS = "friends";
    private static final String WEIGH = "weigh";
    private static final int PERIODIC_JOB = 17;

    private AndroidNotifications() {}

    static SharedPreferences state(Context ctx) {
        return ctx.getSharedPreferences("notifications", Context.MODE_PRIVATE);
    }

    static boolean allowed(Context ctx) {
        if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        return ctx.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static void setup(Context ctx) {
        NotificationManager manager = ctx.getSystemService(NotificationManager.class);
        NotificationChannel friends = new NotificationChannel(FRIENDS, "События друзей", NotificationManager.IMPORTANCE_HIGH);
        NotificationChannel weigh = new NotificationChannel(WEIGH, "Напоминания о весе", NotificationManager.IMPORTANCE_HIGH);
        friends.enableVibration(true);
        weigh.enableVibration(true);
        manager.createNotificationChannel(friends);
        manager.createNotificationChannel(weigh);
    }

    static synchronized void sync(Context ctx, String login, String token, String time, String weighedToday) {
        SharedPreferences prefs = state(ctx);
        boolean changedAccount = !prefs.getString("login", "").equals(login);
        if (!changedAccount && prefs.getString("token", "").equals(token)
                && prefs.getString("weighTime", "").equals(time)
                && prefs.getString("weighed", "").equals(weighedToday)) return;
        if (changedAccount) {
            prefs.edit().remove("seen").remove("nextWeight").apply();
            ctx.getSystemService(NotificationManager.class).cancelAll();
        }
        prefs.edit().putString("login", login).putString("token", token)
                .putString("weighTime", time).putString("weighed", weighedToday).apply();
        reschedule(ctx);
    }

    static synchronized void reschedule(Context ctx) {
        JobScheduler scheduler = ctx.getSystemService(JobScheduler.class);
        if (allowed(ctx) && !state(ctx).getString("token", "").isEmpty()) {
            if (scheduler.getPendingJob(PERIODIC_JOB) == null) {
                scheduler.schedule(job(ctx, PERIODIC_JOB).setPeriodic(15 * 60 * 1000L).setPersisted(true).build());
            }
        } else {
            scheduler.cancel(PERIODIC_JOB);
        }
        scheduleWeight(ctx);
    }

    private static JobInfo.Builder job(Context ctx, int id) {
        return new JobInfo.Builder(id, new ComponentName(ctx, FriendNotificationJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
    }

    private static PendingIntent alarm(Context ctx) {
        return PendingIntent.getBroadcast(ctx, 19, new Intent(ctx, WeightReminder.class).setAction(REMINDER),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static synchronized void scheduleWeight(Context ctx) {
        SharedPreferences prefs = state(ctx);
        String time = prefs.getString("weighTime", "");
        AlarmManager alarms = ctx.getSystemService(AlarmManager.class);
        PendingIntent intent = alarm(ctx);
        if (!allowed(ctx) || prefs.getString("token", "").isEmpty() || !time.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]")) {
            alarms.cancel(intent);
            prefs.edit().remove("nextWeight").apply();
            return;
        }
        LocalDate today = LocalDate.now();
        ZoneId zone = ZoneId.systemDefault();
        LocalTime at = LocalTime.parse(time);
        ZonedDateTime target = today.atTime(at).atZone(zone);
        if (!target.isAfter(ZonedDateTime.now(zone)) || today.toString().equals(prefs.getString("weighed", ""))) {
            target = today.plusDays(1).atTime(at).atZone(zone);
        }
        long millis = target.toInstant().toEpochMilli();
        prefs.edit().putLong("nextWeight", millis).apply();
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, intent);
    }

    static synchronized void weigh(Context ctx) {
        SharedPreferences prefs = state(ctx);
        long planned = prefs.getLong("nextWeight", 0);
        long now = System.currentTimeMillis();
        if (planned > 0 && now >= planned) {
            String day = Instant.ofEpochMilli(planned).atZone(ZoneId.systemDefault()).toLocalDate().toString();
            if (day.equals(LocalDate.now().toString()) && !day.equals(prefs.getString("weighed", ""))) {
                show(ctx, WEIGH, "Пора записать вес", "/progress", 19);
            }
            scheduleWeight(ctx);
        }
    }

    static void friend(Context ctx, String kind, int count) {
        String title;
        switch (kind) {
            case "invite": title = "Новая заявка в друзья"; break;
            case "food": title = "Друг прислал продукт"; break;
            case "recipe": title = "Друг прислал рецепт"; break;
            case "template": title = "Друг прислал шаблон"; break;
            default: title = "Новые события от друзей"; break;
        }
        if (count > 1) title = "Новые события от друзей (" + count + ")";
        boolean invite = "invite".equals(kind);
        show(ctx, FRIENDS, title, invite ? "/friends?view=people" : "/friends?view=received", invite ? 20 : 21);
    }

    private static void show(Context ctx, String channel, String title, String route, int id) {
        if (!allowed(ctx)) return;
        setup(ctx);
        Intent open = new Intent(ctx, MainActivity.class).putExtra(ROUTE, route)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent click = PendingIntent.getActivity(ctx, id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        int icon = ctx.getResources().getIdentifier("ic_notification", "drawable", ctx.getPackageName());
        Notification notification = new Notification.Builder(ctx, channel)
                .setSmallIcon(icon)
                .setContentTitle(title)
                .setContentText("Нажмите, чтобы открыть")
                .setContentIntent(click)
                .setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .build();
        ctx.getSystemService(NotificationManager.class).notify(id, notification);
    }
}
