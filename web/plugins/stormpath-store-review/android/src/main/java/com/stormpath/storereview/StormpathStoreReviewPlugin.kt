package com.stormpath.storereview

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.play.core.review.ReviewManagerFactory

@CapacitorPlugin(name = "StormpathStoreReview")
class StormpathStoreReviewPlugin : Plugin() {
    @PluginMethod
    fun requestReview(call: PluginCall) {
        val hostActivity = activity
        if (hostActivity == null) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        try {
            val manager = ReviewManagerFactory.create(hostActivity)
            manager.requestReviewFlow().addOnCompleteListener { request ->
                if (!request.isSuccessful) {
                    call.resolve(JSObject().put("ok", false))
                    return@addOnCompleteListener
                }
                manager.launchReviewFlow(hostActivity, request.result).addOnCompleteListener { launch ->
                    call.resolve(JSObject().put("ok", launch.isSuccessful))
                }
            }
        } catch (_: Exception) {
            call.resolve(JSObject().put("ok", false))
        }
    }
}
