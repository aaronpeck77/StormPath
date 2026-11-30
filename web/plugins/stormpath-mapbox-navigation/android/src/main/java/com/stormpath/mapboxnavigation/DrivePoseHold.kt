package com.stormpath.mapboxnavigation

import android.location.Location

data class DrivePoseSample(
    val lng: Double,
    val lat: Double,
    val alongM: Double,
    val headingDeg: Double?,
    val speedMps: Double?,
)

/** Last-good Drive pose — keep rules in sync with web/src/nav/nativeDrivePoseHold.ts. */
class DrivePoseHold {
    private var last: DrivePoseSample? = null
    private var lastAtMs: Long? = null

    private val maxLeapMeters = 85.0
    private val maxLeapWindowMs = 800L

    fun reset() {
        last = null
        lastAtMs = null
    }

    fun accept(next: DrivePoseSample, nowMs: Long = System.currentTimeMillis()): Pair<DrivePoseSample, Boolean> {
        if (!next.lng.isFinite() || !next.lat.isFinite() || next.lat < -90 || next.lat > 90 || next.lng < -180 || next.lng > 180) {
            last?.let { return it to true }
            return next to false
        }
        val previous = last
        val previousAt = lastAtMs
        if (previous == null || previousAt == null) {
            last = next
            lastAtMs = nowMs
            return next to false
        }
        val dt = nowMs - previousAt
        val out = FloatArray(1)
        Location.distanceBetween(previous.lat, previous.lng, next.lat, next.lng, out)
        val jump = out[0].toDouble()
        if (dt >= 0 && dt < maxLeapWindowMs && jump > maxLeapMeters) {
            return previous to true
        }
        last = next
        lastAtMs = nowMs
        return next to false
    }
}
