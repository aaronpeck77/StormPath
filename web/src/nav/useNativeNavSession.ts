import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { Capacitor } from "@capacitor/core";
import {
  StormpathMapboxNavigation,
  type NativeNavGuidance,
  type NativeNavProgressEvent,
  type NativeNavRouteChangedEvent,
} from "@stormpath/mapbox-navigation";
import { recordMapboxUsage } from "../monitoring/mapboxUsageMeter";
import {
  computeLiveTripWindow,
  isPlanDestinationArrival,
  shouldHandoffLiveTripWindow,
  type LiveTripWindow,
} from "./liveTripWindow";
import { buildNativeGuidanceCoordinates } from "./nativeGuidanceCoords";
import {
  nativeRouteChangedShouldForce,
  rejectedCoreRouteChangedOutcome,
  shouldFeedNativeProgressToUi,
  shouldForceAdoptOffRouteNativeGeometry,
} from "./lockedRouteGeometryGuard";
import type { LngLat, RouteTurnStep } from "./types";
import type { TripStop } from "./routeWaypoints";
import type { NavigationPositionState } from "../hooks/useNavigationPosition";
import {
  bumpDriveDiag,
  ensureDriveDiagStarted,
  noteDriveDiagCarAlt,
  noteDriveDiagNativeEnd,
  noteDriveDiagNativeRestart,
  noteDriveDiagNativeStart,
  noteDriveDiagRouteLock,
  resetDriveDiag,
} from "./driveDiagnostics";
import { consumeTripRestorePending } from "../tripCache";
import { downloadTripCorridor, removeTripCorridor } from "./offlineTripPacks";
import { useTripPlanStore } from "../state/tripPlanStore";
import { createNativeDrivePoseHold } from "./nativeDrivePoseHold";
import { NATIVE_DRIVE_MAP_ENABLED } from "./nativeDriveMapShell";
import type { CoreRerouteHealth } from "./rerouteOwner";
import type { RoutingPreference } from "./routePreference";
import {
  createNativeDriveFollowCam,
  parseNativeDriveFollowCamera,
  type NativeDriveFollowCamera,
} from "./nativeDriveFollowCam";
import {
  horizonHazardsFromProgress,
  horizonLimitMph,
  type HorizonHazard,
} from "./horizonAhead";
export type NativeNavSessionCoords = {
  userLngLat: LngLat | null;
  viaStops: TripStop[];
  destLngLat: LngLat | null;
  /** Planned / Go-locked corridor — seed Core so it does not yank to highway-fastest. */
  lockedCorridor?: LngLat[] | null;
  /** Travel heading at the origin so Core departs on the street you're on. */
  headingDeg?: number | null;
};

export type { NativeNavGuidance };

function parseNativeTurnSteps(
  raw: NativeNavRouteChangedEvent["turnSteps"]
): RouteTurnStep[] {
  if (!raw?.length) return [];
  const out: RouteTurnStep[] = [];
  for (const s of raw) {
    const instruction = typeof s.instruction === "string" ? s.instruction.trim() : "";
    if (!instruction) continue;
    const step: RouteTurnStep = { instruction };
    if (typeof s.distanceM === "number" && Number.isFinite(s.distanceM)) {
      step.distanceM = s.distanceM;
    }
    if (typeof s.maneuverType === "string" && s.maneuverType.trim()) {
      step.maneuverType = s.maneuverType.trim();
    }
    if (typeof s.maneuverModifier === "string" && s.maneuverModifier.trim()) {
      step.maneuverModifier = s.maneuverModifier.trim();
    }
    if (typeof s.exitNumber === "string" && s.exitNumber.trim()) {
      step.exitNumber = s.exitNumber.trim();
    }
    if (typeof s.roadName === "string" && s.roadName.trim()) {
      step.roadName = s.roadName.trim();
    }
    if (typeof s.roadRef === "string" && s.roadRef.trim()) {
      step.roadRef = s.roadRef.trim();
    }
    out.push(step);
  }
  return out;
}

function buildCoordinateList(c: NativeNavSessionCoords) {
  return buildNativeGuidanceCoordinates(c);
}

function prepareRouteKey(c: NativeNavSessionCoords, preferBackroads: boolean, language: string): string {
  const dest = c.destLngLat;
  const corridor = c.lockedCorridor;
  if (!dest || !corridor || corridor.length < 2) return "";
  const last = corridor[corridor.length - 1]!;
  return `${dest[0].toFixed(4)},${dest[1].toFixed(4)}|${last[0].toFixed(4)},${last[1].toFixed(4)}|${corridor.length}|${preferBackroads ? "b" : "a"}|${language}`;
}

export function isNativeMapboxNavPlatform(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
}

/**
 * iOS: Mapbox Navigation Core under StormPath DriveMap.
 * Feeds the same position/along state Dr / Mp / Rt already share.
 * Web / Netlify: no-op (DIY nav stays active).
 */
export function useNativeNavSession(opts: {
  accessToken: string;
  navigationStarted: boolean;
  coords: NativeNavSessionCoords;
  /**
   * When SDK starts or reroutes, adopt geometry into the locked guidance corridor.
   * First emit: keep Go-locked route unless already off-route.
   * Mid-trip emits are NEVER force-adopted (hard lock, Bill 564): agreeing
   * geometry refines silently; disagreement is rejected so DIY owns the
   * episode — rejoin the locked corridor or surface choices — instead of the
   * car screen silently drawing Core's own pick. Exception: a confirmed
   * off-route episode (`offRouteConfirmedRef`) — Core's reroute is the
   * recovery, so a candidate that reaches the driver force-adopts.
   */
  onRouteGeometry: (
    geometry: LngLat[],
    opts?: {
      force?: boolean;
      offRouteRecovery?: boolean;
      ownRestart?: boolean;
      /** Emit is only the ~100 mi live-window segment — adopt for steps/progress,
       *  but never swap the drawn polyline or collapse the plan to a stub. */
      windowed?: boolean;
    }
  ) => boolean | void;
  /** Optional: arrive / hard error — App may End trip. */
  onSessionEnded?: (reason: "arrived" | "cancelled" | "error", message?: string) => void;
  simulate?: boolean;
  /**
   * Phone → CarPlay mirror: the forward option line(s) drawn on the car's RT
   * overview. Pass null/[] when no option exists. The car never selects.
   */
  carPlayAlternates?: LngLat[][] | null;
  /** Info → Voice prompts; must mute Mapbox RouteVoiceController when false. */
  voiceGuidanceEnabled?: boolean;
  /** Prefer no-interstate when the Go-locked leg is a preferred / slower alternate. */
  preferBackroads?: boolean;
  /** Mapbox turn language. "en" or the phone language. */
  guidanceLanguage?: string;
  /**
   * Driver's locked routing preference. When "alternate", a mid-trip Core
   * reroute is not force-adopted — Core's reroute is always its fastest line,
   * which would silently undo the alternate the driver chose. Rejection hands
   * the episode to DIY, which replans honoring this preference.
   */
  routingPreferenceRef?: MutableRefObject<RoutingPreference>;
  /**
   * Identity of the driver's intended target — final destination + full via
   * list (NOT remaining vias, so arriving at a stop doesn't retrigger). When
   * it changes mid-trip, Core restarts on the new target.
   */
  navTargetKey?: string;
  /**
   * Confirmed off-route latch owned by the DIY poll. While true, a mid-trip
   * Core `routeChanged` that reaches the driver is the recovery itself — the
   * line CarPlay will navigate once committed — so it force-adopts instead of
   * being rejected for diverging from the corridor the driver just left.
   */
  offRouteConfirmedRef?: MutableRefObject<boolean>;
}) {
  const {
    accessToken,
    navigationStarted,
    coords,
    onRouteGeometry,
    onSessionEnded,
    simulate,
    voiceGuidanceEnabled = false,
    preferBackroads = false,
    guidanceLanguage = "en",
    routingPreferenceRef,
    navTargetKey,
    offRouteConfirmedRef,
    carPlayAlternates,
  } = opts;
  const voiceGuidanceEnabledRef = useRef(voiceGuidanceEnabled);
  voiceGuidanceEnabledRef.current = voiceGuidanceEnabled;
  const preferBackroadsRef = useRef(preferBackroads);
  preferBackroadsRef.current = preferBackroads;
  const guidanceLanguageRef = useRef(guidanceLanguage);
  guidanceLanguageRef.current = guidanceLanguage;

  const [nativeNavActive, setNativeNavActive] = useState(false);
  const [coreWindowIsFinal, setCoreWindowIsFinal] = useState(true);
  const [position, setPosition] = useState<NavigationPositionState | null>(null);
  const [followCamera, setFollowCamera] = useState<NativeDriveFollowCamera | null>(null);
  const [guidance, setGuidance] = useState<NativeNavGuidance | null>(null);
  const [turnSteps, setTurnSteps] = useState<RouteTurnStep[]>([]);
  const [horizonLimit, setHorizonLimit] = useState<number | null>(null);
  const [horizonHazards, setHorizonHazards] = useState<HorizonHazard[]>([]);
  const [horizonReady, setHorizonReady] = useState(false);
  const startedForNavRef = useRef(false);
  const nativeRestartingRef = useRef(false);
  /** Stop already in flight — do not tear Core down a second time from the nav-ended effect. */
  const nativeStoppingRef = useRef(false);
  /** Core calculated a different corridor — DIY owns this trip; do not restart Core. */
  const nativeAbandonedRef = useRef(false);
  /**
   * Live view of whether Core can still own a reroute. The DIY off-route poll reads
   * this instead of planning in parallel (see {@link resolveRerouteOwner}).
   */
  const coreRerouteHealthRef = useRef<CoreRerouteHealth>({
    active: false,
    abandoned: false,
    lastProgressAtMs: null,
    lastRouteChangedAtMs: null,
  });
  const corridorAdoptedRef = useRef(false);
  /** First Core `routeChanged` this session — later ones are mid-trip reroutes. */
  const firstRouteChangedRef = useRef(true);
  /* Set when WE restart Core mid-trip (replan / target edit). Its first
   * routeChanged is the corridor Core actually navigates now — agreement is
   * relaxed for that one emit so phone, voice, and car stay on one line. */
  const ownRestartPendingRef = useRef(false);
  const poseHoldRef = useRef(createNativeDrivePoseHold());
  const followCamRef = useRef(createNativeDriveFollowCam());
  const listenersRef = useRef<{ remove: () => Promise<void> }[]>([]);
  const onRouteGeometryRef = useRef(onRouteGeometry);
  onRouteGeometryRef.current = onRouteGeometry;
  const onSessionEndedRef = useRef(onSessionEnded);
  onSessionEndedRef.current = onSessionEnded;
  const coordsRef = useRef(coords);
  coordsRef.current = coords;
  const navTargetKeyRef = useRef(navTargetKey ?? "");
  navTargetKeyRef.current = navTargetKey ?? "";
  /** Target signature the running Core session was started with. */
  const activeNavTargetKeyRef = useRef("");
  const prepareKeyRef = useRef("");
  const liveWindowRef = useRef<LiveTripWindow | null>(null);
  const windowStartAlongRef = useRef(0);

  const removeListeners = useCallback(async () => {
    const list = listenersRef.current;
    listenersRef.current = [];
    await Promise.all(list.map((l) => l.remove().catch(() => undefined)));
  }, []);

  const stopNative = useCallback(async () => {
    if (nativeStoppingRef.current) return;
    nativeStoppingRef.current = true;
    startedForNavRef.current = false;
    await removeListeners();
    try {
      if (isNativeMapboxNavPlatform()) {
        await StormpathMapboxNavigation.stop();
      }
    } catch {
      /* ignore */
    }
    /* Brain P2: trip ended — release the corridor pack so storage doesn't
     * pile up. Home region stays; it covers dead-zone starts near home. */
    void removeTripCorridor();
    prepareKeyRef.current = "";
    liveWindowRef.current = null;
    windowStartAlongRef.current = 0;
    activeNavTargetKeyRef.current = "";
    setCoreWindowIsFinal(true);
    corridorAdoptedRef.current = false;
    firstRouteChangedRef.current = true;
    poseHoldRef.current.reset();
    followCamRef.current.reset();
    coreRerouteHealthRef.current = {
      active: false,
      abandoned: false,
      lastProgressAtMs: null,
      lastRouteChangedAtMs: null,
    };
    setNativeNavActive(false);
    setPosition(null);
    setFollowCamera(null);
    setGuidance(null);
    setTurnSteps([]);
    setHorizonReady(false);
    setHorizonLimit(null);
    setHorizonHazards([]);
    nativeStoppingRef.current = false;
  }, [removeListeners]);

  const prevNavStartedRef = useRef<boolean | null>(null);

  const startNative = useCallback(async () => {
    if (!isNativeMapboxNavPlatform()) return false;
    if (!accessToken) return false;
    const coordinates = buildCoordinateList(coordsRef.current);
    if (!coordinates) return false;
    const liveWindow = computeLiveTripWindow(
      coordsRef.current.lockedCorridor,
      coordsRef.current.userLngLat
    );
    liveWindowRef.current = liveWindow;
    windowStartAlongRef.current = liveWindow?.startAlongM ?? 0;
    setCoreWindowIsFinal(liveWindow?.isFinal ?? true);

    try {
      const avail = await StormpathMapboxNavigation.isAvailable();
      if (!avail.available) return false;

      await removeListeners();
      nativeAbandonedRef.current = false;
      corridorAdoptedRef.current = false;
      firstRouteChangedRef.current = true;
      poseHoldRef.current.reset();
      followCamRef.current.reset();
      coreRerouteHealthRef.current = {
        active: false,
        abandoned: false,
        lastProgressAtMs: null,
        lastRouteChangedAtMs: null,
      };
      setFollowCamera(null);
      setHorizonReady(false);
      setHorizonLimit(null);
      setHorizonHazards([]);

      const handles = await Promise.all([
        StormpathMapboxNavigation.addListener("progress", (e: NativeNavProgressEvent) => {
          /* Native can emit a malformed/empty payload — bail before touching
           * e.lng rather than crashing the whole progress pipeline. */
          if (!e || !Number.isFinite(e.lng) || !Number.isFinite(e.lat)) return;
          if (
            !shouldFeedNativeProgressToUi({
              abandoned: nativeAbandonedRef.current,
              corridorAdopted: corridorAdoptedRef.current,
            })
          ) {
            return;
          }
          bumpDriveDiag("coreSamples");
          coreRerouteHealthRef.current = {
            ...coreRerouteHealthRef.current,
            active: true,
            abandoned: nativeAbandonedRef.current,
            lastProgressAtMs: Date.now(),
          };
          const alongOnPlan =
            (windowStartAlongRef.current || 0) + (Number.isFinite(e.alongM) ? e.alongM : 0);
          const held = poseHoldRef.current.accept({
            lng: e.lng,
            lat: e.lat,
            alongM: alongOnPlan,
            headingDeg: e.headingDeg ?? null,
            speedMps: e.speedMps ?? null,
          });
          setPosition({
            positionLngLat: [held.pose.lng, held.pose.lat],
            alongM: held.pose.alongM,
            onRoute: e.onRoute,
            source: held.held || e.poseHeld ? "held" : "route_snap",
          });
          const nativeCam = parseNativeDriveFollowCamera(e);
          setFollowCamera(
            nativeCam ??
              followCamRef.current.next({
                lng: held.pose.lng,
                lat: held.pose.lat,
                headingDeg: held.pose.headingDeg,
                speedMps: held.pose.speedMps,
              })
          );
          const instr =
            typeof e.instruction === "string" && e.instruction.trim()
              ? e.instruction.trim()
              : null;
          const stepRem =
            e.stepRemainingM != null && Number.isFinite(e.stepRemainingM)
              ? Math.max(0, e.stepRemainingM)
              : null;
          const remainingM =
            e.remainingM != null && Number.isFinite(e.remainingM)
              ? Math.max(0, e.remainingM)
              : null;
          const durationRemainingSec =
            e.durationRemainingSec != null && Number.isFinite(e.durationRemainingSec)
              ? Math.max(0, e.durationRemainingSec)
              : null;
          const roadName =
            typeof e.currentRoadName === "string" && e.currentRoadName.trim()
              ? e.currentRoadName.trim()
              : null;
          const roadRef =
            typeof e.currentRoadRef === "string" && e.currentRoadRef.trim()
              ? e.currentRoadRef.trim()
              : null;
          setGuidance({
            stepIndex: Number.isFinite(e.stepIndex) ? e.stepIndex : 0,
            stepRemainingM: stepRem,
            remainingM,
            durationRemainingSec,
            instruction: instr,
            currentRoadName: roadName,
            currentRoadRef: roadRef,
          });
          if (e.horizonReady) {
            const mph = horizonLimitMph(e.horizonLimitMph);
            const hazards = horizonHazardsFromProgress(e.horizonHazards);
            setHorizonReady(true);
            setHorizonLimit((prev) => (prev === mph ? prev : mph));
            setHorizonHazards((prev) => (sameHorizonHazards(prev, hazards) ? prev : hazards));
          }
          const liveW = liveWindowRef.current;
          if (
            liveW &&
            !nativeRestartingRef.current &&
            !nativeStoppingRef.current &&
            shouldHandoffLiveTripWindow(liveW, alongOnPlan)
          ) {
            nativeRestartingRef.current = true;
            ownRestartPendingRef.current = true;
            void stopNative()
              .then(() => {
                startedForNavRef.current = true;
                return startNative();
              })
              .finally(() => {
                nativeRestartingRef.current = false;
              });
          }
        }),
        StormpathMapboxNavigation.addListener("routeChanged", (e: NativeNavRouteChangedEvent) => {
          if (!e) return;
          const geom = (e.geometry ?? [])
            .filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat))
            .map((p) => [p.lng, p.lat] as LngLat);
          if (geom.length < 2) return;
          const isFirst = firstRouteChangedRef.current;
          firstRouteChangedRef.current = false;
          /* Confirmed off-route: Core's new corridor IS the recovery — the same
           * line CarPlay navigates. Adopt it when it actually reaches the car;
           * the agreement check below would always reject a real detour for
           * diverging from the corridor the driver just left. Abandoned trips
           * stay DIY-owned so the two systems never fight. */
          const offRouteRecovery =
            !isFirst &&
            !nativeAbandonedRef.current &&
            offRouteConfirmedRef?.current === true &&
            shouldForceAdoptOffRouteNativeGeometry({
              candidate: geom,
              locked: coordsRef.current.lockedCorridor,
              userLngLat: coordsRef.current.userLngLat,
            });
          /* Hard lock: only the session-start emit may force (already off the
           * lock). Every mid-trip emit goes through the agreement check — a
           * divergent Core pick is rejected, never drawn. */
          const force = offRouteRecovery
            ? true
            : nativeRouteChangedShouldForce({
                isFirstRouteChanged: isFirst,
                driverAlreadyOffLockedCorridor: shouldForceAdoptOffRouteNativeGeometry({
                  candidate: geom,
                  locked: coordsRef.current.lockedCorridor,
                  userLngLat: coordsRef.current.userLngLat,
                }),
                driverPrefersAlternate: routingPreferenceRef?.current === "alternate",
              });
          const ownRestart = ownRestartPendingRef.current;
          ownRestartPendingRef.current = false;
          /* On >100 mi trips Core only navigates the live window — every emit
           * is a ~100 mi segment with no tail. Adopt it for steps/progress, but
           * swapping the drawn polyline or collapsing the plan to it stubs the
           * line at 100 mi on every view (build 664). */
          const windowed = Boolean(liveWindowRef.current && !liveWindowRef.current.isFinal);
          const adopted =
            onRouteGeometryRef.current(geom, { force, offRouteRecovery, ownRestart, windowed }) !== false;
          if (!adopted) {
            /* The candidate never reached CarPlay (native waits for commit).
             * If the car was already guiding, detach it too — otherwise its
             * banner would keep following the rejected Core corridor. */
            void StormpathMapboxNavigation.rejectGuidanceRoute().catch(() => undefined);
            /* Session-start fastest steal — keep Core alive so off-route can still reroute.
             * Mid-trip rejection is different: Core is now navigating a corridor we
             * refused to draw, so its stepIndex/instruction no longer match our step
             * list or locked line. Hand the trip to DIY (abandoned → owner=diy and
             * progress stops feeding the puck) instead of riding the stale corridor. */
            if (rejectedCoreRouteChangedOutcome(isFirst) === "abandon") {
              nativeAbandonedRef.current = true;
              coreRerouteHealthRef.current = {
                ...coreRerouteHealthRef.current,
                abandoned: true,
              };
              /* Core still runs underneath for voice/reroute, but its corridor is not
               * ours — hand the puck, banner, and steps back to DIY state. */
              setNativeNavActive(false);
              setPosition(null);
              setFollowCamera(null);
              setGuidance(null);
              setTurnSteps([]);
              void StormpathMapboxNavigation.setVoiceGuidance({ enabled: false }).catch(() => undefined);
            }
            return;
          }
          nativeAbandonedRef.current = false;
          /* Phone approved this corridor — now let the native map / CarPlay
           * swap from the last approved line to this one. */
          void StormpathMapboxNavigation.commitGuidanceRoute().catch(() => undefined);
          coreRerouteHealthRef.current = {
            ...coreRerouteHealthRef.current,
            abandoned: false,
          };
          corridorAdoptedRef.current = true;
          setGuidance(null);
          /* Core delivered a corridor. On a mid-trip emit that *is* the reroute, so
           * the DIY poll must not also call Directions for this off-route episode. */
          if (!isFirst) {
            coreRerouteHealthRef.current = {
              ...coreRerouteHealthRef.current,
              lastRouteChangedAtMs: Date.now(),
            };
          }
          setNativeNavActive(true);
          const steps = parseNativeTurnSteps(e.turnSteps);
          setTurnSteps(steps);
        }),
        StormpathMapboxNavigation.addListener("arrived", () => {
          const c = coordsRef.current;
          const w = computeLiveTripWindow(c.lockedCorridor, c.userLngLat);
          if (!isPlanDestinationArrival(c.destLngLat, c.userLngLat, w)) {
            if (nativeRestartingRef.current) return;
            nativeRestartingRef.current = true;
            ownRestartPendingRef.current = true;
            void stopNative()
              .then(() => {
                startedForNavRef.current = true;
                return startNative();
              })
              .finally(() => {
                nativeRestartingRef.current = false;
              });
            return;
          }
          noteDriveDiagNativeEnd("arrived");
          void stopNative().then(() => onSessionEndedRef.current?.("arrived"));
        }),
        StormpathMapboxNavigation.addListener("cancelled", () => {
          noteDriveDiagNativeEnd("cancelled");
          startedForNavRef.current = false;
          corridorAdoptedRef.current = false;
          setNativeNavActive(false);
          setPosition(null);
          setGuidance(null);
          setTurnSteps([]);
          onSessionEndedRef.current?.("cancelled");
        }),
        StormpathMapboxNavigation.addListener("error", (e) => {
          noteDriveDiagNativeEnd("error", e?.message);
          onSessionEndedRef.current?.("error", e?.message ?? "native guidance error");
        }),
      ]);
      listenersRef.current = handles;

      const result = await StormpathMapboxNavigation.startActiveGuidance({
        accessToken,
        coordinates,
        simulate: Boolean(simulate),
        voiceEnabled: voiceGuidanceEnabledRef.current,
        preferBackroads: preferBackroadsRef.current,
        language: guidanceLanguageRef.current,
      });
      if (!result.ok) {
        await removeListeners();
        return false;
      }
      recordMapboxUsage("navTrips");
      activeNavTargetKeyRef.current = navTargetKeyRef.current;
      setNativeNavActive(true);
      noteDriveDiagNativeStart();
      /* Brain P2: kick the corridor pack download at Go so the dead-zone
       * stretch ahead already has map + nav tiles on disk. Fire-and-forget —
       * navigation starts now, the pack fills in behind it. Gated on the native
       * map shell: with it off, the native TileStore this fills renders nothing
       * (the web map's offline tiles live in IndexedDB via offlineTileCache). */
      const lockedRoute = useTripPlanStore.getState().plan.routes[0];
      if (NATIVE_DRIVE_MAP_ENABLED && accessToken && lockedRoute?.geometry?.length) {
        void downloadTripCorridor(accessToken, lockedRoute.geometry).catch(() => undefined);
      }
      return true;
    } catch (err) {
      console.warn("[nativeNav] start failed", err);
      await removeListeners();
      setNativeNavActive(false);
      return false;
    }
  }, [accessToken, removeListeners, simulate, stopNative]);

  const pendingPrepareKey = prepareRouteKey(coords, preferBackroads, guidanceLanguage);

  /** While Rt is on screen, Core plans the locked corridor so Go does not wait a second minute. */
  useEffect(() => {
    if (!isNativeMapboxNavPlatform()) return;
    if (navigationStarted || !accessToken) return;
    if (!pendingPrepareKey || prepareKeyRef.current === pendingPrepareKey) return;
    const coordinates = buildCoordinateList(coordsRef.current);
    if (!coordinates || coordinates.length < 2) return;
    const timer = window.setTimeout(() => {
      prepareKeyRef.current = pendingPrepareKey;
      void StormpathMapboxNavigation.prepareActiveGuidance({
        accessToken,
        coordinates,
        preferBackroads: preferBackroadsRef.current,
        language: guidanceLanguageRef.current,
      }).catch(() => {
        prepareKeyRef.current = "";
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [accessToken, navigationStarted, pendingPrepareKey]);

  /** Start Core when Go flips navigationStarted; stop when trip ends. */
  useEffect(() => {
    if (!isNativeMapboxNavPlatform()) return;

    const prevNav = prevNavStartedRef.current;
    prevNavStartedRef.current = navigationStarted;

    if (!navigationStarted) {
      nativeAbandonedRef.current = false;
      corridorAdoptedRef.current = false;
      firstRouteChangedRef.current = true;
      /* Genuine trip end (true → false): bank this drive's dump and open a
       * clean window so post-trip driving doesn't merge into its counters.
       * resetDriveDiag archives first, then wipes — next Go resets anyway. */
      if (prevNav === true) resetDriveDiag();
      if (!nativeStoppingRef.current && (startedForNavRef.current || nativeNavActive)) {
        void stopNative();
      }
      return;
    }

    /* Genuine Go (false → true). Core reconnect / WebView remount must keep the trip counters
     * or About reads "0.6 s, all zeros" after a long drive. The trip-cache restore marks
     * itself — without that flag a remount looks exactly like a fresh Go and splits the
     * drive dump in two (Nov 19 field report). */
    if (prevNav === false) {
      if (consumeTripRestorePending()) {
        ensureDriveDiagStarted();
      } else {
        resetDriveDiag();
        /* The App effect notes the lock first, then this reset wipes it. Write it
         * again or About never shows fastest vs no-interstate. */
        noteDriveDiagRouteLock(preferBackroadsRef.current, true);
      }
    }

    if (nativeRestartingRef.current) return;
    if (startedForNavRef.current) return;
    startedForNavRef.current = true;
    void startNative().then((ok) => {
      if (!ok) {
        startedForNavRef.current = false;
        setNativeNavActive(false);
      }
    });
  }, [navigationStarted, startNative, stopNative, nativeNavActive]);

  /** Mid-trip Info toggle — mute/unmute Mapbox voice without restarting Core. */
  useEffect(() => {
    if (!isNativeMapboxNavPlatform() || !nativeNavActive) return;
    void StormpathMapboxNavigation.setVoiceGuidance({
      enabled: voiceGuidanceEnabled,
    }).catch(() => undefined);
  }, [voiceGuidanceEnabled, nativeNavActive]);

  useEffect(() => {
    return () => {
      void stopNative();
    };
  }, [stopNative]);

  /**
   * One-press refresh. Restarts Core without ending the trip.
   * The restarting flag keeps the effect above from starting a second session.
   */
  const restartNative = useCallback(async () => {
    if (!isNativeMapboxNavPlatform()) return false;
    if (nativeRestartingRef.current) return false;
    nativeRestartingRef.current = true;
    nativeAbandonedRef.current = false;
    try {
      /* Do not soft-stop first. That ends the CarPlay trip card and looks like
       * the phone crashed mid-drive. Swift startActiveGuidance hot-replaces an
       * active session in place and updates the car route. */
      startedForNavRef.current = true;
      const ok = await startNative();
      noteDriveDiagNativeRestart(ok);
      /* Core recomputes without our rejoin waypoints — its first emit may
       * diverge from the just-adopted corridor. The next routeChanged gets
       * the relaxed agreement tier instead of a desync reject loop. */
      if (ok) ownRestartPendingRef.current = true;
      return ok;
    } finally {
      nativeRestartingRef.current = false;
    }
  }, [startNative]);

  /**
   * Mid-trip destination/stop edit: the running Core session still targets the
   * OLD place — restart it on the new one. Runs post-render so coordsRef
   * already holds the fresh plan; the old setTimeout(0) commit could restart
   * onto stale coords and leave CarPlay routing to the previous destination.
   */
  useEffect(() => {
    if (!isNativeMapboxNavPlatform()) return;
    const key = navTargetKey ?? "";
    if (!key || key === activeNavTargetKeyRef.current) return;
    if (!navigationStarted || nativeRestartingRef.current) return;
    if (!startedForNavRef.current && !nativeNavActive) return;
    void restartNative();
  }, [navigationStarted, nativeNavActive, navTargetKey, restartNative]);

  /**
   * CarPlay mirror: push the phone's own option line to the car screen. The
   * SDK's alternative set stays hidden — it's a different route list and
   * would draw a line the phone doesn't have. Empty clears the overlay.
   */
  const carPlayAltKey = (carPlayAlternates ?? [])
    .map((l) =>
      l.length
        ? `${l.length}:${l[0]![0].toFixed(3)},${l[0]![1].toFixed(3)}:${l[l.length - 1]![0].toFixed(3)},${l[l.length - 1]![1].toFixed(3)}`
        : "0"
    )
    .join("|");
  useEffect(() => {
    if (!isNativeMapboxNavPlatform()) return;
    const lines =
      navigationStarted && nativeNavActive ? (carPlayAlternates ?? []) : [];
    noteDriveDiagCarAlt(lines.length > 0);
    void StormpathMapboxNavigation.setCarPlayAlternates({
      lines: lines.map((l) => l.map(([a, b]) => [a, b] as [number, number])),
    }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigationStarted, nativeNavActive, carPlayAltKey]);

  return {
    nativeNavActive,
    position,
    followCamera,
    /** Read by the DIY off-route poll to stay out of Core's way. */
    coreRerouteHealthRef,
    /** Live Mapbox Core banner fields (instruction + distance). */
    guidance,
    /** Live Mapbox Core turn list — same route as the blue line / voice. */
    turnSteps,
    /** False while Core is only running the next ~100 mi of a longer plan. */
    coreWindowIsFinal,
    stopNative,
    restartNative,
    /** Road-graph limit once the horizon has reported. Null means it had no sign. */
    horizonMph: horizonReady ? horizonLimit : null,
    horizonHazards: horizonReady ? horizonHazards : [],
  };
}

function sameHorizonHazards(a: HorizonHazard[], b: HorizonHazard[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.kind !== b[i]!.kind || a[i]!.text !== b[i]!.text || a[i]!.distanceM !== b[i]!.distanceM) {
      return false;
    }
  }
  return true;
}
