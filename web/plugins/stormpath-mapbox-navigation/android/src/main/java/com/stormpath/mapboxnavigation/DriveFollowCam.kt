package com.stormpath.mapboxnavigation

import kotlin.math.max
import kotlin.math.min

data class DriveFollowCameraSample(
    val lng: Double,
    val lat: Double,
    val bearing: Double,
    val pitch: Double,
    val zoom: Double,
)

/** Native Drive follow-cam — keep rules in sync with web/src/nav/nativeDriveFollowCam.ts. */
class DriveFollowCam {
    private var lastBearing: Double? = null

    private val pitch = 68.0
    private val defaultZoom = 16.6
    private val minZoom = 12.5
    private val maxZoom = 18.5
    private val highwayZoom = 15.35
    private val speedZoomStart = 11.0
    private val speedZoomEnd = 28.0
    private val travelMinSpeed = 1.8
    private val bearingAlpha = 0.35
    private val maxBearingStep = 9.0
    private val nearTurnBearingAlpha = 0.48
    private val nearTurnMaxBearingStep = 12.0

    fun reset() {
        lastBearing = null
    }

    fun next(
        lng: Double,
        lat: Double,
        headingDeg: Double?,
        speedMps: Double?,
        stepRemainingM: Double? = null,
    ): DriveFollowCameraSample {
        val heading = headingDeg?.takeIf { it >= 0 }
        val speed = speedMps ?: 0.0
        val moving = speedMps == null || speedMps >= travelMinSpeed
        val raw = when {
            heading != null && (moving || lastBearing == null) -> heading
            lastBearing != null -> lastBearing!!
            else -> heading ?: 0.0
        }
        val nearTurn = stepRemainingM != null &&
            stepRemainingM >= 0 &&
            stepRemainingM <= max(60.0, max(0.0, speed) * 3.0)
        val alpha = if (nearTurn) nearTurnBearingAlpha else bearingAlpha
        val maxStep = if (nearTurn) nearTurnMaxBearingStep else maxBearingStep
        val bearing = smoothBearing(lastBearing, raw, alpha, maxStep)
        lastBearing = bearing
        return DriveFollowCameraSample(
            lng = lng,
            lat = lat,
            bearing = bearing,
            pitch = pitch,
            zoom = zoomForSpeed(speedMps),
        )
    }

    private fun zoomForSpeed(speedMps: Double?): Double {
        val s = max(0.0, speedMps ?: 0.0)
        val raw = when {
            s <= speedZoomStart -> defaultZoom
            s >= speedZoomEnd -> highwayZoom
            else -> {
                val t = (s - speedZoomStart) / (speedZoomEnd - speedZoomStart)
                defaultZoom + (highwayZoom - defaultZoom) * t
            }
        }
        return clampZoom(raw)
    }

    private fun clampZoom(zoom: Double): Double {
        if (!zoom.isFinite() || zoom < minZoom) return defaultZoom
        return min(maxZoom, zoom)
    }

    private fun smoothBearing(previous: Double?, raw: Double, alpha: Double, maxStep: Double): Double {
        if (previous == null) return normalize(raw)
        var d = raw - previous
        while (d > 180) d -= 360
        while (d < -180) d += 360
        d = min(179.0, max(-179.0, d))
        var step = d * alpha
        step = min(maxStep, max(-maxStep, step))
        return normalize(previous + step)
    }

    private fun normalize(deg: Double): Double {
        var x = deg % 360.0
        if (x < 0) x += 360.0
        return x
    }
}
