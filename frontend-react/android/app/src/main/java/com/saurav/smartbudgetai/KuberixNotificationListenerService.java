package com.saurav.smartbudgetai;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

public class KuberixNotificationListenerService extends NotificationListenerService {
    private static final String TAG = "KuberixNotifListener";
    public static final String CHANNEL_ID = "kuberix_autotrack_confirm";
    public static final String ACTION_AUTO_TX_ADDED = "com.saurav.smartbudgetai.AUTO_TX_ADDED";

    // Single-threaded queue preserves arrival order so dual alerts (UPI + Bank) deduplicate cleanly
    private static final ExecutorService INGEST_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Pattern DIGIT_PATTERN = Pattern.compile(".*\\d.*");

    private static final Set<String> PAYMENT_PACKAGES = new HashSet<>(Arrays.asList(
            "com.phonepe.app",
            "com.google.android.apps.nbu.paisa.user",
            "net.one97.paytm",
            "in.org.npci.upiapp",
            "in.amazon.mShop.android.shopping",
            "com.dreamplug.androidapp",
            "money.super.payments",
            "com.slice",
            "com.freecharge.android",
            "com.mobikwik_new",
            "com.snapwork.hdfc",
            "com.hdfc.payzapp",
            "com.csam.icici.bank.imobile",
            "com.sbi.lotusintouch",
            "com.sbi.SBIFreedomPlus",
            "com.axis.mobile",
            "com.msf.kbank.mobile",
            "com.kotak811mobilebankingapp",
            "com.bankofbaroda.mconnect",
            "com.idfcfirstbank.optimus",
            "com.fedmobile",
            "money.jupiter",
            "com.epifi.paisa",
            "com.google.android.apps.messaging",
            "com.samsung.android.messaging",
            "com.android.mms",
            "com.oneplus.mms",
            "com.miui.mms",
            "com.microsoft.android.smsorganizer",
            "com.truecaller"
    ));

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName())) return;

        Notification notif = sbn.getNotification();
        if (notif == null) return;
        if ((notif.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;
        if ((notif.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

        if (!AutoTrackPrefs.isEnabled(this)) return;
        String token = AutoTrackPrefs.getToken(this);
        String apiBase = AutoTrackPrefs.getApiBaseUrl(this);
        if (token.isEmpty() || apiBase.isEmpty()) return;

        Bundle extras = notif.extras;
        if (extras == null) return;

        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
        CharSequence bigTextCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String shortText = textCs != null ? textCs.toString().trim() : "";
        String bigText = bigTextCs != null ? bigTextCs.toString().trim() : "";
        String body = bigText.length() >= shortText.length() && !bigText.isEmpty() ? bigText : shortText;

        if (body.isEmpty() && !title.isEmpty()) {
            body = title;
        }
        if (body.length() < 4) return;

        if (!looksLikeTransactionNotification(pkg, title, body)) {
            return;
        }

        final String finalPkg = pkg;
        final String finalAppName = resolveAppName(pkg);
        final String finalTitle = title;
        final String finalBody = body;
        final long postTime = sbn.getPostTime();
        final String notifKey = sbn.getKey();

        INGEST_EXECUTOR.submit(() -> postToBackend(apiBase, token, finalPkg, finalAppName, finalTitle, finalBody, postTime, notifKey));
    }

    private boolean looksLikeTransactionNotification(String pkg, String title, String body) {
        String combined = (title + " " + body).toLowerCase(Locale.ROOT);
        if (!DIGIT_PATTERN.matcher(combined).matches()) {
            return false;
        }

        boolean hasFinancialVerbOrCurrency =
                combined.contains("₹")
                || combined.contains("inr")
                || combined.contains("rs.")
                || combined.contains("rs ")
                || combined.contains("credited")
                || combined.contains("debited")
                || combined.contains("paid")
                || combined.contains("sent you")
                || combined.contains("received")
                || combined.contains("upi")
                || combined.contains("a/c")
                || combined.contains("acct");

        if (!hasFinancialVerbOrCurrency) {
            return false;
        }

        if (PAYMENT_PACKAGES.contains(pkg)) {
            return true;
        }

        // Also allow unrecognized bank / wallet apps if package or content strongly signals a bank/UPI transaction
        String pkgLower = pkg.toLowerCase(Locale.ROOT);
        return pkgLower.contains("bank")
                || pkgLower.contains("upi")
                || pkgLower.contains("pay")
                || pkgLower.contains("sms")
                || pkgLower.contains("messaging")
                || combined.contains("debited")
                || combined.contains("credited")
                || combined.contains("upi");
    }

    private String resolveAppName(String pkg) {
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            if (label != null && label.length() > 0) {
                return label.toString();
            }
        } catch (Exception ignored) {}
        return "";
    }

    private void postToBackend(
            String apiBase,
            String token,
            String pkg,
            String appName,
            String title,
            String body,
            long postTime,
            String notifKey
    ) {
        HttpURLConnection conn = null;
        try {
            if (!AutoTrackPrefs.isTrustedApiBaseUrl(this, apiBase)) {
                Log.w(TAG, "Refusing to send Auto-Track token to untrusted server origin");
                return;
            }
            URL url = new URL(apiBase + "/api/notifications/ingest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(15000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Authorization", "Bearer " + token);

            JSONObject payload = new JSONObject();
            payload.put("package_name", pkg);
            payload.put("app_name", appName);
            payload.put("title", title);
            payload.put("text", body);
            payload.put("timestamp_ms", postTime);
            if (notifKey != null) {
                payload.put("notification_key", notifKey);
            }

            byte[] out = payload.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(out);
            }

            int code = conn.getResponseCode();
            InputStream stream = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
            if (stream == null) return;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }

            if (code >= 200 && code < 300) {
                JSONObject res = new JSONObject(sb.toString());
                String status = res.optString("status", "");
                if ("created".equals(status)) {
                    String notifTitle = res.optString("notification_title", "Transaction Auto-Added");
                    String notifBody = res.optString("notification_body", "Added to Kuberix.");
                    showConfirmationNotification(notifTitle, notifBody);
                    notifyOpenApp(notifTitle, notifBody, res.optJSONObject("transaction"));
                }
            } else if (code == 401) {
                AutoTrackPrefs.clearToken(this);
                showConfirmationNotification(
                        "Kuberix Auto-Track Paused",
                        "Your session expired. Open Kuberix and sign in once to resume auto-tracking."
                );
            }
        } catch (Exception e) {
            Log.w(TAG, "Auto-track ingest skipped: " + e.getMessage());
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Kuberix Auto-Track Alerts",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Confirms transactions automatically recorded from UPI & bank alerts.");
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void showConfirmationNotification(String title, String body) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return;
            }
        }
        ensureChannel();
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);

        NotificationManagerCompat.from(this).notify((int) (System.currentTimeMillis() & 0x7FFFFFFF), builder.build());
    }

    private void notifyOpenApp(String title, String body, JSONObject tx) {
        Intent intent = new Intent(ACTION_AUTO_TX_ADDED);
        intent.setPackage(getPackageName());
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        if (tx != null) {
            intent.putExtra("amount", tx.optDouble("amount", 0.0));
            intent.putExtra("type", tx.optString("type", "expense"));
        }
        sendBroadcast(intent);
    }
}
