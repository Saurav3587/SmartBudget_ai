package com.saurav.smartbudgetai;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
        name = "KuberixAutoTrack",
        permissions = {
                @Permission(
                        strings = { Manifest.permission.POST_NOTIFICATIONS },
                        alias = "postNotifications"
                )
        }
)
public class KuberixAutoTrackPlugin extends Plugin {
    private BroadcastReceiver txReceiver;

    @Override
    public void load() {
        txReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                JSObject payload = new JSObject();
                payload.put("title", intent.getStringExtra("title"));
                payload.put("body", intent.getStringExtra("body"));
                payload.put("amount", intent.getDoubleExtra("amount", 0.0));
                payload.put("type", intent.getStringExtra("type"));
                notifyListeners("transactionAutoAdded", payload);
            }
        };
        IntentFilter filter = new IntentFilter(KuberixNotificationListenerService.ACTION_AUTO_TX_ADDED);
        ContextCompat.registerReceiver(getContext(), txReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        if (txReceiver != null) {
            try {
                getContext().unregisterReceiver(txReceiver);
            } catch (Exception ignored) {}
            txReceiver = null;
        }
        super.handleOnDestroy();
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        String token = call.getString("token", "");
        String apiBaseUrl = call.getString("apiBaseUrl", "");
        Double expObj = call.getDouble("expiresAtMs");
        long expiresAtMs = expObj != null ? expObj.longValue() : 0L;
        AutoTrackPrefs.saveConfig(getContext(), enabled, token, apiBaseUrl, expiresAtMs);
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void clearConfig(PluginCall call) {
        AutoTrackPrefs.clearToken(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void requestPostNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        if (getPermissionState("postNotifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
        } else {
            requestPermissionForAlias("postNotifications", call, "postNotificationsCallback");
        }
    }

    @PermissionCallback
    private void postNotificationsCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("postNotifications") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    private boolean isNotificationAccessGranted() {
        String enabledListeners = Settings.Secure.getString(
                getContext().getContentResolver(),
                "enabled_notification_listeners"
        );
        if (enabledListeners == null || enabledListeners.isEmpty()) {
            return false;
        }
        ComponentName target = new ComponentName(getContext(), KuberixNotificationListenerService.class);
        return enabledListeners.contains(target.flattenToString())
                || enabledListeners.contains(target.flattenToShortString());
    }

    private boolean isPostNotificationsGranted() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }

    private JSObject buildStatusObject() {
        JSObject status = new JSObject();
        status.put("isAndroid", true);
        status.put("enabled", AutoTrackPrefs.isEnabled(getContext()));
        status.put("hasToken", !AutoTrackPrefs.getToken(getContext()).isEmpty());
        status.put("tokenExpiresAtMs", AutoTrackPrefs.getTokenExpiresAtMs(getContext()));
        status.put("apiBaseUrl", AutoTrackPrefs.getApiBaseUrl(getContext()));
        status.put("notificationAccessGranted", isNotificationAccessGranted());
        status.put("postNotificationsGranted", isPostNotificationsGranted());
        return status;
    }
}
