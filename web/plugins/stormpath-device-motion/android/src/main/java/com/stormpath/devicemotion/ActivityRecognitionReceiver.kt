package com.stormpath.devicemotion

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.google.android.gms.location.ActivityRecognitionResult
import com.google.android.gms.location.DetectedActivity

internal object ActivityRecognitionState {
    @Volatile
    var activity: String = "unknown"

    @Volatile
    var confidence: Double? = null
}

class ActivityRecognitionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!ActivityRecognitionResult.hasResult(intent)) return
        val result = ActivityRecognitionResult.extractResult(intent) ?: return
        val activity = result.mostProbableActivity
        ActivityRecognitionState.activity = mapActivity(activity.type)
        ActivityRecognitionState.confidence = activity.confidence.coerceIn(0, 100) / 100.0
    }

    private fun mapActivity(type: Int): String {
        return when (type) {
            DetectedActivity.IN_VEHICLE -> "automotive"
            DetectedActivity.ON_BICYCLE -> "cycling"
            DetectedActivity.ON_FOOT,
            DetectedActivity.WALKING,
            DetectedActivity.RUNNING,
            -> "on_foot"
            DetectedActivity.STILL -> "still"
            else -> "unknown"
        }
    }
}
