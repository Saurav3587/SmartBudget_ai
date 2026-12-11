package com.saurav.smartbudgetai;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import java.util.Locale;

public final class AutoTrackPrefs {
    private static final String PREFS_NAME = "kuberix_autotrack_prefs";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TOKEN = "jwt_token";
    private static final String KEY_API_BASE = "api_base_url";
    private static final String DEFAULT_TRUSTED_HOST = "smartbudget-ai-c8sf.onrender.com";

    private AutoTrackPrefs() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static boolean isTrustedApiBaseUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if (host.isEmpty()) return false;
            if ("https".equals(scheme)) {
                return DEFAULT_TRUSTED_HOST.equals(host) || host.endsWith(".kuberix.app");
            }
            if ("http".equals(scheme)) {
                return "10.0.2.2".equals(host) || "127.0.0.1".equals(host) || "localhost".equals(host);
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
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
            if (normalized.isEmpty()) {
                ed.remove(KEY_API_BASE);
            } else if (isTrustedApiBaseUrl(normalized)) {
                ed.putString(KEY_API_BASE, normalized);
            }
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
        String stored = prefs(ctx).getString(KEY_API_BASE, "");
        return isTrustedApiBaseUrl(stored) ? stored : "";
    }
}
