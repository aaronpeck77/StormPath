package com.stormpath.devicemotion

import android.Manifest
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.android.gms.location.ActivityRecognition
import org.json.JSONObject

@CapacitorPlugin(
    name = "StormpathDeviceMotion",
    permissions = [Permission(
        strings = [Manifest.permission.ACTIVITY_RECOGNITION],
        alias = StormpathDeviceMotionPlugin.ACTIVITY_ALIAS,
    )],
)
class StormpathDeviceMotionPlugin : Plugin() {
    companion object {
        const val ACTIVITY_ALIAS = "activityRecognition"
        private const val UPDATE_INTERVAL_MS = 10_000L
        private const val REQUEST_CODE = 7717
    }

    private var running = false

    @PluginMethod
    fun start(call: PluginCall) {
        if (needsRuntimePermission() && getPermissionState(ACTIVITY_ALIAS) != PermissionState.GRANTED) {
            requestPermissionForAlias(ACTIVITY_ALIAS, call, "completeStart")
        } else {
            startUpdates(call)
        }
    }

    @PermissionCallback
    private fun completeStart(call: PluginCall) {
        if (!needsRuntimePermission() || getPermissionState(ACTIVITY_ALIAS) == PermissionState.GRANTED) {
            startUpdates(call)
        } else {
            call.resolve(JSObject().put("ok", false))
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        if (!running) {
            call.resolve()
            return
        }
        val client = ActivityRecognition.getClient(context)
        client.removeActivityUpdates(activityUpdatesIntent())
            .addOnCompleteListener {
                running = false
                call.resolve()
            }
    }

    @PluginMethod
    fun getCurrent(call: PluginCall) {
        val confidence = ActivityRecognitionState.confidence
        call.resolve(
            JSObject()
                .put("activity", ActivityRecognitionState.activity)
                .put("confidence", confidence ?: JSONObject.NULL),
        )
    }

    override fun handleOnDestroy() {
        if (running) {
            try {
                ActivityRecognition.getClient(context).removeActivityUpdates(activityUpdatesIntent())
            } catch (_: Exception) {
            }
            running = false
        }
        super.handleOnDestroy()
    }

    private fun startUpdates(call: PluginCall) {
        if (running) {
            call.resolve(JSObject().put("ok", true))
            return
        }
        try {
            val client = ActivityRecognition.getClient(context)
            client.requestActivityUpdates(UPDATE_INTERVAL_MS, activityUpdatesIntent())
                .addOnSuccessListener {
                    running = true
                    call.resolve(JSObject().put("ok", true))
                }
                .addOnFailureListener {
                    running = false
                    call.resolve(JSObject().put("ok", false))
                }
        } catch (_: Exception) {
            call.resolve(JSObject().put("ok", false))
        }
    }

    private fun activityUpdatesIntent(): PendingIntent {
        val intent = Intent(context, ActivityRecognitionReceiver::class.java)
        return PendingIntent.getBroadcast(
            context,
            REQUEST_CODE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )
    }

    private fun needsRuntimePermission(): Boolean {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    }
}
