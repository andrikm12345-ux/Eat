package dev.andrikm12345.eat;

import android.app.Dialog;
import android.content.Context;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

final class RequiredUpdateDialog extends Dialog {
    private final TextView status;
    private final Button update;

    RequiredUpdateDialog(Context context, String version, Runnable startUpdate) {
        super(context);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        setCancelable(false);
        setCanceledOnTouchOutside(false);

        boolean dark = (context.getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int mainText = dark ? 0xfff2f6f2 : 0xff17231b;
        int secondaryText = dark ? 0xffc4d1c7 : 0xff4d5a52;
        int panelColor = dark ? 0xff291e1a : 0xfffffaf2;

        ScrollView scroll = new ScrollView(context);
        scroll.setBackground(rounded(panelColor, 28));
        scroll.setClipToOutline(true);
        scroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        LinearLayout panel = new LinearLayout(context);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(24), dp(26), dp(24), dp(22));
        scroll.addView(panel);

        TextView title = text("Доступно обновление", 22, mainText, true);
        title.setAccessibilityHeading(true);
        add(panel, title, 0);
        add(panel, text("Версия " + version, 14, secondaryText, true), 8);
        status = text("Обновите приложение, чтобы продолжить.", 16, secondaryText, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(panel, status, 16);

        update = new Button(context);
        update.setAllCaps(false);
        update.setText("Установить обновление");
        update.setTextSize(17);
        update.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        update.setTextColor(0xffffffff);
        update.setMinHeight(dp(52));
        update.setPadding(dp(14), dp(10), dp(14), dp(10));
        update.setStateListAnimator(null);
        update.setBackgroundTintList(null);
        GradientDrawable buttonFill = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR, new int[]{0xffa63220, 0xffba4b23});
        buttonFill.setCornerRadius(dp(28));
        update.setBackground(new RippleDrawable(
                ColorStateList.valueOf(0x2930160f), buttonFill,
                rounded(Color.WHITE, 28)));
        update.setOnClickListener(view -> startUpdate.run());
        add(panel, update, 22);
        setContentView(scroll);
    }

    @Override protected void onStart() {
        super.onStart();
        Window window = getWindow();
        if (window == null) return;
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
        window.setDimAmount(0.58f);
        int width = getContext().getResources().getDisplayMetrics().widthPixels;
        window.setLayout(Math.min(dp(380), width - dp(40)), WindowManager.LayoutParams.WRAP_CONTENT);
    }

    void setStatus(String value) { status.setText(value); }

    void setDownloadInProgress(boolean busy) {
        update.setEnabled(!busy);
        update.setAlpha(busy ? 0.62f : 1f);
    }

    private TextView text(String value, int size, int color, boolean emphasis) {
        TextView label = new TextView(getContext());
        label.setText(value);
        label.setTextSize(size);
        label.setTextColor(color);
        label.setGravity(Gravity.CENTER);
        if (emphasis) label.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return label;
    }

    private void add(LinearLayout panel, View view, int top) {
        LinearLayout.LayoutParams dimensions = new LinearLayout.LayoutParams(-1, -2);
        dimensions.topMargin = dp(top);
        panel.addView(view, dimensions);
    }

    private GradientDrawable rounded(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        return shape;
    }

    private int dp(int value) {
        return Math.round(value * getContext().getResources().getDisplayMetrics().density);
    }
}
