package com.saurav.smartbudgetai;

import android.content.Context;
import android.content.SharedPreferences;

public final class AutoTrackPrefs {
    private static final String PREFS_NAME = "kuberix_autotrack_prefs";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TOKEN = "jwt_token";
    private static final String KEY_API_BASE = "api_base_url";

    private AutoTrackPrefs() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void saveConfig(Context ctx, boolean enabled, String token, String apiBaseUrl) {
        SharedPreferences.Editor ed = prefs(ctx).edit();
        ed.putBoolean(KEY_ENABLED, enabled);
        if (token != null) {
            ed.putString(KEY_TOKEN, token.trim());
        }
        if (apiBaseUrl != null) {
            String normalized = apiBaseUrl.trim();
            while (normalized.endsWith("/")) {
                normalized = normalized.substring(0, normalized.length() - 1);
            }
            ed.putString(KEY_API_BASE, normalized);
        }
        ed.apply();
    }

    public static void clearToken(Context ctx) {
        prefs(ctx).edit().remove(KEY_TOKEN).apply();
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, true);
    }

    public static String getToken(Context ctx) {
        return prefs(ctx).getString(KEY_TOKEN, "");
    }

    public static String getApiBaseUrl(Context ctx) {
        return prefs(ctx).getString(KEY_API_BASE, "");
    }
}
