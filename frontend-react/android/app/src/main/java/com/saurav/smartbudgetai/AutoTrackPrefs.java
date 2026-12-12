package com.saurav.smartbudgetai;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Auto-Track config storage.
 *
 * The access token is encrypted with an AES-256-GCM key held in the Android
 * Keystore (hardware-backed where available) before it touches
 * SharedPreferences — never stored in plaintext. Legacy plaintext values from
 * older builds are migrated (re-encrypted) on first read and overwritten.
 * If the Keystore key is invalidated (e.g. lock-screen reset), the token is
 * dropped and the user simply signs in again.
 *
 * isTrustedApiBaseUrl MUST stay in lock-step with isAllowedCustomServerUrl in
 * src/services/autoTrack.ts: origin only (no userinfo/path/query/fragment),
 * https only on the default port for trusted hosts, http only for local dev
 * hosts (dev port allowed).
 */
public final class AutoTrackPrefs {
    private static final String PREFS_NAME = "kuberix_autotrack_prefs";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_TOKEN = "jwt_token";
    private static final String KEY_TOKEN_EXPIRES_AT = "token_expires_at_ms";
    private static final String KEY_API_BASE = "api_base_url";
    private static final String DEFAULT_TRUSTED_HOST = "smartbudget-ai-c8sf.onrender.com";
    private static final String KEYSTORE_ALIAS = "kuberix_autotrack_token_key";
    private static final String ENC_PREFIX = "enc:v1:";
    private static final int GCM_TAG_BITS = 128;

    private AutoTrackPrefs() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static boolean isDebuggableApp(Context ctx) {
        if (ctx == null) return false;
        return (ctx.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    public static boolean isTrustedApiBaseUrl(String rawUrl) {
        return isTrustedApiBaseUrlInternal(rawUrl, false);
    }

    public static boolean isTrustedApiBaseUrl(Context ctx, String rawUrl) {
        return isTrustedApiBaseUrlInternal(rawUrl, isDebuggableApp(ctx));
    }

    private static boolean isTrustedApiBaseUrlInternal(String rawUrl, boolean allowDebugHttp) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            return false;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if (host.isEmpty() || host.endsWith(".")) return false;
            if (uri.getUserInfo() != null) return false;
            String path = uri.getPath();
            if (path != null && !path.isEmpty() && !"/".equals(path)) return false;
            if (uri.getQuery() != null || uri.getFragment() != null) return false;
            int port = uri.getPort();
            if ("https".equals(scheme)) {
                if (port != -1 && port != 443) return false;
                return DEFAULT_TRUSTED_HOST.equals(host)
                        || "kuberix.app".equals(host)
                        || host.endsWith(".kuberix.app");
            }
            if (allowDebugHttp && "http".equals(scheme)) {
                return "10.0.2.2".equals(host) || "127.0.0.1".equals(host) || "localhost".equals(host);
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    // ---- Keystore AES-GCM token encryption ----

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEYSTORE_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) keyStore.getEntry(KEYSTORE_ALIAS, null)).getSecretKey();
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    private static String encryptToken(String plaintext) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] iv = cipher.getIV();
            byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            return ENC_PREFIX
                    + Base64.encodeToString(iv, Base64.NO_WRAP)
                    + ":"
                    + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
        } catch (Exception e) {
            return null; // caller must not fall back to plaintext
        }
    }

    private static String decryptToken(String stored) {
        try {
            String[] parts = stored.substring(ENC_PREFIX.length()).split(":", 2);
            if (parts.length != 2) return "";
            byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
            byte[] ciphertext = Base64.decode(parts[1], Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return "";
        }
    }

    public static void saveConfig(Context ctx, boolean enabled, String token, String apiBaseUrl) {
        saveConfig(ctx, enabled, token, apiBaseUrl, 0L);
    }

    public static void saveConfig(Context ctx, boolean enabled, String token, String apiBaseUrl, long expiresAtMs) {
        SharedPreferences.Editor ed = prefs(ctx).edit();
        ed.putBoolean(KEY_ENABLED, enabled);

        String normalized = apiBaseUrl != null ? apiBaseUrl.trim() : null;
        if (normalized != null) {
            while (normalized.endsWith("/")) {
                normalized = normalized.substring(0, normalized.length() - 1);
            }
        }
        boolean baseTrusted = normalized != null && isTrustedApiBaseUrl(ctx, normalized);
        if (normalized != null) {
            if (normalized.isEmpty()) {
                ed.remove(KEY_API_BASE);
            } else if (baseTrusted) {
                ed.putString(KEY_API_BASE, normalized);
            } else {
                // Untrusted origin: clear stored base AND any token bound to it.
                ed.remove(KEY_API_BASE);
                ed.remove(KEY_TOKEN);
                ed.remove(KEY_TOKEN_EXPIRES_AT);
                ed.apply();
                return;
            }
        }

        if (token != null) {
            String trimmed = token.trim();
            if (trimmed.isEmpty()) {
                ed.remove(KEY_TOKEN);
                ed.remove(KEY_TOKEN_EXPIRES_AT);
            } else {
                String encrypted = encryptToken(trimmed);
                if (encrypted != null) {
                    ed.putString(KEY_TOKEN, encrypted);
                    if (expiresAtMs > 0L) {
                        ed.putLong(KEY_TOKEN_EXPIRES_AT, expiresAtMs);
                    } else {
                        ed.remove(KEY_TOKEN_EXPIRES_AT);
                    }
                } else {
                    ed.remove(KEY_TOKEN); // never persist plaintext
                    ed.remove(KEY_TOKEN_EXPIRES_AT);
                }
            }
        }
        ed.apply();
    }

    public static void clearToken(Context ctx) {
        prefs(ctx).edit().remove(KEY_TOKEN).remove(KEY_TOKEN_EXPIRES_AT).apply();
    }

    public static long getTokenExpiresAtMs(Context ctx) {
        return prefs(ctx).getLong(KEY_TOKEN_EXPIRES_AT, 0L);
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, true);
    }

    public static String getToken(Context ctx) {
        String stored = prefs(ctx).getString(KEY_TOKEN, "");
        if (stored == null || stored.isEmpty()) return "";
        if (stored.startsWith(ENC_PREFIX)) {
            String decrypted = decryptToken(stored);
            if (decrypted.isEmpty()) clearToken(ctx); // key invalidated/corrupt
            return decrypted;
        }
        // Legacy plaintext from an older build: migrate to encrypted storage.
        String encrypted = encryptToken(stored);
        if (encrypted != null) {
            prefs(ctx).edit().putString(KEY_TOKEN, encrypted).apply();
            return stored;
        }
        clearToken(ctx);
        return "";
    }

    public static String getApiBaseUrl(Context ctx) {
        String stored = prefs(ctx).getString(KEY_API_BASE, "");
        if (stored == null || stored.isEmpty()) return "";
        if (isTrustedApiBaseUrl(ctx, stored)) return stored;
        // Stored origin no longer trusted: clear it and its token.
        prefs(ctx).edit().remove(KEY_API_BASE).remove(KEY_TOKEN).remove(KEY_TOKEN_EXPIRES_AT).apply();
        return "";
    }
}
