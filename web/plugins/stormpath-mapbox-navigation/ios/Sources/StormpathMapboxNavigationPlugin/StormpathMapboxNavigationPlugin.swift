import Foundation
import UIKit
import Capacitor
import Combine
import CoreLocation
import AVFoundation
import MapboxDirections
import MapboxNavigationCore

/**
 * Mapbox Navigation Core bridge — no NavigationViewController.
 * Progress / route geometry stream to JS so StormPath Dr/Mp/Rt stay on one map.
 *
 * MapboxNavigation APIs are @MainActor (SDK 3.x); all session work hops there.
 */
@objc(StormpathMapboxNavigationPlugin)
public class StormpathMapboxNavigationPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StormpathMapboxNavigationPlugin"
    public let jsName = "StormpathMapboxNavigation"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "prepareActiveGuidance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startActiveGuidance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVoiceGuidance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setDrivePuckVisible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNativeMapVisible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRoadControls", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setCarPlayAlternates", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "commitGuidanceRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "rejectGuidanceRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopOrphanedGuidance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "detachCarPlayGuidance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "attachCarPlayGuidance", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "armIdleExit", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelIdleExit", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startTripPack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "estimateTripPack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelTripPack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeTripPack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tripPackStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHomeRegion", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "homeRegionStatus", returnType: CAPPluginReturnPromise),
    ]

    private var navigationProvider: MapboxNavigationProvider?
    private var cancellables = Set<AnyCancellable>()
    private var sessionActive = false
    /// Prevents overlapping prepare / Go / Stop tears (two providers = hard crash).
    private var tearDownInFlight = false
    /// Serialize prepare / start / stop so a route fetch cannot overlap a new provider.
    private var coreMutexBusy = false
    private var didEmitArrival = false
    /// Retain voice controller so spoken instructions keep working without UIKit nav UI.
    private var voiceController: RouteVoiceController?
    private var voiceEnabled = false
    /// Go prepares the audio route, then waits a second before the first prompt.
    private var voiceArmTask: Task<Void, Never>?
    /// Hard-close after the phone has been off screen with no trip. A suspended
    /// WebView comes back crooked; a new launch does not.
    private var idleExitWork: DispatchWorkItem?
    private var idleExitObserver: NSObjectProtocol?
    /// Last-good puck — reject Core leaps before JS / DriveMap see them.
    private var poseHold = DrivePoseHold()
    private var followCam = DriveFollowCam()
    private var puckOverlay: DrivePuckOverlay?
    /// Nil at init — create on the main actor. Do not `= DriveNativeMap()` here.
    private var nativeMap: DriveNativeMap?
    private var pendingNativeMapVisible = false
    /// Routes approved by the JS Go-lock guard — the only routes CarPlay may show.
    private var lastNavRoutes: NavigationRoutes?
    /// Latest Core routeChanged candidate awaiting JS approval. Never shown on CarPlay.
    private var pendingNavRoutes: NavigationRoutes?
    /// Fingerprint of the last prepared / started corridor so Go can skip a second plan.
    private var preparedRouteKey = ""
    /// Bumped on every tearDown so an in-flight prepare cannot install a stale provider after Go.
    private var coreEpoch = 0
    /// Last electronic-horizon sample. Progress copies it so the Lim readout and advisory stay in sync.
    private var horizonSnapshot = HorizonSnapshot(limitMph: nil, hazards: [])
    private var horizonReady = false
    /// Brain P2 — TileStore corridor + home-region packs (offline trip download).
    private let offlinePack = TripOfflinePack()
    /// Mirrored into Core reroute options so a mid-trip refresh keeps the Go lock.
    private var sessionPreferBackroads = false
    private var sessionLanguage = ""

    @objc func isAvailable(_ call: CAPPluginCall) {
        call.resolve(["available": true])
    }

    @objc func startActiveGuidance(_ call: CAPPluginCall) {
        guard let accessToken = call.getString("accessToken"), !accessToken.isEmpty else {
            call.reject("accessToken required")
            return
        }
        guard let rawCoords = call.getArray("coordinates", JSObject.self), rawCoords.count >= 2 else {
            call.reject("coordinates must include at least origin and destination")
            return
        }

        let simulate = call.getBool("simulate") ?? false
        let voice = call.getBool("voiceEnabled") ?? false
        let preferBackroads = call.getBool("preferBackroads") ?? false
        let language = call.getString("language") ?? "en"

        Task { @MainActor [weak self] in
            guard let self else { return }
            await self.startGuidanceOnMainActor(
                accessToken: accessToken,
                waypoints: self.parseWaypoints(from: rawCoords),
                simulate: simulate,
                voiceEnabled: voice,
                preferBackroads: preferBackroads,
                language: language,
                call: call
            )
        }
    }

    @objc func prepareActiveGuidance(_ call: CAPPluginCall) {
        guard let accessToken = call.getString("accessToken"), !accessToken.isEmpty else {
            call.reject("accessToken required")
            return
        }
        guard let rawCoords = call.getArray("coordinates", JSObject.self), rawCoords.count >= 2 else {
            call.reject("coordinates must include at least origin and destination")
            return
        }
        let preferBackroads = call.getBool("preferBackroads") ?? false
        let language = call.getString("language") ?? "en"
        Task { @MainActor [weak self] in
            guard let self else { return }
            await self.prepareGuidanceOnMainActor(
                accessToken: accessToken,
                waypoints: self.parseWaypoints(from: rawCoords),
                preferBackroads: preferBackroads,
                language: language,
                call: call
            )
        }
    }

    @objc func setVoiceGuidance(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        Task { @MainActor [weak self] in
            self?.applyVoiceEnabled(enabled)
            call.resolve(["ok": true, "enabled": enabled])
        }
    }

    @objc func setNativeMapVisible(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? false
        let styleUrl = call.getString("styleUrl")
        Task { @MainActor [weak self] in
            guard let self else { return }
            let revealed = self.applyNativeMapVisible(visible, styleUrl: styleUrl)
            call.resolve(["ok": true, "visible": visible, "revealed": revealed])
        }
    }

    @objc func setRoadControls(_ call: CAPPluginCall) {
        let raw = call.getArray("points", JSObject.self) ?? []
        var points: [DriveRoadControl] = []
        points.reserveCapacity(raw.count)
        for entry in raw {
            guard
                let lng = entry["lng"] as? Double,
                let lat = entry["lat"] as? Double,
                let kindRaw = entry["kind"] as? String,
                let kind = DriveRoadControl.Kind(rawValue: kindRaw)
            else { continue }
            points.append(DriveRoadControl(lng: lng, lat: lat, kind: kind))
        }
        Task { @MainActor [weak self] in
            self?.nativeMap?.setRoadControls(points)
            call.resolve(["ok": true, "count": points.count])
        }
    }

    /// Phone → CarPlay mirror: the option line(s) the car's RT overview draws.
    /// `lines` = array of [lng,lat] polylines; empty clears. The car screen never
    /// selects — choice happens on the phone.
    @objc func setCarPlayAlternates(_ call: CAPPluginCall) {
        let rawLines = call.getArray("lines") ?? []
        var lines: [[CLLocationCoordinate2D]] = []
        for rawLine in rawLines {
            guard let pairs = rawLine as? JSArray else { continue }
            var coords: [CLLocationCoordinate2D] = []
            coords.reserveCapacity(pairs.count)
            for pair in pairs {
                guard let p = pair as? JSArray, p.count >= 2,
                      let lng = p[0] as? Double, let lat = p[1] as? Double
                else { continue }
                coords.append(CLLocationCoordinate2D(latitude: lat, longitude: lng))
            }
            if coords.count >= 2 { lines.append(coords) }
        }
        Task { @MainActor in
            StormPathCarPlay.shared.setAlternates(lines)
            call.resolve(["ok": true, "count": lines.count])
        }
    }

    /// JS Go-lock guard approved this Core route. Only now may it reach the
    /// native Drive map / CarPlay — Core candidates are never driver-facing.
    @objc func commitGuidanceRoute(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            guard let self, self.sessionActive, let routes = self.pendingNavRoutes else {
                call.resolve(["applied": false])
                return
            }
            self.pendingNavRoutes = nil
            self.lastNavRoutes = routes
            self.nativeMap?.show(routes: routes)
            StormPathCarPlay.shared.applyGuidanceRoutes(routes)
            call.resolve(["applied": true])
        }
    }

    /// JS vetoed a Core candidate for the PHONE's line. The car can only draw
    /// the corridor Core is actually navigating — hiding it leaves a blank
    /// map + puck while Core's voice and banners keep routing (build 663:
    /// "no route on CarPlay" whole trips). App Store 4.22.1 semantics: the car
    /// mirrors Core's truth; the phone's guard protects the phone's line.
    @objc func rejectGuidanceRoute(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            guard let self else {
                call.resolve(["rejected": false])
                return
            }
            let routes = self.pendingNavRoutes
            self.pendingNavRoutes = nil
            if let routes, self.sessionActive {
                self.lastNavRoutes = routes
                self.nativeMap?.show(routes: routes)
                StormPathCarPlay.shared.applyGuidanceRoutes(routes)
            }
            call.resolve(["rejected": true, "displayed": routes != nil])
        }
    }

    @objc func setDrivePuckVisible(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? false
        Task { @MainActor [weak self] in
            self?.applyDrivePuckVisible(visible)
            call.resolve(["ok": true, "visible": visible])
        }
    }

    /// Phone reloaded and is not in a trip, but CarPlay is still guiding the
    /// last Core route. End that session so the car cannot U-turn on its own.
    @objc func stopOrphanedGuidance(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            guard let self else {
                call.resolve(["stopped": false])
                return
            }
            guard self.sessionActive, StormPathCarPlay.shared.isConnected else {
                call.resolve(["stopped": false])
                return
            }
            await self.withCoreMutex {
                await self.softStopGuidance()
            }
            call.resolve(["stopped": true])
        }
    }

    /// "StormPath-only unplug": the phone wants its map + guidance back while
    /// CarPlay stays attached for other apps. Ends the car's nav display only
    /// — Core keeps running, the car's idle map offers Resume to re-attach.
    @objc func detachCarPlayGuidance(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            guard let self else {
                call.resolve(["detached": false])
                return
            }
            guard self.sessionActive, StormPathCarPlay.shared.isConnected else {
                /* Ghost-companion escape hatch: if the presence flag/scene state
                 * is wrong, the visible Unplug button must still give the phone
                 * its map back. A real later CarPlay connect or guidance start
                 * clears navDetached, so this cannot stick to the next trip.
                 * User-initiated: never auto-reattach. */
                UserDefaults.standard.set(true, forKey: "stormpath.car.navDetached")
                UserDefaults.standard.set(false, forKey: "stormpath.car.navDetachAutoReattach")
                call.resolve(["detached": true, "forced": true])
                return
            }
            StormPathCarPlay.shared.detachToPhone()
            call.resolve(["detached": true])
        }
    }

    /// Phone-side "Plug In": re-attach the car display to the live trip after a
    /// StormPath-only unplug — the same re-arm the car's Resume button performs.
    /// No-op when Core is idle, CarPlay is not connected, or routes are gone.
    @objc func attachCarPlayGuidance(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            guard let self else {
                call.resolve(["attached": false])
                return
            }
            guard self.sessionActive, StormPathCarPlay.shared.isConnected, let routes = self.lastNavRoutes else {
                call.resolve(["attached": false])
                return
            }
            StormPathCarPlay.shared.guidanceStarted(routes: routes)
            call.resolve(["attached": true])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        Task { @MainActor [weak self] in
            guard let self else {
                call.resolve()
                return
            }
            /* Soft-idle only — nilling the provider on Stop hard-crashed the IPA
             * even after a drain sleep. Mapbox examples keep the provider alive. */
            await self.withCoreMutex {
                await self.softStopGuidance()
            }
            call.resolve()
        }
    }

    /** One Core mutation at a time — overlapping prepare + Go left two providers alive. */
    @MainActor
    private func withCoreMutex(_ body: () async -> Void) async {
        while coreMutexBusy {
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        coreMutexBusy = true
        defer { coreMutexBusy = false }
        await body()
    }

    private struct IncomingWaypoint {
        var coordinate: CLLocationCoordinate2D
        var separatesLegs: Bool
        var headingDeg: Double?
    }

    private func parseWaypoints(from rawCoords: [JSObject]) -> [IncomingWaypoint] {
        var out: [IncomingWaypoint] = []
        out.reserveCapacity(rawCoords.count)
        for (index, obj) in rawCoords.enumerated() {
            let lngNum = obj["lng"] as? Double ?? (obj["lng"] as? NSNumber)?.doubleValue
            let latNum = obj["lat"] as? Double ?? (obj["lat"] as? NSNumber)?.doubleValue
            guard let lng = lngNum, let lat = latNum else { continue }
            let separates: Bool
            if let flag = obj["separatesLegs"] as? Bool {
                separates = flag
            } else if let flag = (obj["separatesLegs"] as? NSNumber)?.boolValue {
                separates = flag
            } else {
                separates = index > 0 && index < rawCoords.count - 1 ? false : true
            }
            let heading = obj["headingDeg"] as? Double ?? (obj["headingDeg"] as? NSNumber)?.doubleValue
            out.append(IncomingWaypoint(
                coordinate: CLLocationCoordinate2D(latitude: lat, longitude: lng),
                separatesLegs: separates,
                headingDeg: heading
            ))
        }
        return out
    }

    private func makeWaypoints(_ incoming: [IncomingWaypoint]) -> [Waypoint] {
        incoming.enumerated().map { index, item in
            var waypoint = Waypoint(coordinate: item.coordinate)
            if index > 0 && index < incoming.count - 1 {
                waypoint.separatesLegs = item.separatesLegs
                waypoint.coordinateAccuracy = item.separatesLegs ? 25 : 80
            }
            if index == 0, let heading = item.headingDeg, heading >= 0 {
                waypoint.heading = heading
                waypoint.headingAccuracy = 90
            }
            return waypoint
        }
    }

    private func routeKey(waypoints: [IncomingWaypoint], preferBackroads: Bool, language: String) -> String {
        guard let first = waypoints.first, let last = waypoints.last else { return "" }
        return "\(first.coordinate.latitude),\(first.coordinate.longitude)|\(last.coordinate.latitude),\(last.coordinate.longitude)|\(waypoints.count)|\(preferBackroads)|\(language)"
    }

    private func applyInstructionLanguage(_ options: NavigationRouteOptions, language: String) {
        let code = language.trimmingCharacters(in: .whitespacesAndNewlines)
        if !code.isEmpty {
            options.locale = Locale(identifier: code)
        }
    }

    @MainActor
    private func makeCoreConfig(accessToken: String, simulate: Bool) -> CoreConfig {
        var coreConfig = CoreConfig(
            credentials: .init(accessToken: accessToken),
            locationSource: simulate ? .simulation(initialLocation: nil) : .live
        )
        // Tiles + routing graph along the trip so tunnels / dead zones keep following.
        coreConfig.predictiveCacheConfig = PredictiveCacheConfig()
        // Off-route recovery is Core's job. Do not auto-swap a locked B for a faster highway.
        // Core reroutes to the NEXT waypoint. Our silent shape points sit on the
        // original corridor — that is the CarPlay U-turn Bill saw. Strip them so
        // recovery is current location → real vias → destination (forward, like iPad).
        coreConfig.routingConfig.rerouteConfig.detectsReroute = true
        coreConfig.routingConfig.rerouteConfig.optionsCustomization = .init { [weak self] options in
            self?.forwardOnlyRerouteOptions(options) ?? options
        }
        coreConfig.routingConfig.fasterRouteDetectionConfig = nil
        /* CarPlay mirrors the phone's option line via setCarPlayAlternates, so
         * Core's own alternative detection would only burn Directions calls on
         * a route set nobody is allowed to show. */
        coreConfig.routingConfig.alternativeRoutesDetectionConfig = nil
        // Posted limit and incident road objects along the route. Enhanced ADAS data stays off.
        // Live incidents need a Mapbox graph id this app does not have, so that feed stays off.
        coreConfig.electronicHorizonConfig = ElectronicHorizonConfig(
            length: HorizonAhead.horizonLengthM,
            expansionLevel: 0,
            branchLength: 50,
            minTimeDeltaBetweenUpdates: 2,
            enableEnhancedDataAlongEH: false
        )
        return coreConfig
    }

    /// Keep origin heading + real stops + destination. Drop silent corridor pins.
    /// Mapbox's customization hook types this as `RouteOptions` (parent of
    /// `NavigationRouteOptions`) — check 29 failed when we required the subclass.
    @MainActor
    private func forwardOnlyRerouteOptions(_ options: RouteOptions) -> RouteOptions {
        let waypoints = options.waypoints
        guard waypoints.count >= 2 else { return options }
        var kept: [Waypoint] = [waypoints[0]]
        for wp in waypoints.dropFirst().dropLast() where wp.separatesLegs {
            kept.append(wp)
        }
        kept.append(waypoints[waypoints.count - 1])
        guard kept.count != waypoints.count else {
            if sessionPreferBackroads {
                options.roadClassesToAvoid = .motorway
            }
            return options
        }
        let next = NavigationRouteOptions(waypoints: kept)
        applyInstructionLanguage(next, language: sessionLanguage)
        if sessionPreferBackroads {
            next.roadClassesToAvoid = .motorway
        }
        next.profileIdentifier = options.profileIdentifier
        return next
    }

    @MainActor
    private func prepareGuidanceOnMainActor(
        accessToken: String,
        waypoints incoming: [IncomingWaypoint],
        preferBackroads: Bool,
        language: String,
        call: CAPPluginCall
    ) async {
        guard incoming.count >= 2 else {
            call.reject("coordinates must include at least origin and destination")
            return
        }
        await withCoreMutex {
            if sessionActive {
                call.resolve(["ok": true, "prepared": true, "skipped": true])
                return
            }
            let key = routeKey(waypoints: incoming, preferBackroads: preferBackroads, language: language)
            sessionPreferBackroads = preferBackroads
            sessionLanguage = language
            if lastNavRoutes != nil, navigationProvider != nil, preparedRouteKey == key {
                call.resolve(["ok": true, "prepared": true, "cached": true])
                return
            }

            await tearDownSession(emitCancelled: false)
            let epoch = coreEpoch
            let provider = MapboxNavigationProvider(coreConfig: makeCoreConfig(accessToken: accessToken, simulate: false))
            navigationProvider = provider
            let options = NavigationRouteOptions(waypoints: makeWaypoints(incoming))
            applyInstructionLanguage(options, language: language)
            if preferBackroads {
                options.roadClassesToAvoid = .motorway
            }
            do {
                let navigationRoutes = try await provider.mapboxNavigation
                    .routingProvider()
                    .calculateRoutes(options: options)
                    .value
                guard epoch == coreEpoch, navigationProvider === provider else {
                    call.resolve(["ok": true, "prepared": false, "superseded": true])
                    return
                }
                lastNavRoutes = navigationRoutes
                preparedRouteKey = key
                call.resolve(["ok": true, "prepared": true])
            } catch {
                guard epoch == coreEpoch else {
                    call.resolve(["ok": true, "prepared": false, "superseded": true])
                    return
                }
                await tearDownSession(emitCancelled: false)
                call.reject("Route request failed: \(error.localizedDescription)")
            }
        }
    }

    @MainActor
    private func startGuidanceOnMainActor(
        accessToken: String,
        waypoints incoming: [IncomingWaypoint],
        simulate: Bool,
        voiceEnabled: Bool,
        preferBackroads: Bool,
        language: String,
        call: CAPPluginCall
    ) async {
        guard incoming.count >= 2 else {
            call.reject("coordinates must include at least origin and destination")
            return
        }
        await withCoreMutex {
            let key = routeKey(waypoints: incoming, preferBackroads: preferBackroads, language: language)
            sessionPreferBackroads = preferBackroads
            sessionLanguage = language
            let canReusePrepared = !sessionActive
                && lastNavRoutes != nil
                && navigationProvider != nil
                && preparedRouteKey == key
                && !simulate
            /* Phone soft-restart / destination edit while CarPlay is guiding:
             * keep the same provider and trip card. tearDown ends the car trip
             * and looks like a crash/restart on the phone. */
            let hotReplace = sessionActive && navigationProvider != nil && !simulate

            if !canReusePrepared && !hotReplace {
                await tearDownSession(emitCancelled: false)
                navigationProvider = MapboxNavigationProvider(
                    coreConfig: makeCoreConfig(accessToken: accessToken, simulate: simulate)
                )
            }

            guard let provider = navigationProvider else {
                call.reject("Navigation provider missing")
                return
            }
            didEmitArrival = false
            applyVoiceEnabled(voiceEnabled)

            let mapboxNavigation = provider.mapboxNavigation
            do {
                let navigationRoutes: NavigationRoutes
                if canReusePrepared, let prepared = lastNavRoutes {
                    navigationRoutes = prepared
                } else {
                    let options = NavigationRouteOptions(waypoints: makeWaypoints(incoming))
                    applyInstructionLanguage(options, language: language)
                    if preferBackroads {
                        options.roadClassesToAvoid = .motorway
                    }
                    navigationRoutes = try await mapboxNavigation
                        .routingProvider()
                        .calculateRoutes(options: options)
                        .value
                }

                guard navigationProvider === provider else {
                    call.reject("Navigation session was replaced")
                    return
                }

                bindObservers(mapboxNavigation: mapboxNavigation)
                mapboxNavigation.tripSession().startActiveGuidance(
                    with: navigationRoutes,
                    startLegIndex: 0
                )
                sessionActive = true
                /* Core's calculated route is only a candidate until the JS
                 * Go-lock guard approves it. CarPlay and the native map must
                 * keep the last approved line — a rejected reroute can look
                 * like a huge unsafe loop and must never reach the driver. */
                pendingNavRoutes = navigationRoutes
                preparedRouteKey = key
                emitRouteGeometry(from: navigationRoutes)
                if pendingNativeMapVisible {
                    applyNativeMapVisible(true)
                }
                call.resolve(["ok": true, "reused": canReusePrepared, "replaced": hotReplace])
            } catch {
                if !hotReplace {
                    await tearDownSession(emitCancelled: false)
                }
                call.reject("Route request failed: \(error.localizedDescription)")
            }
        }
    }

    @MainActor
    private func applyVoiceEnabled(_ enabled: Bool) {
        voiceEnabled = enabled
        guard navigationProvider != nil else {
            voiceArmTask?.cancel()
            voiceArmTask = nil
            voiceController = nil
            return
        }
        if enabled {
            // Mapbox's own voice controller ducks the session when the first
            // prompt is ready. We only wait a second so Go is not instant.
            voiceArmTask?.cancel()
            voiceArmTask = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 1_000_000_000)
                guard !Task.isCancelled, self.voiceEnabled, let provider = self.navigationProvider else { return }
                let vc = provider.routeVoiceController
                vc.speechSynthesizer.muted = false
                self.voiceController = vc
            }
        } else {
            voiceArmTask?.cancel()
            voiceArmTask = nil
            if let synth = voiceController?.speechSynthesizer {
                synth.muted = true
            }
            voiceController = nil
        }
    }

    @MainActor
    private func bindObservers(mapboxNavigation: MapboxNavigation) {
        cancellables.removeAll()

        mapboxNavigation.navigation().routeProgress
            .receive(on: DispatchQueue.main)
            .sink { [weak self] state in
                Task { @MainActor in
                    self?.emitProgress(state: state)
                }
            }
            .store(in: &cancellables)

        mapboxNavigation.tripSession().navigationRoutes
            .receive(on: DispatchQueue.main)
            .compactMap { $0 }
            .sink { [weak self] routes in
                Task { @MainActor in
                    self?.emitRouteGeometry(from: routes)
                }
            }
            .store(in: &cancellables)

        mapboxNavigation.navigation().rerouting
            .receive(on: DispatchQueue.main)
            .sink { [weak self] status in
                // When reroute finishes, geometry also arrives via navigationRoutes publisher.
                let desc = String(describing: status).lowercased()
                if desc.contains("fail") || desc.contains("error") {
                    self?.notifyListeners("error", data: [
                        "reason": "error",
                        "message": "Reroute failed",
                    ])
                }
            }
            .store(in: &cancellables)

        mapboxNavigation.navigation().errors
            .receive(on: DispatchQueue.main)
            .sink { [weak self] error in
                self?.notifyListeners("error", data: [
                    "reason": "error",
                    "message": String(describing: error),
                ])
            }
            .store(in: &cancellables)

        let horizon = mapboxNavigation.electronicHorizon()
        horizon.stopUpdatingEHorizon()
        horizon.eHorizonEvents
            .compactMap { $0.event as? EHorizonStatus.Events.PositionUpdated }
            .receive(on: DispatchQueue.main)
            .sink { [weak self] event in
                Task { @MainActor in
                    self?.applyHorizon(event)
                }
            }
            .store(in: &cancellables)
        horizon.startUpdatingEHorizon()
    }

    @MainActor
    private func applyHorizon(_ event: EHorizonStatus.Events.PositionUpdated) {
        guard sessionActive,
              let graph = navigationProvider?.mapboxNavigation.electronicHorizon().roadMatching.roadGraph
        else { return }
        horizonSnapshot = HorizonAhead.snapshot(event: event, graph: graph)
        horizonReady = true
    }

    @MainActor
    private func resetHorizon() {
        navigationProvider?.mapboxNavigation.electronicHorizon().stopUpdatingEHorizon()
        horizonSnapshot = HorizonSnapshot(limitMph: nil, hazards: [])
        horizonReady = false
    }

    @MainActor
    private func emitProgress(state: RouteProgressState?) {
        guard sessionActive, let state else { return }
        let progress = state.routeProgress
        guard let matching = navigationProvider?.mapboxNavigation.navigation().currentLocationMatching else {
            // No matched fix yet — skip puck update but keep session alive.
            return
        }
        let loc = matching.enhancedLocation
        let coord = loc.coordinate
        let headingDeg: Double? = loc.course >= 0 ? loc.course : nil
        let speedMps: Double? = loc.speed >= 0 ? loc.speed : nil
        let accepted = poseHold.accept(DrivePoseSample(
            coordinate: coord,
            alongM: progress.distanceTraveled,
            headingDeg: headingDeg,
            speedMps: speedMps
        ))
        let pose = accepted.sample
        let alongM = pose.alongM
        let remainingM = progress.distanceRemaining
        let legProgress = progress.currentLegProgress
        let stepIndex = globalStepIndex(progress: progress)
        let stepRemainingM = legProgress.currentStepProgress.distanceRemaining
        // Prefer visual primary text when present — matches the upcoming maneuver banner.
        var instruction = legProgress.currentStep.instructions
        if let primary = legProgress.currentStepProgress.currentVisualInstruction?.primaryInstruction.text,
           !primary.isEmpty {
            instruction = primary
        }

        let currentStep = legProgress.currentStep
        let roadName = currentStep.names?.joined(separator: " / ") ?? ""
        let roadRef = currentStep.codes?.joined(separator: " / ") ?? ""

        var payload: [String: Any] = [
            "alongM": alongM,
            "remainingM": remainingM,
            "durationRemainingSec": progress.durationRemaining,
            "onRoute": true,
            "stepIndex": stepIndex,
            "stepRemainingM": stepRemainingM,
            "instruction": instruction,
            "currentRoadName": roadName,
            "currentRoadRef": roadRef,
            "lng": pose.coordinate.longitude,
            "lat": pose.coordinate.latitude,
            "poseHeld": accepted.held,
        ]
        if let heading = pose.headingDeg {
            payload["headingDeg"] = heading
        }
        if let speed = pose.speedMps {
            payload["speedMps"] = speed
        }
        let cam = followCam.next(
            lng: pose.coordinate.longitude,
            lat: pose.coordinate.latitude,
            headingDeg: pose.headingDeg,
            speedMps: pose.speedMps,
            stepRemainingM: stepRemainingM
        )
        payload["camLng"] = cam.lng
        payload["camLat"] = cam.lat
        payload["camBearing"] = cam.bearing
        payload["camPitch"] = cam.pitch
        payload["camZoom"] = cam.zoom
        if pendingNativeMapVisible || nativeMap != nil {
            nativeMap?.applyFollowCamera(cam)
        }
        if let showing = nativeMap?.isShowing {
            payload["nativeMapShowing"] = showing
        }
        payload["horizonReady"] = horizonReady
        if let mph = horizonSnapshot.limitMph {
            payload["horizonLimitMph"] = mph
        }
        payload["horizonHazards"] = horizonSnapshot.hazards
        StormPathCarPlay.shared.progressChanged(progress, location: loc)
        notifyListeners("progress", data: payload)

        if !didEmitArrival, remainingM >= 0, remainingM < 30, alongM > 50 {
            didEmitArrival = true
            notifyListeners("arrived", data: ["reason": "arrived"])
            Task { @MainActor [weak self] in
                guard let self else { return }
                await self.withCoreMutex {
                    await self.softStopGuidance()
                }
            }
        }
    }

    /// Flatten leg steps into one list so JS stepIndex matches banner indices.
    @MainActor
    private func globalStepIndex(progress: RouteProgress) -> Int {
        var idx = 0
        let legIndex = progress.legIndex
        let legs = progress.route.legs
        for i in 0..<legIndex {
            guard i < legs.count else { break }
            idx += legs[i].steps.count
        }
        idx += progress.currentLegProgress.stepIndex
        return idx
    }

    @MainActor
    private func turnStepsPayload(from routes: NavigationRoutes) -> [[String: Any]] {
        var out: [[String: Any]] = []
        for leg in routes.mainRoute.route.legs {
            for step in leg.steps {
                var item: [String: Any] = [
                    "instruction": step.instructions,
                    "distanceM": step.distance,
                    "maneuverType": step.maneuverType.rawValue,
                ]
                if let dir = step.maneuverDirection {
                    item["maneuverModifier"] = dir.rawValue
                }
                if let code = step.exitCodes?.first, !code.isEmpty {
                    item["exitNumber"] = code
                }
                if let names = step.names, !names.isEmpty {
                    item["roadName"] = names.joined(separator: " / ")
                }
                if let codes = step.codes, !codes.isEmpty {
                    item["roadRef"] = codes.joined(separator: " / ")
                }
                out.append(item)
            }
        }
        return out
    }

    @MainActor
    private func emitRouteGeometry(from routes: NavigationRoutes) {
        guard sessionActive else { return }
        // NavigationRoute wraps Directions.Route; shape holds the polyline.
        let coords = routes.mainRoute.route.shape?.coordinates ?? []
        guard !coords.isEmpty else { return }
        let geometry: [[String: Double]] = coords.map { c in
            ["lng": c.longitude, "lat": c.latitude]
        }
        pendingNavRoutes = routes
        notifyListeners("routeChanged", data: [
            "geometry": geometry,
            "turnSteps": turnStepsPayload(from: routes),
        ])
    }

    /**
     * User Stop / arrival: idle Core, drop observers, **keep** `MapboxNavigationProvider`.
     * Releasing the provider on Stop (even after a drain) hard-crashed the IPA.
     * Next prepare / Go calls `tearDownSession` under the mutex and replaces it.
     * Callers must hold `withCoreMutex`.
     */
    @MainActor
    private func softStopGuidance() async {
        while tearDownInFlight {
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        if navigationProvider == nil && !sessionActive {
            poseHold.reset()
            followCam.reset()
            lastNavRoutes = nil
            pendingNavRoutes = nil
            preparedRouteKey = ""
            pendingNativeMapVisible = false
            return
        }

        tearDownInFlight = true
        defer { tearDownInFlight = false }

        let wasActive = sessionActive
        sessionActive = false
        StormPathCarPlay.shared.guidanceEnded(arrived: didEmitArrival)
        coreEpoch += 1
        resetHorizon()
        cancellables.removeAll()
        if let synth = voiceController?.speechSynthesizer {
            synth.muted = true
            /* Skip stopSpeaking — it raced Core's own speech teardown on Stop. */
        }
        voiceController = nil
        voiceEnabled = false
        voiceArmTask?.cancel()
        voiceArmTask = nil

        nativeMap?.detach(webView: webView)
        nativeMap = nil
        applyDrivePuckVisible(false)

        /* Do not call setToIdle on Stop — that path still hard-crashed the IPA.
         * Provider stays alive (muted, no observers). Next prepare/Go tearDown idles + releases. */
        _ = wasActive

        poseHold.reset()
        followCam.reset()
        lastNavRoutes = nil
        pendingNavRoutes = nil
        preparedRouteKey = ""
        pendingNativeMapVisible = false
        /* Keep navigationProvider until prepare / Go tearDown replaces it. */
    }

    /**
     * Full Core release before installing a replacement provider (prepare / Go).
     * Callers must hold `withCoreMutex`. Never overlap two providers.
     */
    @MainActor
    private func tearDownSession(emitCancelled: Bool) async {
        while tearDownInFlight {
            try? await Task.sleep(nanoseconds: 20_000_000)
        }
        if navigationProvider == nil && !sessionActive {
            poseHold.reset()
            followCam.reset()
            lastNavRoutes = nil
            pendingNavRoutes = nil
            preparedRouteKey = ""
            pendingNativeMapVisible = false
            return
        }

        tearDownInFlight = true
        defer { tearDownInFlight = false }

        let wasActive = sessionActive
        sessionActive = false
        StormPathCarPlay.shared.guidanceEnded(arrived: didEmitArrival)
        coreEpoch += 1
        resetHorizon()
        cancellables.removeAll()
        if let synth = voiceController?.speechSynthesizer {
            synth.muted = true
        }
        voiceController = nil
        voiceEnabled = false
        voiceArmTask?.cancel()
        voiceArmTask = nil

        nativeMap?.detach(webView: webView)
        nativeMap = nil
        applyDrivePuckVisible(false)

        let provider = navigationProvider
        /* Always idle before release — soft-stop may have left guidance running. */
        if provider != nil {
            provider?.mapboxNavigation.tripSession().setToIdle()
            try? await Task.sleep(nanoseconds: 400_000_000)
            if emitCancelled && wasActive {
                notifyListeners("cancelled", data: ["reason": "cancelled"])
            }
        }
        navigationProvider = nil

        poseHold.reset()
        followCam.reset()
        lastNavRoutes = nil
        pendingNavRoutes = nil
        preparedRouteKey = ""
        pendingNativeMapVisible = false
    }

    @MainActor
    private func applyNativeMapVisible(_ visible: Bool, styleUrl: String? = nil) -> Bool {
        pendingNativeMapVisible = visible
        guard visible else {
            nativeMap?.setVisible(false, webView: webView)
            return false
        }
        guard let provider = navigationProvider, let host = webView?.superview, let wv = webView else {
            return false
        }
        let map = nativeMap ?? DriveNativeMap()
        nativeMap = map
        map.attach(
            host: host,
            webView: wv,
            navigation: provider.mapboxNavigation,
            predictiveCacheManager: provider.predictiveCacheManager,
            routes: lastNavRoutes,
            styleUrl: styleUrl
        )
        return map.setVisible(true, webView: wv)
    }

    @MainActor
    private func applyDrivePuckVisible(_ visible: Bool) {
        // Native chevron sits on the UIKit host above the WebView, so it covers
        // About / weather / Route info. Parked — Drive uses the web puck.
        _ = visible
        puckOverlay?.removeFromSuperview()
        puckOverlay = nil
    }

    public override func load() {
        Task { @MainActor [weak self] in
            StormPathCarPlay.shared.onCarCancelledNavigation = { [weak self] in
                self?.stopForCarNavigation()
            }
            StormPathCarPlay.shared.onCarResumeNavigation = { [weak self] in
                guard let self, self.sessionActive, let routes = self.lastNavRoutes else { return }
                StormPathCarPlay.shared.guidanceStarted(routes: routes)
            }
        }
        idleExitObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.cancelIdleExitWork()
        }
    }

    /// The car's own navigation took over. Stop ours and tell JS the trip ended.
    @MainActor
    private func stopForCarNavigation() {
        Task { @MainActor [weak self] in
            guard let self, self.sessionActive else { return }
            await self.withCoreMutex {
                await self.softStopGuidance()
            }
            self.notifyListeners("cancelled", data: ["reason": "carplay"])
        }
    }

    /// Quit only while the process is actually in the background. Opening the
    /// app cancels this. A drive must not arm it.
    @objc func armIdleExit(_ call: CAPPluginCall) {
        let afterMs = call.getDouble("afterMs") ?? 20_000
        let delay = max(1, afterMs / 1000)
        DispatchQueue.main.async { [weak self] in
            guard let self else {
                call.resolve()
                return
            }
            self.cancelIdleExitWork()
            let work = DispatchWorkItem { [weak self] in
                self?.idleExitWork = nil
                guard UIApplication.shared.applicationState == .background else { return }
                guard !MainActor.assumeIsolated({ StormPathCarPlay.shared.isConnected }) else { return }
                exit(0)
            }
            self.idleExitWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
            call.resolve()
        }
    }

    // MARK: - Brain P2 offline packs

    @objc func startTripPack(_ call: CAPPluginCall) {
        guard let accessToken = call.getString("accessToken"), !accessToken.isEmpty else {
            call.reject("accessToken required"); return
        }
        guard let rawCoords = call.getArray("coordinates", JSObject.self), rawCoords.count >= 2 else {
            call.reject("coordinates must include at least origin and destination"); return
        }
        let coords: [[Double]] = rawCoords.compactMap { obj in
            if let a = obj as? [Double], a.count >= 2 { return a }
            if let a = obj as? [NSNumber], a.count >= 2 { return [a[0].doubleValue, a[1].doubleValue] }
            return nil
        }
        guard coords.count >= 2 else {
            call.reject("coordinates could not be parsed"); return
        }
        offlinePack.startTripPack(coords: coords, accessToken: accessToken, progress: { _ in
            // Progress events ride a notifyListeners channel in a later pass.
        }, completion: { result in
            switch result {
            case .success(let packId): call.resolve(["packId": packId])
            case .failure(let e): call.reject("trip pack failed: \(e.localizedDescription)")
            }
        })
    }

    @objc func estimateTripPack(_ call: CAPPluginCall) {
        guard let accessToken = call.getString("accessToken"), !accessToken.isEmpty else {
            call.reject("accessToken required"); return
        }
        guard let rawCoords = call.getArray("coordinates", JSObject.self), rawCoords.count >= 2 else {
            call.reject("coordinates required"); return
        }
        let coords: [[Double]] = rawCoords.compactMap { obj in
            if let a = obj as? [NSNumber], a.count >= 2 { return [a[0].doubleValue, a[1].doubleValue] }
            return nil
        }
        offlinePack.estimateTripPack(coords: coords, accessToken: accessToken) { result in
            switch result {
            case .success(let bytes): call.resolve(["estimatedBytes": bytes])
            case .failure(let e): call.reject("estimate failed: \(e.localizedDescription)")
            }
        }
    }

    @objc func cancelTripPack(_ call: CAPPluginCall) {
        self.offlinePack.cancel(packId: TripOfflinePack.PackKind.trip.rawValue)
        call.resolve()
    }

    @objc func removeTripPack(_ call: CAPPluginCall) {
        self.offlinePack.remove(packId: TripOfflinePack.PackKind.trip.rawValue) { result in
            switch result {
            case .success: call.resolve()
            case .failure(let e): call.reject("remove failed: \(e.localizedDescription)")
            }
        }
    }

    @objc func tripPackStatus(_ call: CAPPluginCall) {
        self.offlinePack.status(packId: TripOfflinePack.PackKind.trip.rawValue) { call.resolve($0) }
    }

    @objc func setHomeRegion(_ call: CAPPluginCall) {
        guard let accessToken = call.getString("accessToken"), !accessToken.isEmpty else {
            call.reject("accessToken required"); return
        }
        guard let center = call.getArray("center", NSNumber.self) as? [NSNumber], center.count >= 2 else {
            call.reject("center required [lng,lat]"); return
        }
        let radiusM = call.getDouble("radiusMeters") ?? 40_000
        self.offlinePack.setHomeRegion(
            center: [center[0].doubleValue, center[1].doubleValue],
            radiusMeters: radiusM,
            accessToken: accessToken,
            progress: { _ in },
            completion: { result in
                switch result {
                case .success(let packId): call.resolve(["packId": packId])
                case .failure(let e): call.reject("home region failed: \(e.localizedDescription)")
                }
            }
        )
    }

    @objc func homeRegionStatus(_ call: CAPPluginCall) {
        self.offlinePack.status(packId: TripOfflinePack.PackKind.home.rawValue) { call.resolve($0) }
    }

    @objc func cancelIdleExit(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.cancelIdleExitWork()
            call.resolve()
        }
    }

    private func cancelIdleExitWork() {
        idleExitWork?.cancel()
        idleExitWork = nil
    }
}
