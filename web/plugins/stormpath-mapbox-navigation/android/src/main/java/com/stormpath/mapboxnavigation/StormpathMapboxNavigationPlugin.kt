package com.stormpath.mapboxnavigation

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.mapbox.api.directions.v5.DirectionsCriteria
import com.mapbox.api.directions.v5.models.RouteOptions
import com.mapbox.common.MapboxOptions
import com.mapbox.geojson.Point
import com.mapbox.navigation.base.ExperimentalMapboxNavigationAPI
import com.mapbox.navigation.base.ExperimentalPreviewMapboxNavigationAPI
import com.mapbox.navigation.base.extensions.applyDefaultNavigationOptions
import com.mapbox.navigation.base.options.EHorizonOptions
import com.mapbox.navigation.base.options.NavigationOptions
import com.mapbox.navigation.base.options.RerouteOptions
import com.mapbox.navigation.base.route.NavigationRoute
import com.mapbox.navigation.base.route.NavigationRouterCallback
import com.mapbox.navigation.base.route.RouterFailure
import com.mapbox.navigation.base.route.RouterOrigin
import com.mapbox.navigation.base.trip.model.RouteProgress
import com.mapbox.navigation.base.trip.model.RouteProgressState
import com.mapbox.navigation.base.trip.model.eh.EHorizonPosition
import com.mapbox.navigation.base.trip.model.roadobject.RoadObjectEnterExitInfo
import com.mapbox.navigation.base.trip.model.roadobject.RoadObjectPassInfo
import com.mapbox.navigation.base.trip.model.roadobject.distanceinfo.RoadObjectDistanceInfo
import com.mapbox.navigation.base.utils.DecodeUtils.completeGeometryToPoints
import com.mapbox.navigation.core.MapboxNavigation
import com.mapbox.navigation.core.MapboxNavigationProvider
import com.mapbox.navigation.core.directions.session.RoutesObserver
import com.mapbox.navigation.core.directions.session.RoutesUpdatedResult
import com.mapbox.navigation.core.replay.route.ReplayRouteSession
import com.mapbox.navigation.core.reroute.RerouteOptionsAdapter
import com.mapbox.navigation.core.trip.session.LocationMatcherResult
import com.mapbox.navigation.core.trip.session.LocationObserver
import com.mapbox.navigation.core.trip.session.RouteProgressObserver
import com.mapbox.navigation.core.trip.session.eh.EHorizonObserver
import com.mapbox.navigation.voice.api.MapboxAudioGuidance
import org.json.JSONObject
import kotlin.math.max

@OptIn(ExperimentalMapboxNavigationAPI::class, ExperimentalPreviewMapboxNavigationAPI::class)
@CapacitorPlugin(name = "StormpathMapboxNavigation")
class StormpathMapboxNavigationPlugin : Plugin() {
    private data class IncomingWaypoint(
        val point: Point,
        val separatesLegs: Boolean,
        val headingDeg: Double?,
    )

    private val mainHandler = Handler(Looper.getMainLooper())
    private val stateLock = Any()

    private var navigation: MapboxNavigation? = null
    private var observersBound = false
    private var sessionActive = false
    private var didEmitArrival = false
    private var preparedRoutes: List<NavigationRoute>? = null
    private var activeRoutes: List<NavigationRoute>? = null
    private var preparedRouteKey = ""
    private var lastEmittedRouteGeometryKey: String? = null
    private var generation = 0
    private var sessionPreferBackroads = false
    private var sessionLanguage = "en"
    private var voiceEnabled = false
    private var audioGuidance: MapboxAudioGuidance? = null
    private var audioGuidanceNavigation: MapboxNavigation? = null
    private var replayRouteSession: ReplayRouteSession? = null
    private var replayRouteSessionNavigation: MapboxNavigation? = null
    private var notificationPermissionRequested = false

    private var latestEnhancedLocation: com.mapbox.common.location.Location? = null
    private var horizonSnapshot = HorizonSnapshot(null, emptyList())
    private var horizonReady = false
    private val poseHold = DrivePoseHold()
    private val followCam = DriveFollowCam()

    private val locationObserver = object : LocationObserver {
        override fun onNewRawLocation(rawLocation: com.mapbox.common.location.Location) = Unit

        override fun onNewLocationMatcherResult(locationMatcherResult: LocationMatcherResult) {
            latestEnhancedLocation = locationMatcherResult.enhancedLocation
        }
    }

    private val routeProgressObserver = RouteProgressObserver { routeProgress ->
        emitProgress(routeProgress)
    }

    private val routesObserver = RoutesObserver { result ->
        onRoutesChanged(result)
    }

    private val eHorizonObserver = object : EHorizonObserver {
        override fun onPositionUpdated(
            position: EHorizonPosition,
            distances: List<RoadObjectDistanceInfo>,
        ) {
            val nav = navigation ?: return
            if (!sessionActive) return
            try {
                horizonSnapshot = HorizonAhead.snapshot(
                    position,
                    distances,
                    nav.graphAccessor,
                    nav.roadObjectsStore,
                )
                horizonReady = true
            } catch (_: Exception) {
                // EH metadata is best-effort; guidance must not fail because a limit is missing.
            }
        }

        override fun onRoadObjectEnter(objectEnterExitInfo: RoadObjectEnterExitInfo) = Unit
        override fun onRoadObjectExit(objectEnterExitInfo: RoadObjectEnterExitInfo) = Unit
        override fun onRoadObjectPassed(objectPassInfo: RoadObjectPassInfo) = Unit
        override fun onRoadObjectAdded(roadObjectId: String) = Unit
        override fun onRoadObjectUpdated(roadObjectId: String) = Unit
        override fun onRoadObjectRemoved(roadObjectId: String) = Unit
    }

    private val rerouteOptionsAdapter = object : RerouteOptionsAdapter {
        override fun onRouteOptions(routeOptions: RouteOptions): RouteOptions {
            return forwardOnlyRerouteOptions(routeOptions)
        }
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        call.resolve(JSObject().put("available", true))
    }

    @PluginMethod
    fun prepareActiveGuidance(call: PluginCall) {
        val parsed = parseStartOptions(call) ?: return
        runOnMain {
            prepareGuidance(parsed, call)
        }
    }

    @PluginMethod
    fun startActiveGuidance(call: PluginCall) {
        val parsed = parseStartOptions(call) ?: return
        runOnMain {
            startGuidance(parsed, call)
        }
    }

    @PluginMethod
    fun setVoiceGuidance(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        runOnMain {
            applyVoiceEnabled(enabled)
            call.resolve(JSObject().put("ok", true).put("enabled", enabled))
        }
    }

    @PluginMethod
    fun setDrivePuckVisible(call: PluginCall) {
        val visible = call.getBoolean("visible") ?: false
        call.resolve(JSObject().put("ok", true).put("visible", visible))
    }

    @PluginMethod
    fun setNativeMapVisible(call: PluginCall) {
        val visible = call.getBoolean("visible") ?: false
        call.resolve(
            JSObject()
                .put("ok", true)
                .put("visible", visible)
                .put("revealed", false),
        )
    }

    @PluginMethod
    fun setRoadControls(call: PluginCall) {
        val count = call.getArray("points")?.length() ?: 0
        call.resolve(JSObject().put("ok", true).put("count", count))
    }

    @PluginMethod
    fun setCarPlayAlternates(call: PluginCall) {
        call.resolve(JSObject().put("ok", true).put("count", 0))
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        runOnMain {
            softStopGuidance(emitCancelled = false)
            call.resolve()
        }
    }

    @PluginMethod
    fun stopOrphanedGuidance(call: PluginCall) {
        call.resolve(JSObject().put("stopped", false))
    }

    @PluginMethod
    fun detachCarPlayGuidance(call: PluginCall) {
        call.resolve(JSObject().put("detached", false))
    }

    @PluginMethod
    fun attachCarPlayGuidance(call: PluginCall) {
        call.resolve(JSObject().put("attached", false))
    }

    @PluginMethod
    fun armIdleExit(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun cancelIdleExit(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun startTripPack(call: PluginCall) {
        call.reject("Offline trip packs are not implemented on Android yet")
    }

    @PluginMethod
    fun estimateTripPack(call: PluginCall) {
        call.reject("Offline trip packs are not implemented on Android yet")
    }

    @PluginMethod
    fun cancelTripPack(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun removeTripPack(call: PluginCall) {
        call.resolve()
    }

    @PluginMethod
    fun tripPackStatus(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("packId", "stormpath-trip")
                .put("exists", false),
        )
    }

    @PluginMethod
    fun setHomeRegion(call: PluginCall) {
        call.reject("Offline home regions are not implemented on Android yet")
    }

    @PluginMethod
    fun homeRegionStatus(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("packId", "stormpath-home")
                .put("exists", false),
        )
    }

    override fun handleOnDestroy() {
        runOnMain {
            softStopGuidance(emitCancelled = false)
        }
        super.handleOnDestroy()
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            mainHandler.post { block() }
        }
    }

    private data class ParsedStartOptions(
        val accessToken: String,
        val waypoints: List<IncomingWaypoint>,
        val simulate: Boolean,
        val voiceEnabled: Boolean,
        val preferBackroads: Boolean,
        val language: String,
    )

    private fun parseStartOptions(call: PluginCall): ParsedStartOptions? {
        val accessToken = call.getString("accessToken")?.takeIf { it.isNotBlank() }
        if (accessToken == null) {
            call.reject("accessToken required")
            return null
        }
        val rawCoords = call.getArray("coordinates")
        if (rawCoords == null || rawCoords.length() < 2) {
            call.reject("coordinates must include at least origin and destination")
            return null
        }
        val waypoints = mutableListOf<IncomingWaypoint>()
        for (i in 0 until rawCoords.length()) {
            val obj = rawCoords.optJSONObject(i) ?: continue
            if (!obj.has("lng") || !obj.has("lat")) continue
            val lng = obj.optDouble("lng", Double.NaN)
            val lat = obj.optDouble("lat", Double.NaN)
            if (!lng.isFinite() || !lat.isFinite()) continue
            val defaultSeparates = i == 0 || i == rawCoords.length() - 1
            val separates = if (obj.has("separatesLegs")) {
                obj.optBoolean("separatesLegs", defaultSeparates)
            } else {
                defaultSeparates
            }
            val heading = if (obj.has("headingDeg")) obj.optDouble("headingDeg") else null
            waypoints.add(
                IncomingWaypoint(
                    point = Point.fromLngLat(lng, lat),
                    separatesLegs = separates,
                    headingDeg = heading?.takeIf { it.isFinite() && it >= 0 },
                ),
            )
        }
        if (waypoints.size < 2) {
            call.reject("coordinates could not be parsed")
            return null
        }
        return ParsedStartOptions(
            accessToken = accessToken,
            waypoints = waypoints,
            simulate = call.getBoolean("simulate") ?: false,
            voiceEnabled = call.getBoolean("voiceEnabled") ?: false,
            preferBackroads = call.getBoolean("preferBackroads") ?: false,
            language = call.getString("language")?.takeIf { it.isNotBlank() } ?: "en",
        )
    }

    private fun prepareGuidance(options: ParsedStartOptions, call: PluginCall) {
        val key = routeKey(options)
        sessionPreferBackroads = options.preferBackroads
        sessionLanguage = options.language
        if (sessionActive) {
            call.resolve(JSObject().put("ok", true).put("prepared", true).put("skipped", true))
            return
        }
        if (preparedRoutes?.isNotEmpty() == true && preparedRouteKey == key) {
            call.resolve(JSObject().put("ok", true).put("prepared", true).put("cached", true))
            return
        }

        softStopGuidance(emitCancelled = false)
        val nav = ensureNavigation(options.accessToken)
        val requestGeneration = nextGeneration()
        nav.requestRoutes(
            buildRouteOptions(options),
            object : NavigationRouterCallback {
                override fun onRoutesReady(
                    routes: List<NavigationRoute>,
                    @RouterOrigin routerOrigin: String,
                ) {
                    runOnMain {
                        if (requestGeneration != generation || sessionActive) {
                            call.resolve(
                                JSObject()
                                    .put("ok", true)
                                    .put("prepared", false)
                                    .put("superseded", true),
                            )
                            return@runOnMain
                        }
                        preparedRoutes = routes
                        preparedRouteKey = key
                        call.resolve(JSObject().put("ok", true).put("prepared", true))
                    }
                }

                override fun onFailure(reasons: List<RouterFailure>, routeOptions: RouteOptions) {
                    runOnMain {
                        if (requestGeneration == generation) {
                            preparedRoutes = null
                            preparedRouteKey = ""
                        }
                        call.reject("Route request failed: ${reasons.joinToString { it.message }}")
                    }
                }

                override fun onCanceled(routeOptions: RouteOptions, @RouterOrigin routerOrigin: String) {
                    runOnMain {
                        call.reject("Route request canceled")
                    }
                }
            },
        )
    }

    private fun requestNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || notificationPermissionRequested) return
        notificationPermissionRequested = true
        try {
            if (context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
            activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7719)
        } catch (_: Exception) {
            // Notifications are helpful for returning to guidance, but navigation must not fail if the prompt cannot appear.
        }
    }

    private fun startGuidance(options: ParsedStartOptions, call: PluginCall) {
        if (!options.simulate) requestNotificationPermissionOnce()
        val key = routeKey(options)
        sessionPreferBackroads = options.preferBackroads
        sessionLanguage = options.language
        val canReusePrepared = !sessionActive &&
            preparedRoutes?.isNotEmpty() == true &&
            preparedRouteKey == key &&
            !options.simulate
        val hotReplace = sessionActive && !options.simulate

        if (!canReusePrepared && !hotReplace) {
            softStopGuidance(emitCancelled = false)
        }
        val requestGeneration = nextGeneration()
        val nav = ensureNavigation(options.accessToken)
        bindObservers(nav)
        applyVoiceEnabled(options.voiceEnabled)
        didEmitArrival = false
        poseHold.reset()
        followCam.reset()
        resetHorizon()
        lastEmittedRouteGeometryKey = null

        try {
            if (!hotReplace) {
                if (options.simulate) {
                    attachReplayRouteSession(nav)
                } else {
                    detachReplayRouteSession()
                    nav.startTripSession()
                }
            }
        } catch (error: Exception) {
            call.reject("Unable to start navigation session: ${error.message}")
            return
        }

        val installRoutes: (List<NavigationRoute>) -> Unit = install@{ routes ->
            if (requestGeneration != generation) {
                call.reject("Navigation session was replaced")
                return@install
            }
            nav.setNavigationRoutes(routes, 0)
            sessionActive = true
            activeRoutes = routes
            preparedRoutes = routes
            preparedRouteKey = key
            call.resolve(JSObject().put("ok", true).put("reused", canReusePrepared).put("replaced", hotReplace))
        }

        if (canReusePrepared) {
            preparedRoutes?.let(installRoutes) ?: call.reject("Prepared route missing")
            return
        }

        nav.requestRoutes(
            buildRouteOptions(options),
            object : NavigationRouterCallback {
                override fun onRoutesReady(
                    routes: List<NavigationRoute>,
                    @RouterOrigin routerOrigin: String,
                ) {
                    runOnMain { installRoutes(routes) }
                }

                override fun onFailure(reasons: List<RouterFailure>, routeOptions: RouteOptions) {
                    runOnMain {
                        if (!hotReplace && requestGeneration == generation) {
                            softStopGuidance(emitCancelled = false)
                        }
                        call.reject("Route request failed: ${reasons.joinToString { it.message }}")
                    }
                }

                override fun onCanceled(routeOptions: RouteOptions, @RouterOrigin routerOrigin: String) {
                    runOnMain {
                        call.reject("Route request canceled")
                    }
                }
            },
        )
    }

    private fun ensureNavigation(accessToken: String): MapboxNavigation {
        MapboxOptions.accessToken = accessToken
        navigation?.takeIf { !it.isDestroyed }?.let { return it }
        val nav = MapboxNavigationProvider.create(
            NavigationOptions.Builder(context.applicationContext)
                .eHorizonOptions(
                    EHorizonOptions.Builder()
                        .length(HorizonAhead.horizonLengthM)
                        .expansion(0)
                        .branchLength(50.0)
                        .minTimeDeltaBetweenUpdates(2.0)
                        .enableEnhancedDataAlongEH(false)
                        .build(),
                )
                .rerouteOptions(RerouteOptions.Builder().avoidManeuverSeconds(8).build())
                .build(),
        )
        nav.setRerouteOptionsAdapter(rerouteOptionsAdapter)
        navigation = nav
        return nav
    }

    private fun bindObservers(nav: MapboxNavigation) {
        if (observersBound) return
        nav.registerLocationObserver(locationObserver)
        nav.registerRouteProgressObserver(routeProgressObserver)
        nav.registerRoutesObserver(routesObserver)
        nav.registerEHorizonObserver(eHorizonObserver)
        observersBound = true
    }

    private fun unbindObservers() {
        val nav = navigation ?: return
        if (!observersBound) return
        nav.unregisterLocationObserver(locationObserver)
        nav.unregisterRouteProgressObserver(routeProgressObserver)
        nav.unregisterRoutesObserver(routesObserver)
        nav.unregisterEHorizonObserver(eHorizonObserver)
        observersBound = false
    }

    private fun attachReplayRouteSession(nav: MapboxNavigation) {
        if (replayRouteSessionNavigation === nav) return
        detachReplayRouteSession()
        val session = replayRouteSession ?: ReplayRouteSession().also { replayRouteSession = it }
        session.onAttached(nav)
        replayRouteSessionNavigation = nav
    }

    private fun detachReplayRouteSession() {
        val nav = replayRouteSessionNavigation ?: return
        try {
            replayRouteSession?.onDetached(nav)
        } catch (_: Exception) {
        }
        replayRouteSessionNavigation = null
    }

    private fun applyVoiceEnabled(enabled: Boolean) {
        voiceEnabled = enabled
        val nav = navigation ?: return
        if (enabled) {
            val guidance = audioGuidance ?: MapboxAudioGuidance.create().also { audioGuidance = it }
            if (audioGuidanceNavigation !== nav) {
                audioGuidanceNavigation?.let { guidance.onDetached(it) }
                guidance.onAttached(nav)
                audioGuidanceNavigation = nav
            }
            guidance.unmute()
        } else {
            audioGuidance?.mute()
        }
    }

    private fun buildRouteOptions(options: ParsedStartOptions): RouteOptions {
        val coordinates = options.waypoints.map { it.point }
        val legIndices = options.waypoints.mapIndexedNotNull { index, waypoint ->
            if (index == 0 || index == options.waypoints.lastIndex || waypoint.separatesLegs) index else null
        }
        return RouteOptions.builder()
            .applyDefaultNavigationOptions()
            .profile(DirectionsCriteria.PROFILE_DRIVING_TRAFFIC)
            .alternatives(false)
            .enableRefresh(true)
            .coordinatesList(coordinates)
            .waypointIndicesList(legIndices)
            .language(options.language)
            .voiceUnits(DirectionsCriteria.IMPERIAL)
            .apply {
                if (options.preferBackroads) {
                    excludeList(listOf(DirectionsCriteria.EXCLUDE_MOTORWAY))
                }
            }
            .build()
    }

    /** Drop silent shape pins from recovery while keeping real vias and the destination. */
    private fun forwardOnlyRerouteOptions(options: RouteOptions): RouteOptions {
        val coordinates = options.coordinatesList() ?: return options
        if (coordinates.size < 2) return options
        val realIndices = options.waypointIndicesList()?.toSet() ?: emptySet()
        val kept = coordinates.mapIndexedNotNull { index, point ->
            if (index == 0 || index == coordinates.lastIndex || realIndices.contains(index)) point else null
        }
        if (kept.size == coordinates.size) {
            return options.toBuilder()
                .apply {
                    if (sessionPreferBackroads) {
                        excludeList(listOf(DirectionsCriteria.EXCLUDE_MOTORWAY))
                    }
                    language(sessionLanguage)
                }
                .build()
        }
        return RouteOptions.builder()
            .applyDefaultNavigationOptions()
            .profile(options.profile() ?: DirectionsCriteria.PROFILE_DRIVING_TRAFFIC)
            .alternatives(false)
            .enableRefresh(true)
            .coordinatesList(kept)
            .waypointIndicesList(kept.indices.toList())
            .language(sessionLanguage)
            .voiceUnits(DirectionsCriteria.IMPERIAL)
            .apply {
                if (sessionPreferBackroads) {
                    excludeList(listOf(DirectionsCriteria.EXCLUDE_MOTORWAY))
                }
            }
            .build()
    }

    private fun routeKey(options: ParsedStartOptions): String {
        val first = options.waypoints.first().point
        val last = options.waypoints.last().point
        return "${first.latitude()},${first.longitude()}|${last.latitude()},${last.longitude()}|" +
            "${options.waypoints.size}|${options.preferBackroads}|${options.language}"
    }

    private fun nextGeneration(): Int {
        generation += 1
        return generation
    }

    private fun onRoutesChanged(result: RoutesUpdatedResult) {
        if (!sessionActive || result.navigationRoutes.isEmpty()) return
        activeRoutes = result.navigationRoutes
        emitRouteGeometry(result.navigationRoutes)
    }

    private fun emitProgress(progress: RouteProgress) {
        if (!sessionActive) return
        val loc = latestEnhancedLocation ?: return
        val headingDeg = loc.bearing?.takeIf { it >= 0 }
        val speedMps = loc.speed?.takeIf { it >= 0 }
        val along = progress.distanceTraveled.toDouble()
        val accepted = poseHold.accept(
            DrivePoseSample(
                lng = loc.longitude,
                lat = loc.latitude,
                alongM = along,
                headingDeg = headingDeg,
                speedMps = speedMps,
            ),
        )
        val pose = accepted.first
        val legProgress = progress.currentLegProgress
        val stepProgress = legProgress?.currentStepProgress
        val step = stepProgress?.step
        val stepRemainingM = stepProgress?.distanceRemaining?.toDouble()
        val instruction = progress.bannerInstructions?.primary()?.text()
            ?: step?.maneuver()?.instruction()
        val cam = followCam.next(
            lng = pose.lng,
            lat = pose.lat,
            headingDeg = pose.headingDeg,
            speedMps = pose.speedMps,
            stepRemainingM = stepRemainingM,
        )

        val hazards = JSArray()
        horizonSnapshot.hazards.forEach { hazard ->
            hazards.put(
                JSObject()
                    .put("kind", hazard.kind)
                    .put("text", hazard.text)
                    .put("distanceM", hazard.distanceM),
            )
        }

        val payload = JSObject()
            .put("lng", pose.lng)
            .put("lat", pose.lat)
            .put("alongM", pose.alongM)
            .put("remainingM", progress.distanceRemaining.toDouble())
            .put("onRoute", progress.currentState != RouteProgressState.OFF_ROUTE)
            .put("stepIndex", globalStepIndex(progress))
            .put("poseHeld", accepted.second)
            .put("camLng", cam.lng)
            .put("camLat", cam.lat)
            .put("camBearing", cam.bearing)
            .put("camPitch", cam.pitch)
            .put("camZoom", cam.zoom)
            .put("horizonReady", horizonReady)
            .put("horizonHazards", hazards)
        if (stepRemainingM != null) payload.put("stepRemainingM", stepRemainingM)
        payload.put("instruction", instruction ?: JSONObject.NULL)
        payload.put("currentRoadName", step?.name() ?: JSONObject.NULL)
        payload.put("currentRoadRef", step?.ref() ?: JSONObject.NULL)
        payload.put("headingDeg", pose.headingDeg ?: JSONObject.NULL)
        payload.put("speedMps", pose.speedMps ?: JSONObject.NULL)
        horizonSnapshot.limitMph?.let { payload.put("horizonLimitMph", it) }

        notifyListeners("progress", payload)

        val remainingM = progress.distanceRemaining.toDouble()
        if (!didEmitArrival && remainingM >= 0 && remainingM < 30 && pose.alongM > 50) {
            didEmitArrival = true
            notifyListeners("arrived", JSObject().put("reason", "arrived"))
            mainHandler.post {
                softStopGuidance(emitCancelled = false)
            }
        }
    }

    private fun globalStepIndex(progress: RouteProgress): Int {
        val legProgress = progress.currentLegProgress ?: return 0
        val legs = progress.route.legs() ?: return legProgress.currentStepProgress?.stepIndex ?: 0
        var index = 0
        for (i in 0 until max(0, legProgress.legIndex)) {
            if (i >= legs.size) break
            index += legs[i].steps()?.size ?: 0
        }
        return index + (legProgress.currentStepProgress?.stepIndex ?: 0)
    }

    private fun emitRouteGeometry(routes: List<NavigationRoute>) {
        if (!sessionActive || routes.isEmpty()) return
        val route = routes.first().directionsRoute
        val points = route.completeGeometryToPoints()
        if (points.isEmpty()) return
        val geometryKey = points.joinToString("|") { point -> "${point.longitude()},${point.latitude()}" }
        if (geometryKey == lastEmittedRouteGeometryKey) return
        lastEmittedRouteGeometryKey = geometryKey
        val geometry = JSArray()
        points.forEach { point ->
            geometry.put(
                JSObject()
                    .put("lng", point.longitude())
                    .put("lat", point.latitude()),
            )
        }
        val turnSteps = JSArray()
        route.legs()?.forEach { leg ->
            leg.steps()?.forEach { step ->
                val item = JSObject()
                    .put("instruction", step.maneuver()?.instruction() ?: "")
                    .put("distanceM", step.distance())
                step.maneuver()?.type()?.let { item.put("maneuverType", it) }
                step.maneuver()?.modifier()?.let { item.put("maneuverModifier", it) }
                step.exits()?.let { item.put("exitNumber", it) }
                step.name()?.takeIf { it.isNotBlank() }?.let { item.put("roadName", it) }
                step.ref()?.takeIf { it.isNotBlank() }?.let { item.put("roadRef", it) }
                turnSteps.put(item)
            }
        }
        notifyListeners(
            "routeChanged",
            JSObject()
                .put("geometry", geometry)
                .put("turnSteps", turnSteps),
        )
    }

    private fun resetHorizon() {
        horizonSnapshot = HorizonSnapshot(null, emptyList())
        horizonReady = false
    }

    /** Soft-idle Core while keeping the singleton provider alive, matching the iOS bridge. */
    private fun softStopGuidance(emitCancelled: Boolean) {
        val wasActive = sessionActive
        sessionActive = false
        nextGeneration()
        resetHorizon()
        latestEnhancedLocation = null
        activeRoutes = null
        preparedRoutes = null
        preparedRouteKey = ""
        lastEmittedRouteGeometryKey = null
        poseHold.reset()
        followCam.reset()
        didEmitArrival = false
        audioGuidance?.mute()
        voiceEnabled = false
        unbindObservers()
        detachReplayRouteSession()
        navigation?.let { nav ->
            try {
                nav.setNavigationRoutes(emptyList(), 0)
            } catch (_: Exception) {
            }
            try {
                nav.stopTripSession()
            } catch (_: Exception) {
            }
        }
        if (emitCancelled && wasActive) {
            notifyListeners("cancelled", JSObject().put("reason", "cancelled"))
        }
    }
}
