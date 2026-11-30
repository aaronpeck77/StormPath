package com.stormpath.mapboxnavigation

import com.mapbox.navigation.base.trip.model.eh.EHorizonEdge
import com.mapbox.navigation.base.trip.model.eh.EHorizonEdgeMetadata
import com.mapbox.navigation.base.trip.model.eh.EHorizonPosition
import com.mapbox.navigation.base.trip.model.roadobject.RoadObjectType
import com.mapbox.navigation.base.trip.model.roadobject.distanceinfo.RoadObjectDistanceInfo
import com.mapbox.navigation.base.trip.model.roadobject.incident.Incident
import com.mapbox.navigation.base.trip.model.roadobject.incident.IncidentInfo
import com.mapbox.navigation.base.trip.model.roadobject.incident.IncidentType
import com.mapbox.navigation.core.trip.session.eh.GraphAccessor
import com.mapbox.navigation.core.trip.session.eh.RoadObjectsStore
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

data class HorizonHazardRow(
    val kind: String,
    val text: String,
    val distanceM: Double,
)

data class HorizonSnapshot(
    val limitMph: Double?,
    val hazards: List<HorizonHazardRow>,
)

/** Posted-limit and incident look-ahead from Mapbox Electronic Horizon. */
object HorizonAhead {
    const val horizonLengthM = 10_000.0
    private const val MPS_TO_MPH = 2.2369362921

    fun snapshot(
        position: EHorizonPosition,
        distances: List<RoadObjectDistanceInfo>,
        graphAccessor: GraphAccessor,
        roadObjectsStore: RoadObjectsStore,
    ): HorizonSnapshot {
        return HorizonSnapshot(
            limitMph = limitMph(position, graphAccessor),
            hazards = hazards(distances, roadObjectsStore),
        )
    }

    private fun limitMph(position: EHorizonPosition, graphAccessor: GraphAccessor): Double? {
        val startEdge = try {
            position.eHorizon.current(position)
        } catch (_: Exception) {
            position.eHorizon.start
        }
        val startMeta = graphAccessor.getEdgeMetadata(startEdge.id)
        mph(startMeta)?.let { return it }
        val startNames = roadNames(startMeta)
        if (startNames.isEmpty()) return null

        var edge = startEdge
        var walked = remainingLength(startMeta, position.eHorizonGraphPosition.percentAlong)
        var steps = 0
        while (steps < 8 && walked <= 300.0) {
            steps += 1
            val next = nextEdge(edge) ?: return null
            val meta = graphAccessor.getEdgeMetadata(next.id)
            val names = roadNames(meta)
            if (names.isEmpty() || names.intersect(startNames).isEmpty()) return null
            mph(meta)?.let { return it }
            walked += meta?.length ?: 0.0
            edge = next
        }
        return null
    }

    /** Android EH reports m/s. Unlimited/implausible values stay blank. */
    private fun mph(meta: EHorizonEdgeMetadata?): Double? {
        val limit = meta?.speedLimit ?: return null
        val mph = limit * MPS_TO_MPH
        if (!mph.isFinite() || mph < 10.0 || mph > 95.0) return null
        return mph.roundToInt().toDouble()
    }

    private fun roadNames(meta: EHorizonEdgeMetadata?): Set<String> {
        if (meta == null) return emptySet()
        return meta.names.map { it.text.lowercase() }.filter { it.isNotEmpty() }.toSet()
    }

    private fun remainingLength(meta: EHorizonEdgeMetadata?, fraction: Double): Double {
        val length = meta?.length ?: 0.0
        val traveled = length * min(1.0, max(0.0, fraction))
        return max(0.0, length - traveled)
    }

    private fun nextEdge(edge: EHorizonEdge): EHorizonEdge? {
        val mpp = edge.out.filter { it.level.toInt() == 0 }
        val pool = if (mpp.isNotEmpty()) mpp else edge.out
        return pool.maxByOrNull { it.probability }
    }

    private fun hazards(
        distances: List<RoadObjectDistanceInfo>,
        roadObjectsStore: RoadObjectsStore,
    ): List<HorizonHazardRow> {
        val rows = mutableListOf<HorizonHazardRow>()
        val seen = mutableSetOf<String>()
        for (item in distances) {
            if (item.roadObjectType != RoadObjectType.INCIDENT) continue
            if (!seen.add(item.roadObjectId)) continue
            val meters = item.distanceToStart ?: continue
            if (meters < 0 || meters > horizonLengthM) continue
            val incident = roadObjectsStore.getRoadObject(item.roadObjectId) as? Incident ?: continue
            val label = hazardLabel(incident.info) ?: continue
            rows.add(HorizonHazardRow(label.first, label.second, max(0.0, meters)))
        }
        rows.sortBy { it.distanceM }
        return rows.take(4)
    }

    private fun hazardLabel(info: IncidentInfo?): Pair<String, String>? {
        if (info == null) return null
        val (key, title) = when (info.type) {
            IncidentType.CONSTRUCTION -> "construction" to "Construction"
            IncidentType.LANE_RESTRICTION -> "lane_restriction" to "Lane closed"
            IncidentType.ROAD_CLOSURE -> "road_closure" to "Road closed"
            IncidentType.ACCIDENT -> "accident" to "Crash"
            IncidentType.CONGESTION -> "congestion" to "Congestion"
            IncidentType.ROAD_HAZARD -> "road_hazard" to "Road hazard"
            IncidentType.DISABLED_VEHICLE -> "disabled_vehicle" to "Stopped vehicle"
            IncidentType.WEATHER -> "weather" to "Weather on the road"
            IncidentType.PLANNED_EVENT -> "planned_event" to "Planned road work"
            else -> return null
        }
        return key to line(title, info)
    }

    private fun line(title: String, info: IncidentInfo): String {
        var text = title
        if (info.isClosed && info.type != IncidentType.ROAD_CLOSURE) {
            text += ", road closed"
        }
        val detail = (info.description ?: info.longDescription ?: "")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (detail.isEmpty() || detail.equals(title, ignoreCase = true)) return text
        val clipped = if (detail.length > 72) detail.substring(0, 69) + "…" else detail
        return "$text: $clipped"
    }
}
