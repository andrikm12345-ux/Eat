package dev.andrikm12345.eat;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class WeightReminder extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (AndroidNotifications.REMINDER.equals(intent.getAction())) AndroidNotifications.weigh(context);
        else AndroidNotifications.reschedule(context);
    }
}
