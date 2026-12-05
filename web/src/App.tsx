import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { getWebEnv } from "./config/env";
import { useFusedSituation } from "./hooks/useFusedSituation";
import { useSavedPlaces } from "./hooks/useSavedPlaces";
import { useSavedRoutes } from "./hooks/useSavedRoutes";
import { useRouteRecorder } from "./hooks/useRouteRecorder";
import { useSessionOdometerMeters } from "./hooks/useSessionOdometerMeters";
import { useAppLayerPrefs, shouldShowDataSaverHint } from "./hooks/useAppLayerPrefs";
import {
  useUserLocation,
  getDevLocationOverrideLngLat,
  GPS_STATE_THROTTLE_MS_NORMAL,
  GPS_STATE_THROTTLE_MS_ULTRA_LONG,
} from "./hooks/useUserLocation";
import { useDestinationSearch } from "./hooks/useDestinationSearch";
import { useNavigationPosition } from "./hooks/useNavigationPosition";
import { useNativeNavSession } from "./nav/useNativeNavSession";
import {
  continueAlongInstruction,
  driverBannerStepIndex,
  isArriveGuidanceInstruction,
} from "./nav/windowArriveGuidance";
import { shouldUseNativeDriveMapShell } from "./nav/nativeDriveMapShell";
import { allowsMapDestinationPick } from "./nav/viewModeContract";
import { useOpenWeatherNowcast } from "./hooks/useOpenWeatherNowcast";
import { useNearbyPoiTip } from "./hooks/useNearbyPoiTip";
import { useAdvisoryVoiceGuidance } from "./hooks/useAdvisoryVoiceGuidance";
import { useCarSessionPublish } from "./hooks/useCarSessionPublish";
import { useCarPlayActive } from "./hooks/useCarPlayActive";
import { useCarPlaySessionPair } from "./hooks/useCarPlaySessionPair";
import { useCarPlayHazardAlerts } from "./hooks/useCarPlayHazardAlerts";
import { attachCarPlayGuidance, detachCarPlayGuidance } from "./services/carSessionPublish";
import { noteTripCompletedForReview } from "./review/reviewPrompt";
import { CarPlayCompanionView } from "./ui/CarPlayCompanionView";
import { pickAdvisoryVoiceLine } from "./nav/advisoryVoice";
import { SPEED_LIMIT_DISPLAY_ENABLED } from "./nav/postedSpeed";
import { formatRadarSampleAge } from "./hooks/useRadarBandsAlongRoute";
import { isAppVoiceHeld, subscribeAppVoiceHold } from "./grok/assistantFloor";
import { useJamHop } from "./nav/useJamHop";
import { JamHopBanner } from "./ui/JamHopBanner";
import { useTrafficOverlayFetch } from "./hooks/useTrafficOverlayFetch";
import { resolveNavigationRouteIds } from "./nav/navigationRouteFocus";
import { useRouteSelectionFlow } from "./nav/useRouteSelectionFlow";
import { planAfterSoftRestartLock } from "./nav/softRestartPlan";
import { isReverseDepartGeometry } from "./nav/detourRejoin";
import { runTripRefresh, shouldRunTripRefresh } from "./nav/tripRefresh";
import {
  loadReturnTripLeg,
  shortenReturnTripLabel,
  type ReturnTripLeg,
} from "./nav/returnTripLeg";
import type { LngLat } from "./nav/types";
import { stormyFactsFromImpacts, stormyRoadRefs } from "./stormy/stormySituation";
import { pickSuggestedActive, scoreTrip } from "./scoring/scoreRoutes";
import { useAppForeground } from "./hooks/useAppForeground";
import { useIdleAppExit } from "./nav/idleAppExit";
import { useTollAvoidFlow } from "./nav/useTollAvoidFlow";
import {
  getNwsPollIntervalMs,
  isDataSaverMode,
  isLongTripRoute,
  isUltraLongTripRoute,
  quantizeRouteAlongForHeavyUi,
} from "./utils/dataSaver";
import {
  trafficCongestionAnchorFraction,
} from "./services/mapboxDirectionsTraffic";
import {
  closestAlongRouteMeters,
  projectAlongRouteContinuous,
  pointAtAlongMeters,
  polylineLengthMeters,
} from "./nav/routeGeometry";
import {
  selectNextDriveHazardItem,
  type DriveHazardQueueInput,
} from "./nav/driveHazardTicker";
import { routeImpactToRouteAlert } from "./nav/routeImpacts";
import { useAlternateRelease } from "./nav/useAlternateRelease";
import { extraNavigatingAlternateIds } from "./nav/mergePlanRoutes";
import { fartherAlongMeters, stablePlanRoutesKey } from "./nav/tripNavDisplay";
import { useTripNavDisplayHealth } from "./nav/useTripNavDisplayHealth";
import { useTripSurfaceRecovery } from "./nav/useTripSurfaceRecovery";
import { useLiveTrafficHealth } from "./nav/useLiveTrafficHealth";
import { useDriveCameraHealth } from "./ui/useDriveCameraHealth";
import { useFieldSupervisor } from "./monitoring/useFieldSupervisor";
import { useDriveSubsystemFlags } from "./monitoring/useDriveSubsystemFlags";
import { computeRadarMapOverlayOn, isDriveNavMode } from "./nav/navResourceBudget";
import { useRouteAheadDerivations } from "./nav/useRouteAheadDerivations";
import { useProgressCalloutPanel } from "./nav/useProgressCalloutPanel";
import { useNavAlternateRouteRefresh } from "./nav/useNavAlternateRouteRefresh";
import { useRefreshAlternateRoutes } from "./nav/useRefreshAlternateRoutes";
import { useProgressRailChrome } from "./nav/useProgressRailChrome";
import { useRoutePickItems } from "./nav/buildRoutePickItems";
import { useDriveEtaLabels } from "./nav/useDriveEtaLabels";
import {
  noteDriveDiagAlt,
  noteDriveDiagDoubledBack,
  noteDriveDiagGeom,
  noteDriveDiagRouteLock,
  noteDriveDiagRoutePick,
  noteDriveDiagYou,
  noteSpeedLimitForDiag,
  setDriveDiagLiveLengthM,
  setDriveDiagRouteLengthM,
  setDriveDiagWxDiag,
} from "./nav/driveDiagnostics";
import { routeDoublesBack, routeInitialHeadAwayLoop } from "./nav/routeDoublesBack";
import {
  routingPreferenceForLockedRoute,
  type RoutingPreference,
} from "./nav/routePreference";
import { useSeriousHazardAutoFly } from "./nav/useSeriousHazardAutoFly";
import { isDriveOffRouteForwardFraming, lockedRouteShouldAvoidMotorway } from "./nav/driveAlwaysAhead";
import {
  nativeGeometryApplyPolicy,
  rerouteAsksForTurnAlreadyMissed,
  routeGeometryAgreesWithLocked,
  shouldAdoptNativeRouteGeometry,
  shouldReplaceGoPolylineOnNativeAdopt,
} from "./nav/lockedRouteGeometryGuard";
import { isSavedRoutePlanId } from "./nav/planFromSavedRoute";
import { unifiedTrafficNarrative } from "./nav/trafficNarrative";
import {
  TRAFFIC_BYPASS_ENABLED,
} from "./nav/constants";
import { useRouteWeatherPipeline } from "./forecast/useRouteWeatherPipeline";
import type { TrafficOverlay } from "./situation/fusedSnapshot";
import type { MapViewMode } from "./ui/driveMapTypes";
import { stormpathVersionLabel } from "./appVersion";
import { applyLayerStartupMigrations } from "./layerStartupPrefs";
import { AppMapStage } from "./ui/AppMapStage";
import { buildAppShellClassName, buildAppShellStyle } from "./ui/appShellChrome";

const SavedDestinationsDrawer = lazy(() =>
  import("./ui/SavedDestinationsDrawer").then((m) => ({ default: m.SavedDestinationsDrawer }))
);
import type { SearchSuggestion } from "./ui/SearchBar";
import { AppBottomChrome } from "./ui/AppBottomChrome";
import { AppAboutSheetHost } from "./ui/AppAboutSheetHost";
import { ToolsSheet } from "./ui/ToolsSheet";
import { TripBriefingSheet } from "./ui/TripBriefingSheet";
import { useTripBriefing } from "./forecast/useTripBriefing";
import { useStormyAct } from "./stormy/useStormyAct";
import type { EtaShareData } from "./ui/etaShareCard";
import {
  currentNavTarget,
  remainingViaStops,
} from "./nav/routeWaypoints";
import {
  isFullSlotPermutation,
  reconcileSlotOrderWithPlan,
} from "./nav/routeSlotOrder";
import { useDebouncedBusyLabel } from "./hooks/useDebouncedBusyLabel";
import { buildAdvisoryRoadDetailRows } from "./ui/buildAdvisoryRoadDetailRows";
import { PendingSaveSheets } from "./ui/PendingSaveSheets";
import { AppStatusBanners } from "./ui/AppStatusBanners";
import { useDemoBypassPlayback } from "./nav/useDemoBypassPlayback";
import { useDriveApproachBanner } from "./nav/useDriveApproachBanner";
import { useDriveMapOverlays } from "./nav/useDriveMapOverlays";
import { focusGeometryForDotMatch } from "./nav/dotMarkerMap";
import { useTrafficBypassFlow } from "./nav/useTrafficBypassFlow";
import { useSavedTripActions, useRecordedSaveLabels } from "./hooks/useSavedTripActions";
import { useAdvisoryInteractions } from "./hooks/useAdvisoryInteractions";
import { usePayTierSession } from "./hooks/usePayTierSession";
import { AppHazardSheetsHost } from "./ui/AppHazardSheetsHost";
import { AppProgressRail } from "./ui/AppProgressRail";
import { wxLanesDebug } from "./ui/RouteWxLanes";
import { AppTopNavCluster } from "./ui/AppTopNavCluster";
import { DriveHazardTicker } from "./ui/DriveHazardTicker";
import { LandscapeHazardPanel } from "./ui/LandscapeHazardPanel";
import { LandscapeInfoPip } from "./ui/LandscapeInfoPip";
import { CollapsiblePanelSection } from "./ui/CollapsiblePanelSection";

import { Coachmarks } from "./ui/Coachmarks";
import { resetAllCoachmarks } from "./ui/coachmarks/firstLaunchSteps";
import { FirstOpenStudio, firstOpenStudioActive } from "./ui/studio/FirstOpenStudio";
import { pointAlongPolyline } from "./ui/geometryAlong";
import type { NormalizedWeatherAlert } from "./weatherAlerts/types";
import { useBasicAdMobBanner } from "./hooks/useBasicAdMobBanner";
import { useFrequentRouteLearning } from "./hooks/useFrequentRouteLearning";
import { usePersonalForkNav } from "./hooks/usePersonalForkNav";
import { isPersonalForkRouteId } from "./personalForks";
import { useAppMapChromeProps } from "./ui/useAppMapChromeProps";
import {
  readHomeMapFraming,
  type HomeMapFraming,
} from "./map/homeMapFraming";
import {
  readHomePuckFollow,
  writeHomePuckFollow,
  type HomePuckFollowMode,
} from "./map/homePuckFollow";
import { readHomePreloadEnabled } from "./map/homePreloadRegion";
import {
  ACTIVITY_MIN_SAMPLES_RANK,
  ACTIVITY_SAMPLES_UPDATED_EVENT,
  rankSearchSuggestionsByTrailCentroid,
} from "./frequentRoutes/activitySamples";
import {
  learnedMatchToNavRoute,
  matchLearnedPlanRoute,
} from "./frequentRoutes/planRouteOffer";
import { useActivityTrailMap } from "./hooks/useActivityTrailMap";
import { BYPASS_HEAVY_DELAY_MINUTES } from "./nav/constants";
import { useActiveTripCache } from "./nav/useActiveTripCache";
import { computeDriveRouteBearing } from "./nav/computeDriveRouteBearing";
import { displayedPostedSpeedMph } from "./nav/postedSpeedSanity";
import { useForecastPlaceLabel } from "./hooks/useForecastPlaceLabel";
import { useBasemapNight } from "./hooks/useBasemapNight";
import {
  type TrafficBypassCompareState,
  useRouteCompareStore,
} from "./state/routeCompareStore";
import { useComputeRoutes } from "./nav/useComputeRoutes";
import { useHazardBypass } from "./nav/useHazardBypass";
import { usePendingRouteRetry } from "./nav/usePendingRouteRetry";
import { usePendingRouteStore } from "./state/pendingRouteStore";
import { useTripLifecycle } from "./nav/useTripLifecycle";
import { useOffRouteNavigation } from "./nav/useOffRouteNavigation";
import { useStormCorridorPolling } from "./nav/useStormCorridorPolling";
import { useWeatherKitAlerts } from "./nav/useWeatherKitAlerts";
import { useArrivalDetection } from "./nav/useArrivalDetection";
import { useMapboxTrafficLineSnap } from "./nav/useMapboxTrafficLineSnap";
import { mapMatchingBuildAllowed } from "./services/mapboxMapMatching";
import { useNavigationGuidance } from "./nav/useNavigationGuidance";
import { applyPuckColor } from "./ui/puckColor";
import { useSettingsStore } from "./state/settingsStore";
import { roadUsesMiles } from "./utils/displayUnits";
import { resolveGuidanceLanguage, weatherKitLanguageTag } from "./utils/guidanceLanguage";
import { setMapboxSearchLanguage } from "./services/mapboxSearchBox";
import { setWeatherKitLanguage } from "./services/weatherKitClient";
import { isWeatherKitTokenBlocked } from "./services/weatherKitAuth";
import { useRouteCompareActions } from "./state/useRouteCompareActions";
import { useTripPlanStore } from "./state/tripPlanStore";
import { useUiStore } from "./state/uiStore";
import { useWeatherStore } from "./state/weatherStore";
import { safeStorage } from "./storage/safeStorage";
import {
  loadPreferredAreaRouteMap,
  type PreferredAreaRouteMap,
} from "./preferredAreaRoutes";
import "./App.css";

/* `PendingSave` lives in `state/uiStore.ts` (Phase 4e5a). The type is exported from there
 * for future consumers; App.tsx no longer references it directly because the `useState<…>`
 * annotation moved into the store. */

/** Route mode: refresh B/C alternates only (primary leg unchanged). */

export default function App() {
  applyLayerStartupMigrations();
  const env = useMemo(() => getWebEnv(), []);
  const {
    payTierProbeKey,
    reprobePayTier,
    isPlus,
    savedPlacesMax,
    savedRoutesMax,
    tollBypassEnabled,
    advisoryPromoLines,
    basicStatusPanelPromos,
    demoBypassTrafficJamPlus,
    demoBypassTrafficJamPlusRef,
    payFrequentRoutes,
    tierLabel,
    isOnline,
  } = usePayTierSession({ env });
  /* Settings now live in `useSettingsStore` (Phase 4a). Local names are kept identical so the
   * ~50 read sites and the AboutSheet wiring stay unchanged; the store handles persistence to
   * Capacitor Preferences via `safeStorage` so the per-flag persistence useEffects below could
   * disappear. Any *side-effects* on toggle (clearing storm state, setting overlay = undefined,
   * etc.) stay in App-owned useEffects because they touch App-owned refs/state. */
  const settingGpsHighRefreshEnabled = useSettingsStore((s) => s.gpsHighRefreshEnabled);
  const settingMapMatchingEnabled = useSettingsStore((s) => s.mapMatchingEnabled);
  /** Landscape / side view only — CSS mirrors chrome when "left"; portrait ignores */
  const settingLandscapeSideHand = useSettingsStore((s) => s.landscapeSideHand);
  const settingPuckColor = useSettingsStore((s) => s.puckColor);
  useEffect(() => {
    applyPuckColor(settingPuckColor);
  }, [settingPuckColor]);
  /* Phase 4e3: the About sheet is the only consumer of the individual `setSettingX` setters.
   * `applySettings` writes through all 8 fields in one batched store update and runs each
   * persistence side once. Per-toggle handlers elsewhere (toolbar Radar overlay, etc.) operate
   * on App-owned state (`showRadar`), not on the persistent settings, so they don't need the
   * individual setters either. */
  const tripPlanForGps = useTripPlanStore((s) => s.plan);
  const navActiveForGps = useTripPlanStore((s) => s.navigationStarted);
  const maxRouteLenForGps = useMemo(() => {
    let max = 0;
    for (const r of tripPlanForGps.routes) {
      if (r.geometry && r.geometry.length >= 2) {
        max = Math.max(max, polylineLengthMeters(r.geometry));
      }
    }
    return max;
  }, [tripPlanForGps.routes]);
  const gpsStateThrottleMs =
    navActiveForGps && isUltraLongTripRoute(maxRouteLenForGps)
      ? GPS_STATE_THROTTLE_MS_ULTRA_LONG
      : navActiveForGps
        ? 200
        : GPS_STATE_THROTTLE_MS_NORMAL;
  const appForeground = useAppForeground();
  useIdleAppExit(navActiveForGps, appForeground);
  const {
    lngLat: userLngLat,
    heading,
    speedMps,
    error: locationError,
    fixSource: locationFixSource,
    liveLngLatRef,
    liveHeadingRef,
    liveSpeedMpsRef,
  } = useUserLocation(appForeground || navActiveForGps, {
    highRefresh: settingGpsHighRefreshEnabled,
    stateUpdateThrottleMs: gpsStateThrottleMs,
  });
  const devLocOverrideLngLat = import.meta.env.DEV ? getDevLocationOverrideLngLat() : null;
  const userLngLatRef = useRef(userLngLat);
  userLngLatRef.current = userLngLat;
  const speedMpsRef = useRef(speedMps);
  speedMpsRef.current = speedMps;
  const headingRef = useRef(heading);
  headingRef.current = heading;

  const {
    clusters: learnedCorridorClusters,
    learnEnabled,
    setLearnEnabled,
    dismissCluster,
    recordLearnedTrip,
    resetTripLearningMachine,
    flushActiveLearnedTrip,
  } = useFrequentRouteLearning({
    payUnlocked: payFrequentRoutes,
    userLngLat,
    speedMps,
    mapboxToken: env.mapboxToken,
  });

  const navGoStartedAtRef = useRef<number | null>(null);
  const navGoGeometryRef = useRef<LngLat[] | null>(null);
  /** Confirmed off-route latch mirrored for the native session — while true, a
   * mid-trip Core reroute that reaches the driver adopts as the recovery. */
  const offRouteConfirmedRef = useRef(false);
  /** Set each render to the off-route hook's notifyCoreRouteChange — defined
   * below useNativeNavSession, so the route-geometry callback reaches it via ref. */
  const offRouteConsentRef = useRef<((prev: LngLat[], next: LngLat[]) => void) | null>(null);
  /** Planned main at Go — kept even after committing a personal fork (for fork learning). */
  const navPlannedMainGeometryRef = useRef<LngLat[] | null>(null);
  /** Full step geometry for guidance math — separate from display-tier plan state. */
  const navigationGuidanceGeometryRef = useRef<LngLat[] | null>(null);
  const [guidanceGeometryEpoch, setGuidanceGeometryEpoch] = useState(0);
  const [alongHoldResetKey, setAlongHoldResetKey] = useState(0);
  /** Route id locked at Go — guidance follows this until the driver explicitly switches legs. */
  const lockedNavigationRouteIdRef = useRef<string | null>(null);
  const routingPreferenceRef = useRef<RoutingPreference>("fastest");
  const navPreferenceArmedRef = useRef(false);
  /** Suppress off-route rejoin while on a learned "Your route" fork. */
  const onPersonalForkRef = useRef(false);

  const ACTIVITY_TRAIL_MAP_LS = "stormpath-activity-trail-map-on";
  const [activityTrailMapOn, setActivityTrailMapOn] = useState(() => {
    return safeStorage.get(ACTIVITY_TRAIL_MAP_LS) === "1";
  });
  const [homeMapFraming, setHomeMapFraming] = useState<HomeMapFraming>(() => readHomeMapFraming());
  const [homePuckFollow, setHomePuckFollow] = useState<HomePuckFollowMode>(() => readHomePuckFollow());
  const [homePreloadEnabled, setHomePreloadEnabled] = useState(() => readHomePreloadEnabled());
  const [activityTrailTick, setActivityTrailTick] = useState(0);
  useEffect(() => {
    const on = () => setActivityTrailTick((n) => n + 1);
    window.addEventListener(ACTIVITY_SAMPLES_UPDATED_EVENT, on);
    return () => window.removeEventListener(ACTIVITY_SAMPLES_UPDATED_EVENT, on);
  }, []);

  const rankSearchSuggestionsWithTrail = useCallback(
    (items: SearchSuggestion[]) =>
      rankSearchSuggestionsByTrailCentroid(items, Boolean(isPlus && learnEnabled), ACTIVITY_MIN_SAMPLES_RANK),
    [isPlus, learnEnabled]
  );

  /** Map (Mp) follow: street-level on the puck while navigating — not route-wide Rt framing. */
  const topdownZoomRef = useRef(16);

  const { places: savedPlaces, showOnMap, setShowOnMap, addPlace, updateName, removePlace, canAddPlace } =
    useSavedPlaces(savedPlacesMax);
  const {
    routes: savedTripRoutes,
    addRoute: addSavedTripRoute,
    updateName: updateSavedTripRouteName,
    removeRoute: removeSavedTripRoute,
    canAddRoute,
  } = useSavedRoutes(savedRoutesMax);

  const {
    active: recordingActive,
    pointCount: recordingPointCount,
    lengthMeters: recordingLengthM,
    pathPreview: recordingPathPreview,
    start: startRouteRecording,
    ingest: ingestRouteSample,
    discard: discardRouteRecording,
    tryFinishRecording,
  } = useRouteRecorder();
  /* Ephemeral overlay state lives in `useUiStore` (Phase 4e5a). Local names + setter
   * signatures preserved so the dozens of read/setter sites in this file stay unchanged.
   * `dismissAllOverlays()` from the store collapses 11 setter calls into a single batched
   * update — used by the route-compare dismiss helper. */
  const pendingSave = useUiStore((s) => s.pendingSave);
  const setPendingSave = useUiStore((s) => s.setPendingSave);
  const aboutOpen = useUiStore((s) => s.aboutOpen);
  const setAboutOpen = useUiStore((s) => s.setAboutOpen);
  const toolsOpen = useUiStore((s) => s.toolsOpen);
  const setToolsOpen = useUiStore((s) => s.setToolsOpen);
  /** Bumps DriveMap to hard-snap follow-cam after sheets / background. */
  const [followCamResyncKey, setFollowCamResyncKey] = useState(0);
  const lastTripRefreshAtMsRef = useRef(0);
  /* Contextual one-shot coachmarks — the {@link Coachmarks} component watches for its
   * tracked targets to become visible and pops a single "Tip" card next to each the first
   * time the user encounters it. Persistence + queue logic live entirely in that component;
   * App.tsx just owns the replay-key bump used by About → Help → Replay quick tour. */
  const [coachmarksReplayKey, setCoachmarksReplayKey] = useState(0);
  /* First-open studio (?studio=firstopen) — review harness for the opening
   * sequence; replaces the live coachmark queue while open. */
  const [firstOpenStudioOpen, setFirstOpenStudioOpen] = useState(() => firstOpenStudioActive());
  const handleReplayCoachmarks = () => {
    resetAllCoachmarks();
    setAboutOpen(false);
    /* Bump on next tick so the About sheet's exit animation has started before the queue
     * begins measuring elements (avoids the queue picking the About sheet's own contents
     * as a "visible target"). */
    window.setTimeout(() => setCoachmarksReplayKey((k) => k + 1), 350);
  };

  /** Never persisted — each route session starts closed; cleared when the plan changes or the trip is stopped. */
  const progressCalloutsOpen = useUiStore((s) => s.progressCalloutsOpen);
  const setProgressCalloutsOpen = useUiStore((s) => s.setProgressCalloutsOpen);
  const progressCalloutDetailScrollRef = useRef<HTMLDivElement | null>(null);

  const sheetsWereOpenRef = useRef(false);
  useEffect(() => {
    /* About is a full sheet that can change the map box. Route info is a fixed
     * overlay — resyncing on close was the blur/route-hop when returning to the map. */
    if (sheetsWereOpenRef.current && !aboutOpen && navActiveForGps) {
      window.setTimeout(() => setFollowCamResyncKey((k) => k + 1), 80);
    }
    sheetsWereOpenRef.current = aboutOpen;
  }, [aboutOpen, navActiveForGps]);

  /* Settings (persisted) — toggles that actually reduce background API calls.
   * Sourced from `useSettingsStore` (Phase 4a). Individual `setSettingX` selectors were
   * dropped in Phase 4e3 — the only consumer (About sheet) now goes through `applySettings`. */
  const settingStormEnabled = useSettingsStore((s) => s.stormEnabled);
  const settingTrafficEnabled = useSettingsStore((s) => s.trafficEnabled);
  const settingWeatherHintsEnabled = useSettingsStore((s) => s.weatherHintsEnabled);
  const settingAutoRerouteEnabled = useSettingsStore((s) => s.autoRerouteEnabled);
  const isPlusRef = useRef(isPlus);
  isPlusRef.current = isPlus;
  const settingRadarEnabled = useSettingsStore((s) => s.radarEnabled);
  const settingDataSaverEnabled = useSettingsStore((s) => s.dataSaverEnabled);
  const dataSaverHintDismissed = useSettingsStore((s) => s.dataSaverHintDismissed);
  const dismissDataSaverHintAction = useSettingsStore((s) => s.dismissDataSaverHint);
  const navigationMatchGeometryRef = useRef<LngLat[] | undefined>(undefined);
  const dataSaverMode = isDataSaverMode(settingDataSaverEnabled);

  const settingVoiceLevel = useSettingsStore((s) => s.voiceLevel);
  const settingVoiceOn = settingVoiceLevel !== "off";
  const appVoiceHeld = useSyncExternalStore(subscribeAppVoiceHold, isAppVoiceHeld, () => false);
  const settingGuidanceLanguage = useSettingsStore((s) => s.guidanceLanguage);
  const guidanceLanguageCode = resolveGuidanceLanguage(settingGuidanceLanguage);
  useEffect(() => {
    setMapboxSearchLanguage(guidanceLanguageCode);
    setWeatherKitLanguage(weatherKitLanguageTag(guidanceLanguageCode));
  }, [guidanceLanguageCode]);
  /* Storm/advisory state lives in `useWeatherStore` (Phase 4d). Local names + setter
   * signatures preserved so the ~40 read/setter sites in this file are unchanged. The store
   * action for `setStormBarExpanded` writes through to `safeStorage` so persistence and React
   * state can't drift; `collapseStormBarTransient` covers the route-compare dismiss case that
   * must NOT persist. */
  const stormCorridorAlerts = useWeatherStore((s) => s.stormCorridorAlerts);
  const setStormCorridorAlerts = useWeatherStore((s) => s.setStormCorridorAlerts);
  const setStormOverlapping = useWeatherStore((s) => s.setStormOverlapping);
  const stormMapGeoJson = useWeatherStore((s) => s.stormMapGeoJson);
  const setStormMapGeoJson = useWeatherStore((s) => s.setStormMapGeoJson);
  /** True once we have polygons or corridor alerts; avoids flashing "Loading NWS" on refresh. */
  const stormMapHasDisplayableRef = useRef(false);
  const stormCorridorAlertsRef = useRef(stormCorridorAlerts);
  stormCorridorAlertsRef.current = stormCorridorAlerts;
  const stormLoading = useWeatherStore((s) => s.stormLoading);
  const setStormLoading = useWeatherStore((s) => s.setStormLoading);
  const setStormError = useWeatherStore((s) => s.setStormError);
  const stormBarExpanded = useWeatherStore((s) => s.stormBarExpanded);
  const setStormBarExpanded = useWeatherStore((s) => s.setStormBarExpanded);
  /* `collapseStormBarTransient` is consumed inside `useRouteCompareActions` directly; App.tsx
   * no longer needs to subscribe to it. */
  /**
   * Baseline advisory stream:
   * - Basic: follows Storm setting.
   * - Plus: keep life-safety alerts/messages available even when Plus detail toggles are off.
   */
  const advisoryLifeSafetyOn = useMemo(
    () => env.stormAdvisoryEnabled,
    [env.stormAdvisoryEnabled]
  );
  /** Full Plus detail stream (all NWS + extended scroll content) when Storm is enabled. */
  const advisoryPlusDetailOn = useMemo(
    () => isPlus && settingStormEnabled,
    [isPlus, settingStormEnabled]
  );
  /** Passed into Mapbox routing — leg C may use an NWS-informed waypoint detour (Plus + Storm on). */
  const stormAlertsForRouting = useMemo((): NormalizedWeatherAlert[] | undefined => {
    if (!isPlus || !settingStormEnabled || stormCorridorAlerts.length === 0) return undefined;
    return stormCorridorAlerts;
  }, [isPlus, settingStormEnabled, stormCorridorAlerts]);
  /* Trip-plan + view-mode + destination state lives in `useTripPlanStore` (Phase 4b).
   * Local names + setter signatures match the prior `useState` API exactly so the ~120 read
   * sites and ~30 setter call sites in this file are unchanged. */
  const plan = useTripPlanStore((s) => s.plan);
  const setPlan = useTripPlanStore((s) => s.setPlan);
  const destLngLat = useTripPlanStore((s) => s.destLngLat);
  const setDestLngLat = useTripPlanStore((s) => s.setDestLngLat);
  const destinationLabel = useTripPlanStore((s) => s.destinationLabel);
  const setDestinationLabel = useTripPlanStore((s) => s.setDestinationLabel);
  const viaStops = useTripPlanStore((s) => s.viaStops);
  const activeViaIndex = useTripPlanStore((s) => s.activeViaIndex);
  const searchExpanded = useUiStore((s) => s.searchExpanded);
  const setSearchExpanded = useUiStore((s) => s.setSearchExpanded);
  /** Bumped on Stop/clear — in-flight route fetches must not call setPlan after the user cleared the trip. */
  const routeGraphEpochRef = useRef(0);
  /** Cancels the active primary Directions request when the user starts a new route, reroutes, or clears. */
  const routeMainFetchAbortRef = useRef<AbortController | null>(null);
  /** B/C refresh while driving — separate from {@link routeMainFetchAbortRef} so it does not cancel a new trip build. */
  const altRoutesFetchAbortRef = useRef<AbortController | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);
  const routingRef = useRef(routing);
  routingRef.current = routing;

  /** B/C leg refresh — must not flip global `routing` (advisory shows "Planning your route…"). */
  const altRoutesRefreshInFlightRef = useRef(false);
  const [tapHint, setTapHint] = useState<string | null>(null);
  const [returnTripLeg, setReturnTripLeg] = useState<ReturnTripLeg | null>(() => loadReturnTripLeg());
  const [fitTrigger, setFitTrigger] = useState(0);
  const [recenterPlanningPuckTick, setRecenterPlanningPuckTick] = useState(0);
  const navigationStarted = useTripPlanStore((s) => s.navigationStarted);
  const pendingRoute = usePendingRouteStore((s) => s.pending);
  const setNavigationStarted = useTripPlanStore((s) => s.setNavigationStarted);
  const navigationStartedRef = useRef(navigationStarted);
  navigationStartedRef.current = navigationStarted;
  /** Updated once CarPlay presence is known (companion + orphan cleanup). */
  const carPlayConnectedRef = useRef(false);
  const userAlongGuidanceMRef = useRef(0);
  const guidanceRouteGeomRef = useRef<LngLat[] | null>(null);
  const guidanceRouteLengthMRef = useRef(0);
  const navigationPositionLngLatRef = useRef<LngLat | null>(null);

  const destLngLatRef = useRef(destLngLat);
  destLngLatRef.current = destLngLat;
  const viaStopsRef = useRef(viaStops);
  viaStopsRef.current = viaStops;
  /** Late-bound mid-trip replan commit — useDestinationSearch fires it after a
   * successful stop/destination replan; assigned once native guidance exists. */
  const navReplanCommitRef = useRef<(() => void) | null>(null);
  const fireNavReplanCommit = useCallback(() => {
    navReplanCommitRef.current?.();
  }, []);
  const activeViaIndexRef = useRef(activeViaIndex);
  activeViaIndexRef.current = activeViaIndex;
  const destinationLabelRef = useRef(destinationLabel);
  destinationLabelRef.current = destinationLabel;
  const navTargetLngLat = useMemo(
    () => currentNavTarget(viaStops, activeViaIndex, destLngLat),
    [viaStops, activeViaIndex, destLngLat]
  );
  const navTargetRef = useRef(navTargetLngLat);
  navTargetRef.current = navTargetLngLat;
  /* Identity of the driver's intended target — final destination + FULL via
   * list (not remaining, so arriving at a stop doesn't retrigger). A mid-trip
   * edit restarts Core on the new target inside useNativeNavSession. */
  const navTargetKey = useMemo(() => {
    if (!destLngLat) return "";
    const vias = viaStops
      .map((s) => `${s.lngLat[0].toFixed(5)},${s.lngLat[1].toFixed(5)}`)
      .join(";");
    return `${destLngLat[0].toFixed(5)},${destLngLat[1].toFixed(5)}|${vias}`;
  }, [destLngLat, viaStops]);
  const viewMode = useTripPlanStore((s) => s.viewMode);
  const setViewMode = useTripPlanStore((s) => s.setViewMode);
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const hazardBypassViewRef = useRef<(next: MapViewMode) => void>(() => {});
  const handleViewModeChange = useCallback(
    (next: MapViewMode) => {
      hazardBypassViewRef.current(next);
      setViewMode(next);
    },
    [setViewMode]
  );
  /* `viewModeBeforeTrafficBypass` moved into `state/uiStore.ts` (Phase 4e5a) as a module-local
   * imperative variable + thin getter/setter — same pattern as `tollCompareContext` in 4c.
   * The route-compare cancel/confirm handlers read it once via `getViewModeBeforeTrafficBypass()`
   * and clear it via `setViewModeBeforeTrafficBypass(null)`. */

  const driveModeUi = isDriveNavMode(navigationStarted, viewMode);
  /** Third-party AdMob only — house promos (Plus upsell / tips) live in StormAdvisoryBar. */
  const basicAdBanner = useBasicAdMobBanner({
    enabled: !isPlus,
    navigationStarted,
    stormBarExpanded,
  });
  /** NWS polygons + fetches follow About → NWS everywhere (including drive — no auto-on). */
  const savedDrawerOpen = useUiStore((s) => s.savedDrawerOpen);
  const setSavedDrawerOpen = useUiStore((s) => s.setSavedDrawerOpen);
  const [bypassBusy, setBypassBusy] = useState(false);
  /* Compare panel state lives in `useRouteCompareStore` (Phase 4c). Local names + setter
   * signature preserved so the ~30 reads / setters in this file are unchanged. */
  const trafficBypassCompare = useRouteCompareStore((s) => s.trafficBypassCompare);
  const setTrafficBypassCompare = useRouteCompareStore((s) => s.setTrafficBypassCompare);
  const trafficBypassCompareRef = useRef<TrafficBypassCompareState | null>(null);
  trafficBypassCompareRef.current = trafficBypassCompare;
  const [demoPlaybackAlongM, setDemoPlaybackAlongM] = useState<number | null>(null);
  /** When true, demo puck glides along the active leg at ~posted limit speed (`?demo=bypass` + Plus). */
  const [demoPlaybackPlaying, setDemoPlaybackPlaying] = useState(false);
  /** When true, fabricate a fake reroute-eligible impact ~1.4 mi ahead so the approach banner appears
   *  for testing — only honored under `?demo=bypass` + Plus + navigating. Tapping the banner in this
   *  mode opens the mock compare panel (no Mapbox network call). */
  const demoApproachBannerOn = useUiStore((s) => s.demoApproachBannerOn);
  const setDemoApproachBannerOn = useUiStore((s) => s.setDemoApproachBannerOn);
  const demoCloseHazardOn = useUiStore((s) => s.demoCloseHazardOn);
  const setDemoCloseHazardOn = useUiStore((s) => s.setDemoCloseHazardOn);
  /** At destination, stationary + no interaction → clearRoute; foreground idle timer only (not on app resume). */
  const [trafficOverlay, setTrafficOverlay] = useState<TrafficOverlay | undefined>(undefined);
  const trafficOverlayRef = useRef(trafficOverlay);
  trafficOverlayRef.current = trafficOverlay;
  const [trafficFetchDone, setTrafficFetchDone] = useState(true);
  const setMapFocus = useUiStore((s) => s.setMapFocus);
  /** Map bearing in drive mode — compass above the info button. */
  const [driveMapBearingDeg, setDriveMapBearingDeg] = useState<number | null>(null);
  /** Live camera bearing for the follow-cam health watchdog (see useDriveCameraHealth below). */
  const driveMapBearingDegRef = useRef(driveMapBearingDeg);
  driveMapBearingDegRef.current = driveMapBearingDeg;
  /** Last course-over-ground from DriveMap — Jeff uses this when its own poll gap is too short. */
  const driveLastTravelBearingDegRef = useRef<number | null>(null);
  /** Puck pixel drift from the fixed drive yard-line — Jeff re-pins when the map freezes. */
  const drivePuckAnchorDriftPxRef = useRef<number | null>(null);
  const routeHazardSheet = useUiStore((s) => s.routeHazardSheet);
  const setRouteHazardSheet = useUiStore((s) => s.setRouteHazardSheet);
  const setActiveDotMarkerId = useUiStore((s) => s.setActiveDotMarkerId);
  const [tollAvoidBusy, setTollAvoidBusy] = useState(false);
  const [tollAvoidFailureNote, setTollAvoidFailureNote] = useState<string | null>(null);
  const tollAcceptedRouteIdsRef = useRef<Set<string>>(new Set());
  const pendingGoAfterTollRef = useRef(false);
  const { showRadar, setShowRadar } = useAppLayerPrefs({
    navigationStarted,
    settingTrafficEnabled,
    settingRadarEnabled,
    setTrafficOverlay,
  });
  /** Radar visible in Route/Map only — paused in drive and when backgrounded. */
  const radarMapOverlayOn = computeRadarMapOverlayOn(showRadar, driveModeUi, appForeground);
  const [radarFrameUtcSec, setRadarFrameUtcSec] = useState<number | null>(null);
  const seriousHazardAutoFlewRef = useRef<Set<string>>(new Set());
  const [safetyAck, setSafetyAck] = useState(() => {
    return safeStorage.get("stormpath-safety-ack-v1") === "1";
  });
  const routeSlotOrder = useTripPlanStore((s) => s.routeSlotOrder);
  const setRouteSlotOrder = useTripPlanStore((s) => s.setRouteSlotOrder);
  const previewLegIndex = useTripPlanStore((s) => s.previewLegIndex);
  const setPreviewLegIndex = useTripPlanStore((s) => s.setPreviewLegIndex);

  const preferredAreaRouteMapRef = useRef<PreferredAreaRouteMap>(loadPreferredAreaRouteMap());

  const resetNavigationPlanning = useCallback(() => {
    setNavigationStarted(false);
  }, []);

  useEffect(() => {
    const buildLabel = stormpathVersionLabel();
    console.info(
      `[stormpath boot] ${buildLabel}`,
      "tier:", tierLabel,
      "| mapboxToken:", env.mapboxToken ? "YES" : "NO",
      "| weatherKit:", env.weatherKitEnabled ? "YES" : "NO",
      "| tomorrowIo:", env.tomorrowIoApiKey ? "YES" : "NO",
      "| stormAdvisory:", env.stormAdvisoryEnabled,
      "| nwsBase:", env.nwsApiBase,
      "| trafficEnabled:", settingTrafficEnabled,
      "| weatherHints:", settingWeatherHintsEnabled,
      "| online:", isOnline
    );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* Main route-build entry point now lives in `nav/useComputeRoutes.ts` (Phase 4e5c). The
   * hook subscribes to route-compare, trip-plan, and ui stores directly; the remaining 16
   * deps are App-owned (refs, env, pay-tier flags, App-owned setters). The returned function
   * keeps the same name + signature so the dozens of call sites below are unchanged. */
  const computeRoutes = useComputeRoutes({
    userLngLat,
    mapboxToken: env.mapboxToken,
    isPlus,
    isOnline,
    stormAlertsForRouting,
    stormEnabled: settingStormEnabled,
    payFrequentRoutes,
    learnWhereIDrive: isPlus && learnEnabled,
    resetNavigationPlanning,
    routeGraphEpochRef,
    routeMainFetchAbortRef,
    tollAcceptedRouteIdsRef,
    pendingGoAfterTollRef,
    preferredAreaRouteMapRef,
    setRouting,
    setRouteError,
    setTapHint,
    setTollAvoidFailureNote,
  });

  const {
    searchText,
    setSearchText,
    allowAutocomplete,
    setAllowAutocomplete,
    suggestions,
    setSuggestions,
    suggestLoading,
    setSuggestLoading,
    setSearchPickHits,
    searchPickQueryRef,
    addingViaStop,
    setAddingViaStop,
    pickingDestination,
    setPickingDestination,
    handleRemoveViaStop,
    handleMapClick,
    handleSavedPlaceNavigate,
    handleSavedMarkerClick,
    handlePickSuggestion,
    handleSearchPickFromMap,
    handleSearch,
    resolveSpokenPlace,
    acceptSpokenChoice,
    searchPickMarkersForMap,
    handleSearchFieldBeginEditing,
    handleSearchFieldEndEditing,
    handleSearchCancelSuggestions,
    handleSearchDismiss,
    handleCompactDestOpen,
    abandonAutocomplete,
  } = useDestinationSearch({
    userLngLat,
    userLngLatRef,
    locationError,
    mapboxToken: env.mapboxToken,
    computeRoutes,
    isOnline,
    navigationStarted,
    planRoutesLength: plan.routes.length,
    rankSearchSuggestionsWithTrail,
    activityTrailTick,
    savedPlaces,
    setSavedDrawerOpen,
    setTapHint,
    setRouting,
    setRouteError,
    onNavReplanCommit: fireNavReplanCommit,
  });

  /* Replays a dead-zone queued route/search once data returns; lands in the normal
   * route preview and waits for Go — never auto-starts navigation. */
  usePendingRouteRetry({
    isOnline,
    navigationStarted,
    computeRoutes,
    runSearch: (q: string) => handleSearch(q),
    setTapHint,
  });

  useEffect(() => {
    if (!recordingActive || !userLngLat) return;
    ingestRouteSample(userLngLat);
  }, [userLngLat, recordingActive, ingestRouteSample]);

  const planRef = useRef(plan);
  planRef.current = plan;
  const guidanceRouteIdRef = useRef("");
  const navRouteLengthMRef = useRef(0);
  const planRoutesKeyStable = useMemo(() => stablePlanRoutesKey(plan.routes), [plan.routes]);

  const currentNowcast = useOpenWeatherNowcast({
    enabled: true,
    isOnline,
    openWeatherApiKey: env.openWeatherApiKey,
    weatherKitEnabled: env.weatherKitEnabled,
    userLngLat,
    userLngLatRef,
    appForeground,
  });

  const { bumpTrafficRefresh } = useTrafficOverlayFetch({
    planRef,
    guidanceRouteIdRef,
    routingRef,
    navRouteLengthMRef,
    planRoutesKeyStable,
    guidanceGeometryEpoch,
    navigationStarted,
    isPlus,
    isOnline,
    settingTrafficEnabled,
    mapboxToken: env.mapboxToken,
    dataSaverMode,
    appForeground,
    userAlongGuidanceMRef,
    userLngLatRef: navigationPositionLngLatRef,
    guidanceRouteGeomRef,
    setTrafficOverlay,
    setTrafficFetchDone,
  });

  const snap = useFusedSituation(plan, undefined, trafficOverlay);
  const scored = useMemo(() => scoreTrip(plan, snap, "balanced"), [plan, snap]);

  const primaryRouteId = plan.routes[0]?.id ?? "";
  const planRoutesKey = useMemo(() => plan.routes.map((r) => r.id).join("|"), [plan.routes]);
  const planRouteIds = useMemo(() => plan.routes.map((r) => r.id), [plan.routes]);
  const routeSlotOrderKey = useMemo(() => routeSlotOrder.join("|"), [routeSlotOrder]);

  useActiveTripCache({
    isPlus,
    plan,
    planRoutesKey,
    routeSlotOrder,
    routeSlotOrderKey,
    previewLegIndex,
    destLngLat,
    destinationLabel,
    navigationStarted,
    viewMode,
    fitTrigger,
    lockedNavigationRouteIdRef,
    setPlan,
    setDestLngLat,
    setDestinationLabel,
    setSearchText,
    setNavigationStarted,
    setViewMode,
    setRouteSlotOrder,
    setPreviewLegIndex,
    setSearchExpanded,
    setAllowAutocomplete,
    setRouteError,
    setSuggestLoading,
    setSuggestions,
    setFitTrigger,
  });

  useEffect(() => {
    const ids = plan.routes.map((r) => r.id);
    if (!ids.length) return;
    let resetPreview = false;
    setRouteSlotOrder((prev) => {
      if (isFullSlotPermutation(prev, ids)) return prev;
      resetPreview = true;
      return [...ids];
    });
    setPreviewLegIndex((prev) => {
      if (resetPreview) return 0;
      return Math.min(Math.max(0, prev), ids.length - 1);
    });
  }, [planRoutesKey]);

  useEffect(() => {
    setProgressCalloutsOpen(false);
  }, [planRoutesKey]);

  useEffect(() => {
    if (!planRouteIds.length) return;
    if (!isFullSlotPermutation(routeSlotOrder, planRouteIds)) {
      setRouteSlotOrder((prev) => reconcileSlotOrderWithPlan(prev, planRouteIds));
    }
  }, [planRouteIds, routeSlotOrder]);

  const prevRouteCountRef = useRef(0);
  useEffect(() => {
    const prev = prevRouteCountRef.current;
    const next = plan.routes.length;
    prevRouteCountRef.current = next;
    if (navigationStarted) return;
    const targetCount = isPlus ? 2 : 1;
    if (prev < targetCount && next >= targetCount) {
      setViewMode("route");
    }
  }, [plan.routes.length, isPlus, navigationStarted]);

  /**
   * Hard guarantee: when a planning route fetch completes with routes available, we must be in Rt view.
   * This runs on every routing completion (even if route ids/count are unchanged).
   */
  useEffect(() => {
    if (navigationStarted) return;
    if (routing) return;
    if (!plan.routes.length) return;
    if (viewMode !== "route") setViewMode("route");
    setSearchExpanded(false);
  }, [routing, navigationStarted, plan.routes.length, viewMode]);

  /** 3D drive camera is only valid during active Go navigation — never leave Dr mode otherwise. */
  useEffect(() => {
    if (navigationStarted) return;
    if (viewMode !== "drive") return;
    setViewMode(plan.routes.length > 0 ? "route" : "topdown");
    if (plan.routes.length > 0) setFitTrigger((n) => n + 1);
    else setRecenterPlanningPuckTick((n) => n + 1);
  }, [navigationStarted, viewMode, plan.routes.length]);

  const prevDestLngLatRef = useRef<LngLat | null>(null);
  /** New destination → Rt view. Camera waits for route lines, then one overview fit. */
  useEffect(() => {
    if (navigationStarted) return;
    if (!destLngLat) {
      prevDestLngLatRef.current = null;
      return;
    }
    const prev = prevDestLngLatRef.current;
    const destChanged =
      !prev ||
      Math.abs(prev[0] - destLngLat[0]) > 1e-8 ||
      Math.abs(prev[1] - destLngLat[1]) > 1e-8;
    if (!destChanged) return;
    prevDestLngLatRef.current = destLngLat;
    setViewMode("route");
    setSearchExpanded(false);
  }, [destLngLat, navigationStarted, setViewMode, setSearchExpanded]);

  /**
   * Replanning can replace A/B/C while keeping the same slot ids (`r-a|r-b|r-c`) and the same route
   * count. Stay on Rt — DriveMap frames once from the new route graph, not a second fitTrigger hop.
   */
  useEffect(() => {
    if (navigationStarted) return;
    if (!plan.routes.length) return;
    setViewMode("route");
    setSearchExpanded(false);
  }, [planRoutesKey, navigationStarted]);

  const orderedRouteIds = useMemo(() => {
    if (isFullSlotPermutation(routeSlotOrder, planRouteIds)) return routeSlotOrder;
    return planRouteIds;
  }, [routeSlotOrder, planRouteIds]);

  const offRouteLockedRouteId =
    lockedNavigationRouteIdRef.current ?? orderedRouteIds[0] ?? null;
  const offRouteGuidanceRoute = useMemo(
    () =>
      offRouteLockedRouteId
        ? plan.routes.find((r) => r.id === offRouteLockedRouteId)
        : undefined,
    [plan.routes, offRouteLockedRouteId, navigationStarted, orderedRouteIds]
  );
  const offRouteGuidanceRouteLengthM = useMemo(() => {
    const g = offRouteGuidanceRoute?.geometry;
    return g && g.length >= 2 ? polylineLengthMeters(g) : 0;
  }, [offRouteGuidanceRoute?.geometry]);

  const adoptLockedRouteGeometry = useCallback(
    (geometry: LngLat[], opts?: { force?: boolean; ownRestart?: boolean; windowed?: boolean }): boolean => {
      if (geometry.length < 2) return false;
      const next = geometry.map(([a, b]) => [a, b] as LngLat);
      const goGeom = navGoGeometryRef.current;
      /* Without force: reject unsolicited Core "fastest" that would yank a preferred
       * Go lock at session start. Mid-trip Core reroutes / soft restarts MUST pass
       * force — otherwise alongM advances on the new line while the blue line stays
       * frozen on the old corridor (empty Drive line). */
      if (!shouldAdoptNativeRouteGeometry(next, goGeom, Boolean(opts?.force), Boolean(opts?.ownRestart))) {
        noteDriveDiagGeom(false, opts?.force ? "forced-rej" : "go-guard");
        if (import.meta.env.DEV) {
          console.info(
            "[nav] ignored Core route geometry — diverges from Go-locked corridor"
          );
        }
        return false;
      }
      /* ownRestart applies like force: the just-emitted corridor IS what Core
       * now navigates — the drawn line, steps, and voice must move together.
       * EXCEPT windowed emits: Core only navigates the ~100 mi live window, so
       * its geometry has no tail — swapping the polyline to it stubs the line
       * at 100 mi on every view (build 664). */
      const applyForce = (Boolean(opts?.force) || Boolean(opts?.ownRestart)) && !opts?.windowed;
      const apply = nativeGeometryApplyPolicy(applyForce);
      /* Session-start refine: keep the Go-locked polyline. Replacing it and bumping
       * epoch reset snap/along every Core emit and made the puck leap. Windowed
       * emits never take the line either — the locked corridor keeps the tail. */
      if (
        opts?.windowed ||
        !shouldReplaceGoPolylineOnNativeAdopt(applyForce, Boolean(goGeom && goGeom.length >= 2))
      ) {
        return true;
      }
      navigationGuidanceGeometryRef.current = next;
      navGoGeometryRef.current = next;
      setGuidanceGeometryEpoch((n) => n + 1);
      if (apply.resetAlongHold) setAlongHoldResetKey((n) => n + 1);
      noteDriveDiagGeom(true);
      return true;
    },
    []
  );

  const nativePreferBackroads = useMemo(() => {
    const previewId = orderedRouteIds[previewLegIndex] ?? orderedRouteIds[0] ?? null;
    const lockedId = navigationStarted
      ? (lockedNavigationRouteIdRef.current ?? previewId)
      : previewId;
    const locked = lockedId ? plan.routes.find((r) => r.id === lockedId) : undefined;
    return lockedRouteShouldAvoidMotorway(locked, plan.routes);
  }, [plan.routes, orderedRouteIds, navigationStarted, previewLegIndex]);

  useEffect(() => {
    noteDriveDiagRouteLock(nativePreferBackroads, navigationStarted);
    if (navigationStarted) {
      const lockedId = lockedNavigationRouteIdRef.current;
      const route = lockedId ? plan.routes.find((r) => r.id === lockedId) : undefined;
      const pref = route ? routingPreferenceForLockedRoute(route) : routingPreferenceRef.current;
      noteDriveDiagRoutePick(`${pref}${route?.label ? `·${route.label}` : ""}`);
    }
  }, [nativePreferBackroads, navigationStarted, plan.routes]);

  useEffect(() => {
    if (!navigationStarted) {
      navPreferenceArmedRef.current = false;
      routingPreferenceRef.current = "fastest";
      return;
    }
    if (navPreferenceArmedRef.current) return;
    navPreferenceArmedRef.current = true;
    const id = lockedNavigationRouteIdRef.current;
    const route = id ? plan.routes.find((r) => r.id === id) : undefined;
    routingPreferenceRef.current = routingPreferenceForLockedRoute(route);
  }, [navigationStarted, plan.routes]);

  /**
   * iOS Capacitor: Mapbox Navigation Core feeds puck/alongM; DIY snap/off-route pause.
   * Web / Netlify: hook is inert — DIY nav unchanged. Dr/Mp/Rt stay one DriveMap.
   */
  /**
   * iOS Core start/reroute: adopt geometry only when it matches the Go lock (or force on
   * mid-trip reroute). Never silently replace a chosen alternate with Core "fastest."
   */
  const onNativeRouteGeometry = useCallback(
    (geometry: LngLat[], opts?: { force?: boolean; offRouteRecovery?: boolean; ownRestart?: boolean; windowed?: boolean }): boolean => {
      if (geometry.length < 2) return false;
      const force = Boolean(opts?.force);
      const ownRestart = Boolean(opts?.ownRestart);
      /* Forced (off-corridor recovery) and own-restart emits are expected to
       * turn back to reach the driver — the session-start shape guards would
       * reject the very corridor that recovers us (build 663: 98 rev-depart
       * rejects through a 5-min off-route → CarPlay idle for half a trip). */
      const shapeGuards = !(force || ownRestart);
      const user = userLngLatRef.current;
      if (
        shapeGuards &&
        user &&
        isReverseDepartGeometry(geometry, user, driveLastTravelBearingDegRef.current, {
          userSpeedMps: speedMpsRef.current,
        })
      ) {
        noteDriveDiagGeom(false, "rev-depart");
        if (import.meta.env.DEV) {
          console.info("[nav] ignored Core reroute — reverse depart toward dest");
        }
        return false;
      }
      if (shapeGuards && routeDoublesBack(geometry)) {
        noteDriveDiagGeom(false, "doubles-back");
        if (import.meta.env.DEV) {
          console.info("[nav] ignored Core reroute — line returns to a point already passed");
        }
        return false;
      }
      const userPos = userLngLatRef.current;
      if (shapeGuards && routeInitialHeadAwayLoop(geometry, userPos)) {
        noteDriveDiagGeom(false, "head-away");
        if (import.meta.env.DEV) {
          console.info("[nav] ignored Core reroute — initial loop away from destination when ahead");
        }
        return false;
      }
      if (
        force &&
        user &&
        rerouteAsksForTurnAlreadyMissed({
          geometry,
          userLngLat: user,
          travelHeadingDeg: driveLastTravelBearingDegRef.current,
        })
      ) {
        noteDriveDiagGeom(false, "missed-turn");
        if (import.meta.env.DEV) {
          console.info("[nav] ignored Core reroute — turn is already too late");
        }
        return false;
      }
      /* Saved path locked: a divergent Core reroute would silently swap the
       * driver's own corridor for Directions' fastest — the same steal the
       * DIY recovery now pins against. Reject it so the episode abandons to
       * DIY, which rejoins the saved geometry ahead (Bill, Nov 20: the map
       * fought saved vs fastest back and forth for the whole drive). */
      if (opts?.offRouteRecovery && force) {
        const savedLockedId = lockedNavigationRouteIdRef.current;
        const savedGoGeom =
          savedLockedId && isSavedRoutePlanId(savedLockedId)
            ? navGoGeometryRef.current
            : null;
        if (
          savedGoGeom?.length &&
          !routeGeometryAgreesWithLocked(geometry, savedGoGeom)
        ) {
          noteDriveDiagGeom(false, "saved-diverge");
          return false;
        }
      }
      /* Off-route recovery adopt: keep the corridor we're leaving so the
       * consent classifier can offer return-to-original on material changes. */
      const prevGoGeom =
        opts?.offRouteRecovery && force ? navGoGeometryRef.current : null;
      const adopted = adoptLockedRouteGeometry(geometry, { force, ownRestart, windowed: opts?.windowed });
      if (!adopted) return false;
      const lockedId =
        lockedNavigationRouteIdRef.current ?? orderedRouteIds[0] ?? primaryRouteId;
      if (!lockedId) return true;
      const apply = nativeGeometryApplyPolicy((force || ownRestart) && !opts?.windowed);
      /* Session-start: keep A/B/C and the Go lock. Collapsing to one slot
       * relabeled chosen B as A and made Drive look like it stole the route. */
      if (!apply.collapsePlanToLocked) return true;
      setPlan((prev) =>
        planAfterSoftRestartLock(prev, lockedId, {
          geometry: geometry.map(([a, b]) => [a, b] as LngLat),
        })
      );
      setRouteSlotOrder([lockedId]);
      setPreviewLegIndex(0);
      if (prevGoGeom?.length) {
        offRouteConsentRef.current?.(prevGoGeom, geometry);
      }
      return true;
    },
    [
      adoptLockedRouteGeometry,
      orderedRouteIds,
      primaryRouteId,
      setPlan,
      setRouteSlotOrder,
      setPreviewLegIndex,
    ]
  );

  /* CarPlay mirror: the phone's option-B polyline rides to the car's RT
   * overview. Same line MP/RT draw — the car never shows Core's own
   * alternative set and nothing on the car screen is selectable. */
  const carPlayAlternateLines = useMemo((): LngLat[][] | null => {
    if (!navigationStarted) return null;
    const lockedId =
      lockedNavigationRouteIdRef.current ?? orderedRouteIds[0] ?? null;
    const altId = orderedRouteIds.find((id) => id !== lockedId);
    const alt = altId ? plan.routes.find((r) => r.id === altId) : null;
    if (!alt || alt.geometry.length < 2) return null;
    return [alt.geometry.map(([a, b]) => [a, b] as LngLat)];
  }, [navigationStarted, orderedRouteIds, plan.routes]);

  const {
    nativeNavActive,
    position: nativeNavPosition,
    followCamera: nativeFollowCamera,
    guidance: nativeNavGuidance,
    turnSteps: nativeTurnSteps,
    coreWindowIsFinal,
    restartNative,
    stopNative,
    coreRerouteHealthRef,
    horizonMph,
    horizonHazards,

  } = useNativeNavSession({
    accessToken: env.mapboxToken,
    navigationStarted,
    coords: {
      userLngLat,
      viaStops: remainingViaStops(viaStops, activeViaIndex),
      destLngLat,
      lockedCorridor:
        navGoGeometryRef.current ??
        plan.routes.find(
          (r) => r.id === (orderedRouteIds[previewLegIndex] ?? orderedRouteIds[0])
        )?.geometry ??
        null,
      headingDeg: driveLastTravelBearingDegRef.current,
    },
    navTargetKey,
    onRouteGeometry: onNativeRouteGeometry,
    voiceGuidanceEnabled: settingVoiceOn && !appVoiceHeld,
    guidanceLanguage: guidanceLanguageCode,
    /* No hard motorway ban. A reroute may use an interstate when that is the
     * sensible way on. The fastest/alternate choice is applied from here. */
    preferBackroads: false,
    routingPreferenceRef,
    offRouteConfirmedRef,
    carPlayAlternates: carPlayAlternateLines,
    onSessionEnded: (reason) => {
      if (reason === "arrived") noteTripCompletedForReview();
    },
  });

  /** After a mid-trip stop/destination replan lands: adopt the fresh locked
   * geometry. Core restart is handled by useNativeNavSession's navTargetKey
   * effect — it fires post-render with fresh coords, where a setTimeout here
   * could restart onto the OLD destination (CarPlay then routed to it). */
  const commitNavReplan = useCallback(() => {
    const nextPlan = useTripPlanStore.getState().plan;
    const lockedId = lockedNavigationRouteIdRef.current;
    const route =
      (lockedId ? nextPlan.routes.find((r) => r.id === lockedId) : undefined) ??
      nextPlan.routes[0];
    if (route && route.geometry.length >= 2) {
      adoptLockedRouteGeometry(
        route.geometry.map(([a, b]) => [a, b] as LngLat),
        { force: true }
      );
    }
  }, [adoptLockedRouteGeometry]);
  navReplanCommitRef.current = commitNavReplan;

  const handleSkipViaStop = useCallback(
    async (index: number) => {
      /* handleRemoveViaStop replans and fires commitNavReplan on success. */
      await handleRemoveViaStop(index);
    },
    [handleRemoveViaStop]
  );

  const navPosition = useNavigationPosition({
    rawLngLat: userLngLat,
    navigationStarted: navActiveForGps && !nativeNavActive,
    guidanceGeometry: navigationMatchGeometryRef.current,
    alongHoldResetKey,
    mapboxToken: env.mapboxToken,
    isOnline,
    speedMps,
    appForeground,
    mapMatchingEnabled:
      mapMatchingBuildAllowed() &&
      settingMapMatchingEnabled &&
      isPlus &&
      Boolean(env.mapboxToken),
    disabled: Boolean(devLocOverrideLngLat) || nativeNavActive,
  });
  const effectiveNavPosition =
    nativeNavActive && nativeNavPosition ? nativeNavPosition : navPosition;
  const navigationPositionLngLat = effectiveNavPosition.positionLngLat;
  navigationPositionLngLatRef.current = navigationPositionLngLat;

  const offRouteNav = useOffRouteNavigation({
    userLngLat: navigationPositionLngLat,
    destLngLat,
    plan,
    orderedRouteIds,
    viaStops,
    activeViaIndex,
    destinationLabel,
    navigationStarted,
    guidanceRoute: offRouteGuidanceRoute,
    guidanceRouteLengthM: offRouteGuidanceRouteLengthM,
    guidanceRouteId: offRouteLockedRouteId ?? primaryRouteId,
    userAlongGuidanceMRef,
    effectiveUserLngLat: navigationPositionLngLat,
    mapboxToken: env.mapboxToken,
    isOnline,
    isPlus,
    effectiveAutoRerouteEnabled: settingAutoRerouteEnabled,
    settingVoiceGuidanceEnabled: settingVoiceOn,
    settingStormEnabled,
    stormAlertsForRouting,
    lockedNavigationRouteIdRef,
    routingPreferenceRef,
    routeGraphEpochRef,
    altRoutesFetchAbortRef,
    altRoutesRefreshInFlightRef,
    navigationStartedRef,
    guidanceRouteGeomRef,
    userLngLatRef: navigationPositionLngLatRef,
    speedMpsRef,
    headingRef,
    navGoStartedAtRef,
    planRef,
    destLngLatRef,
    routingRef,
    setPlan,
    setDestLngLat,
    setRouteSlotOrder,
    setViewMode,
    setRouting,
    setRouteError,
    setTapHint,
    setFitTrigger,
    setPreviewLegIndex,
    adoptLockedRouteGeometry,
    restartNativeNav: restartNative,
    coreRerouteHealthRef,
    viewModeRef,
    onPersonalForkRef,
    offRouteConfirmedRef,
  });
  offRouteConsentRef.current = offRouteNav.notifyCoreRouteChange;

  const {
    showOffRouteStatusBanner,
    autoRejoinGuidanceRouteId,
    offRouteLatched,
    offRouteRejoinAlongM,
    offRouteHoldPreviewActive,
    holdRejoinPreviewRouteId,
    resetOffRouteNavigation,
    clearDetourGuidance,
    detourAutoActive,
    detourRejoinDistanceLabel,
    stayOnThisRoad,
    returnToOriginalRoute,
    rejoinPreviousCorridor,
    routeChangeOffer,
    dismissRouteChangeOffer,
    lastOffRouteSampleRef,
  } = offRouteNav;

  const { driveStallActive, offRouteHangActive } = useDriveSubsystemFlags({
    navigationStarted,
    offRouteLatched,
    userLngLatRef,
    userAlongMRef: userAlongGuidanceMRef,
    lastOffRouteSampleRef,
    rerouteInFlightRef: altRoutesRefreshInFlightRef,
  });

  const { holdLastGoodMap, linkTooWeak, lowDataAdvisory } = useFieldSupervisor({
    routing,
    suggestLoading,
    bypassBusy,
    trafficFetchDone,
    trafficWatchEligible: navigationStarted && settingTrafficEnabled && isPlus,
    stormLoading,
    stormCorridorEmpty:
      stormCorridorAlerts.length === 0 && (stormMapGeoJson?.features?.length ?? 0) === 0,
    navigationStarted,
    isOnline,
    screen: viewMode,
    driveStallActive,
    offRouteHangActive,
    onAbortRouting: () => {
      routeMainFetchAbortRef.current?.abort();
      setRouting(false);
    },
    onClearSearchBusy: abandonAutocomplete,
    onClearBypassBusy: () => setBypassBusy(false),
    onMarkTrafficFetchDone: () => setTrafficFetchDone(true),
    onClearStormLoading: () => setStormLoading(false),
    onSoftResyncDrive: () => {
      /* Apple-review camera: do not remount Drive or snap follow-cam from the stall watchdog. */
    },
    onRetryOffRoute: () => {
      altRoutesFetchAbortRef.current?.abort();
      altRoutesRefreshInFlightRef.current = false;
      setRouting(false);
      void stayOnThisRoad({ silent: true });
    },
  });

  /** After Go: NWS + corridor bands use the locked guidance leg, not the preview leg. */
  const nwsNavCorridorGeom = useMemo(() => {
    if (!navigationStarted) return undefined;
    const id =
      lockedNavigationRouteIdRef.current ?? orderedRouteIds[0];
    if (!id) return undefined;
    return plan.routes.find((r) => r.id === id)?.geometry;
  }, [navigationStarted, orderedRouteIds, plan.routes]);

  const nwsNavCorridorGeomKey = useMemo(() => {
    const g = nwsNavCorridorGeom;
    if (!g?.length) return "";
    const a = g[0]!;
    const b = g[g.length - 1]!;
    return `${g.length}:${a[0].toFixed(4)},${a[1].toFixed(4)}→${b[0].toFixed(4)},${b[1].toFixed(4)}`;
  }, [nwsNavCorridorGeom]);

  /** Invalidates NWS polling when any A/B/C geometry changes (planning only). */
  const nwsPlanRoutesGeomKey = useMemo(() => {
    return plan.routes
      .map((r) => {
        const g = r.geometry;
        if (!g?.length) return `${r.id}:0`;
        const a = g[0]!;
        const b = g[g.length - 1]!;
        return `${r.id}:${g.length}:${a[0].toFixed(4)},${a[1].toFixed(4)}→${b[0].toFixed(4)},${b[1].toFixed(4)}`;
      })
      .join("|");
  }, [plan.routes]);

  /**
   * While navigating, B/C alt-refreshes must not restart the NWS effect (was causing 450ms retry
   * storms + traffic refetch loops). After Go, key only the promoted primary leg.
   */
  const nwsEffectStableKey = useMemo(() => {
    if (navigationStarted && nwsNavCorridorGeomKey) {
      return `nav:${nwsNavCorridorGeomKey}`;
    }
    return `plan:${nwsPlanRoutesGeomKey}`;
  }, [navigationStarted, nwsNavCorridorGeomKey, nwsPlanRoutesGeomKey]);

  const nwsNavCorridorGeomRef = useRef<LngLat[] | undefined>(undefined);
  nwsNavCorridorGeomRef.current = nwsNavCorridorGeom;

  const planRoutesRef = useRef(plan.routes);
  planRoutesRef.current = plan.routes;

  /** Route view while navigating: refresh B/C from current GPS; keep primary (slot A) geometry unchanged. */
  const refreshAlternateRoutesOnly = useRefreshAlternateRoutes({
    navigationStarted,
    viewMode,
    userLngLat,
    destLngLat,
    mapboxToken: env.mapboxToken,
    isOnline,
    destinationLabel,
    stormAlertsForRouting,
    isPlus,
    settingStormEnabled,
    learnEnabled,
    headingDeg: heading,
    orderedRouteIds,
    planRoutesLength: plan.routes.length,
    lockedNavigationRouteIdRef,
    routeGraphEpochRef,
    altRoutesRefreshInFlightRef,
    altRoutesFetchAbortRef,
    planRoutesRef,
    setPlan,
    onNoAlternates: useCallback(() => {
      setTapHint("No other route from here right now.");
      window.setTimeout(() => setTapHint(null), 4000);
    }, []),
  });

  /* Passed-turn release: once GPS is beyond where an unselected alternate
   * leaves the locked corridor, drop it and fetch a fresh option (Bill, 584). */
  const handleAlternatesReleased = useCallback(() => {
    noteDriveDiagAlt("passed");
    void refreshAlternateRoutesOnly({ allowDuringDrive: true });
  }, [refreshAlternateRoutesOnly]);
  useAlternateRelease({
    navigationStarted,
    offRouteLatched,
    userLngLat,
    plan,
    lockedRouteId: lockedNavigationRouteIdRef.current ?? orderedRouteIds[0] ?? null,
    setPlan,
    onAlternatesReleased: handleAlternatesReleased,
  });

  /* Promote mid-trip (Bill): the demoted corridor is stale behind-the-puck
   * geometry — drop it and fetch a fresh option from the driver's position so
   * the map always shows the route you're on plus one way around. */
  const handleNavigatingPromote = useCallback(
    (demotedRouteId: string | null) => {
      if (demotedRouteId) {
        noteDriveDiagAlt("taken");
        setPlan((prev) => ({
          ...prev,
          routes: prev.routes.filter((r) => r.id !== demotedRouteId),
        }));
      }
      void refreshAlternateRoutesOnly({ allowDuringDrive: true });
    },
    [refreshAlternateRoutesOnly, setPlan]
  );

  /* Nav keeps main + one option: drop extra slot alternates while navigating —
   * a third line is clutter and its geometry goes stale behind the puck. */
  useEffect(() => {
    if (!navigationStarted) return;
    const lockedId =
      lockedNavigationRouteIdRef.current ?? orderedRouteIds[0] ?? null;
    const drop = new Set(
      extraNavigatingAlternateIds(plan.routes, lockedId, orderedRouteIds)
    );
    if (drop.size === 0) return;
    setPlan((prev) => ({
      ...prev,
      routes: prev.routes.filter((r) => !drop.has(r.id)),
    }));
  }, [navigationStarted, plan.routes, orderedRouteIds, setPlan]);


  useEffect(() => {
    const n = orderedRouteIds.length;
    if (n === 0) return;
    setPreviewLegIndex((i) => Math.min(i, n - 1));
  }, [orderedRouteIds.length]);

  const { guidanceRouteId: resolvedGuidanceRouteId, lineFocusId: resolvedLineFocusId } =
    resolveNavigationRouteIds({
      navigationStarted,
      lockedRouteId: lockedNavigationRouteIdRef.current,
      temporaryGuidanceRouteId: autoRejoinGuidanceRouteId,
      viewMode,
      previewLegIndex,
      orderedRouteIds,
      primaryRouteId,
    });
  const lineFocusId = resolvedLineFocusId;
  const guidanceRouteId = resolvedGuidanceRouteId || primaryRouteId;
  guidanceRouteIdRef.current = guidanceRouteId;
  const lockedNavigationRouteId =
    lockedNavigationRouteIdRef.current ?? orderedRouteIds[0] ?? primaryRouteId;

  /** During A/B/C compare, highlight the leg the driver tapped (not only the current primary). */
  const driveMapLineFocusId =
    trafficBypassCompare?.selectedLeg ??
    (offRouteHoldPreviewActive && holdRejoinPreviewRouteId
      ? holdRejoinPreviewRouteId
      : lineFocusId);

  const suggestedRouteId = useMemo(() => {
    const id = pickSuggestedActive(scored);
    return id || null;
  }, [scored]);

  const { alternateBypassRouteId, routePickItems, routeDockDetail } = useRoutePickItems({
    plan,
    scored,
    suggestedRouteId,
    lineFocusId,
    orderedRouteIds,
  });

  const guidanceRoute = plan.routes.find((r) => r.id === guidanceRouteId);

  const navigationGuidanceGeometry = useMemo(() => {
    void guidanceGeometryEpoch;
    if (!navigationStarted || !guidanceRoute?.geometry?.length) {
      return guidanceRoute?.geometry;
    }
    if (guidanceRoute.id !== lockedNavigationRouteId) {
      return guidanceRoute.geometry;
    }
    return navigationGuidanceGeometryRef.current ?? guidanceRoute.geometry;
  }, [
    navigationStarted,
    guidanceRoute,
    guidanceRouteId,
    lockedNavigationRouteId,
    guidanceGeometryEpoch,
  ]);

  navigationMatchGeometryRef.current = navigationGuidanceGeometry ?? undefined;

  /* The adopted-geometry ref is only meaningful inside a nav session — left
   * set, a previous trip's corridor keeps satisfying the memo above and
   * DOT/NWS matching drifts to a ghost route (the Guatemala-column bug). */
  useEffect(() => {
    if (!navigationStarted) navigationGuidanceGeometryRef.current = null;
  }, [navigationStarted]);

  /** Longest planned leg — auto lean NWS fetch on cross-country trips (100+ mi). */
  const maxPlanRouteLengthM = useMemo(() => {
    let max = 0;
    for (const r of plan.routes) {
      if (r.geometry && r.geometry.length >= 2) {
        max = Math.max(max, polylineLengthMeters(r.geometry));
      }
    }
    return max;
  }, [plan.routes]);

  const showDataSaverHint = shouldShowDataSaverHint({
    isPlus,
    dataSaverMode,
    dataSaverHintDismissed,
    guidanceRouteGeometry: guidanceRoute?.geometry,
    maxPlanRouteLengthM,
  });
  const turnSteps = guidanceRoute?.turnSteps ?? [];
  const guidanceSliceRaw = snap.routes.find((r) => r.routeId === guidanceRouteId);

  /** Map NWS fill: active guidance leg (focused A/B/C), not only slot A after Go. */
  const nwsMapOverlapRouteGeom = useMemo((): LngLat[] | undefined => {
    const active = guidanceRoute?.geometry;
    if (active && active.length >= 2) return active;
    if (navigationStarted) {
      const g = nwsNavCorridorGeom;
      return g && g.length >= 2 ? g : undefined;
    }
    return undefined;
  }, [navigationStarted, nwsNavCorridorGeom, guidanceRoute?.geometry]);

  const leanNwsCorridorFetch =
    dataSaverMode || isLongTripRoute(maxPlanRouteLengthM) || isUltraLongTripRoute(maxPlanRouteLengthM);

  /** Data saver / long trip: one corridor (+ shared national feed) instead of every A/B/C leg each poll. */
  const nwsRouteGeomsForFetch = useMemo((): LngLat[][] => {
    const all = plan.routes
      .map((r) => r.geometry)
      .filter((g): g is LngLat[] => Boolean(g && g.length >= 2));
    if (!leanNwsCorridorFetch) return all;
    if (navigationStarted) {
      const g = nwsNavCorridorGeom;
      return g && g.length >= 2 ? [g] : all.length ? [all[0]!] : [];
    }
    const focused = plan.routes.find((r) => r.id === lineFocusId)?.geometry;
    if (focused && focused.length >= 2) return [focused];
    return all.length ? [all[0]!] : [];
  }, [leanNwsCorridorFetch, navigationStarted, nwsNavCorridorGeom, plan.routes, lineFocusId]);

  const nwsRouteGeomsForFetchRef = useRef(nwsRouteGeomsForFetch);
  nwsRouteGeomsForFetchRef.current = nwsRouteGeomsForFetch;

  const nwsPollIntervalMs = useMemo(
    () => getNwsPollIntervalMs(dataSaverMode, navigationStarted, maxPlanRouteLengthM, driveModeUi),
    [dataSaverMode, navigationStarted, maxPlanRouteLengthM, driveModeUi]
  );

  const liveTrafficNarrative = useMemo(() => {
    if (!guidanceSliceRaw || !guidanceRoute) return null;
    const tLeg = trafficOverlay?.[guidanceRouteId] ?? null;
    const hasLive = Boolean(guidanceSliceRaw.hasLiveTrafficEstimate && tLeg);
    return unifiedTrafficNarrative(
      guidanceSliceRaw.trafficDelayMinutes,
      tLeg,
      hasLive,
      tLeg?.mapboxDurationMinutes ?? guidanceRoute.baseEtaMinutes ?? null
    );
  }, [guidanceSliceRaw, guidanceRoute, guidanceRouteId, trafficOverlay]);

  const trafficDelayMinutesForBypass = useMemo(
    () =>
      Math.max(
        guidanceSliceRaw?.trafficDelayMinutes ?? 0,
        demoBypassTrafficJamPlus ? BYPASS_HEAVY_DELAY_MINUTES : 0
      ),
    [guidanceSliceRaw?.trafficDelayMinutes, demoBypassTrafficJamPlus]
  );

  /** With `?demo=bypass` on Plus, optional simulated distance along the primary leg (replay puck / jam-ahead context). */
  const effectiveUserLngLat = useMemo(() => {
    if (demoBypassTrafficJamPlus && demoPlaybackAlongM != null && guidanceRoute?.geometry?.length) {
      return pointAtAlongMeters(guidanceRoute.geometry, demoPlaybackAlongM);
    }
    return navigationStarted ? navigationPositionLngLat : userLngLat;
  }, [
    demoBypassTrafficJamPlus,
    demoPlaybackAlongM,
    guidanceRoute?.geometry,
    navigationStarted,
    navigationPositionLngLat,
    userLngLat,
  ]);

  const effectiveUserLngLatRef = useRef(effectiveUserLngLat);
  effectiveUserLngLatRef.current = effectiveUserLngLat;

  const basemapNight = useBasemapNight(
    effectiveUserLngLatRef,
    effectiveUserLngLat?.[0],
    effectiveUserLngLat?.[1]
  );

  const { forecastPlaceShort, forecastAreaLabel } = useForecastPlaceLabel({
    mapboxToken: env.mapboxToken,
    effectiveUserLngLat,
  });

  /** Bumps NWS effect when GPS becomes available for browse mode (no Go yet). */
  const nwsBrowseLocationReady = Boolean(effectiveUserLngLat);

  useStormCorridorPolling({
    appForeground,
    isPlus,
    stormAdvisoryEnabled: env.stormAdvisoryEnabled,
    advisoryLifeSafetyOn,
    settingStormEnabled,
    nwsEffectStableKey,
    nwsPollIntervalMs,
    nwsBrowseLocationReady,
    planRoutesLength: plan.routes.length,
    stormMapGeoJson,
    stormCorridorAlerts,
    stormCorridorAlertsRef,
    stormMapHasDisplayableRef,
    effectiveUserLngLatRef,
    nwsRouteGeomsForFetchRef,
    planRef,
    routingRef,
    setStormCorridorAlerts,
    setStormMapGeoJson,
    setStormOverlapping,
    setStormLoading,
    setStormError,
    setStormBarExpanded,
  });

  /** WeatherKit alerts at user location — supplementary to NWS for US; primary for international. */
  const wkAlerts = useWeatherKitAlerts({
    enabled: Boolean(env.weatherKitEnabled) && Boolean(isPlus) && Boolean(settingStormEnabled),
    userLngLat: effectiveUserLngLat ?? null,
    appForeground,
  });

  /**
   * Merged alert list for the advisory UI. NWS is primary (has geometry for map + routing);
   * WeatherKit adds international coverage and any extra local alerts without geometry.
   * Routing and overlap calculations still use NWS-only `stormCorridorAlerts`.
   */
  const allDisplayableAlerts = useMemo(
    () => [...stormCorridorAlerts, ...wkAlerts],
    [stormCorridorAlerts, wkAlerts]
  );

  /** Keeps progress-bar fill from snapping to ~0 when the active polyline is replaced (reroute). */
  const tripOdometerM = useSessionOdometerMeters(
    effectiveUserLngLat,
    navigationStarted,
    speedMps
  );
  const tripOdometerMRef = useRef(0);
  tripOdometerMRef.current = tripOdometerM;

  const guidanceRouteLengthM = useMemo(() => {
    const g = navigationGuidanceGeometry ?? guidanceRoute?.geometry;
    return g && g.length >= 2 ? polylineLengthMeters(g) : 0;
  }, [navigationGuidanceGeometry, guidanceRoute?.geometry]);

  useEffect(() => {
    if (!navigationStarted) return;
    if (maxPlanRouteLengthM > 0) setDriveDiagRouteLengthM(maxPlanRouteLengthM);
    if (guidanceRouteLengthM > 0) setDriveDiagLiveLengthM(guidanceRouteLengthM);
  }, [navigationStarted, maxPlanRouteLengthM, guidanceRouteLengthM]);

  useEffect(() => {
    if (!navigationStarted || !navigationGuidanceGeometry || navigationGuidanceGeometry.length < 4) {
      return;
    }
    const g = navigationGuidanceGeometry;
    const a = g[0]!;
    const b = g[g.length - 1]!;
    const sig = `${g.length}:${a[0].toFixed(3)}:${b[1].toFixed(3)}:${Math.round(guidanceRouteLengthM)}`;
    const timer = window.setTimeout(() => {
      if (routeDoublesBack(g)) noteDriveDiagDoubledBack(sig);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [navigationStarted, navigationGuidanceGeometry, guidanceRouteLengthM]);

  const [routeSignalNote, setRouteSignalNote] = useState<null | "weak" | "back">(null);
  useEffect(() => {
    if (!navigationStarted || !nativeNavActive || !isOnline) {
      setRouteSignalNote(null);
      return;
    }
    let weak = false;
    let backTimer = 0;
    const id = window.setInterval(() => {
      const last = coreRerouteHealthRef.current.lastProgressAtMs;
      const moving = (speedMpsRef.current ?? 0) > 1.5;
      const age = last == null ? null : Date.now() - last;
      const stale = age != null && age > 12_000 && moving;
      if (stale && !weak) {
        weak = true;
        setRouteSignalNote("weak");
        return;
      }
      if (!stale && weak && age != null && age < 4_000) {
        weak = false;
        setRouteSignalNote("back");
        window.clearTimeout(backTimer);
        backTimer = window.setTimeout(() => {
          setRouteSignalNote((cur) => (cur === "back" ? null : cur));
        }, 6_000);
      }
    }, 2_000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(backTimer);
    };
  }, [navigationStarted, nativeNavActive, isOnline]);

  const guidanceLive = routeSignalNote !== "weak";

  const {
    userAlongGuidanceM,
    activeTurnIndex: diyTravelingTurnIndex,
    bannerTurnIndex: diyBannerTurnIndex,
    metersToBannerManeuver: diyMetersToBannerManeuver,
  } = useNavigationGuidance({
    navigationStarted,
    /** Native Core owns spoken instructions on iOS; keep Web Speech for DIY/web. */
    settingVoiceGuidanceEnabled: settingVoiceOn && !nativeNavActive && !appVoiceHeld,
    guidanceRouteId,
    guidanceRouteLengthM,
    turnSteps,
    effectiveUserLngLat: navigationPositionLngLat,
    routeGeometry: navigationGuidanceGeometry,
    alongHoldResetKey,
    navigationAlongM:
      navigationStarted && guidanceLive ? effectiveNavPosition.alongM : undefined,
    frozenAlongM:
      !guidanceLive || driveModeUi
        ? undefined
        : offRouteLatched &&
            !autoRejoinGuidanceRouteId &&
            offRouteRejoinAlongM > 0
          ? offRouteRejoinAlongM
          : undefined,
    speedMps,
  });

  /** iOS Core: banner uses Mapbox steps + progress so voice, line, and strip stay one route. */
  /* Core's stepIndex only means something against Core's own step list. When
   * nativeTurnSteps is empty the banner falls back to the plan's steps (for a
   * saved route, the recorded list — a different count entirely), and indexing
   * it with Core's position clamps to the last step: "you've arrived" mid-trip
   * (Nov 19 field report). */
  const bannerUsesNativeSteps =
    guidanceLive && nativeNavActive && nativeTurnSteps.length > 0;
  const bannerTurnSteps = bannerUsesNativeSteps ? nativeTurnSteps : turnSteps;

  const hideWindowArrive = nativeNavActive && !coreWindowIsFinal;

  const bannerTurnIndex = useMemo(() => {
    if (!bannerUsesNativeSteps || !nativeNavGuidance || bannerTurnSteps.length === 0) {
      return diyBannerTurnIndex;
    }
    if (hideWindowArrive) {
      return driverBannerStepIndex(
        bannerTurnSteps,
        nativeNavGuidance.stepIndex,
        diyBannerTurnIndex
      );
    }
    // Traveling current step; upcoming maneuver is typically the next step in Mapbox's list.
    const next = nativeNavGuidance.stepIndex + 1;
    if (next >= 0 && next < bannerTurnSteps.length) return next;
    return Math.max(0, Math.min(nativeNavGuidance.stepIndex, bannerTurnSteps.length - 1));
  }, [
    bannerUsesNativeSteps,
    nativeNavActive,
    guidanceLive,
    nativeNavGuidance,
    bannerTurnSteps,
    diyBannerTurnIndex,
    hideWindowArrive,
  ]);

  const metersToBannerManeuver =
    guidanceLive && nativeNavActive && nativeNavGuidance?.stepRemainingM != null
      ? nativeNavGuidance.stepRemainingM
      : diyMetersToBannerManeuver;

  const bannerTravelingStepIndex =
    guidanceLive && nativeNavActive
      ? (nativeNavGuidance?.stepIndex ?? 0)
      : diyTravelingTurnIndex;

  const nativeInstruction =
    guidanceLive && nativeNavActive && nativeNavGuidance?.instruction
      ? nativeNavGuidance.instruction
      : null;
  /* While off-route and unrecovered the banner's frozen step instructs a
   * maneuver that is already behind — it reads as "turn around." Say what
   * is actually happening instead; the adopted line lifts the latch. */
  const bannerInstructionOverride =
    offRouteLatched && !autoRejoinGuidanceRouteId
      ? "Off your route — finding a way forward"
      : hideWindowArrive && isArriveGuidanceInstruction(nativeInstruction)
        ? continueAlongInstruction(nativeNavGuidance?.currentRoadName)
        : nativeInstruction;

  const bannerCurrentRoadName =
    guidanceLive && nativeNavActive
      ? (nativeNavGuidance?.currentRoadName ?? null)
      : (bannerTurnSteps[diyTravelingTurnIndex]?.roadName ?? null);

  const bannerCurrentRoadRef =
    guidanceLive && nativeNavActive
      ? (nativeNavGuidance?.currentRoadRef ?? null)
      : (bannerTurnSteps[diyTravelingTurnIndex]?.roadRef ?? null);

  guidanceRouteGeomRef.current = navigationGuidanceGeometry ?? guidanceRoute?.geometry ?? null;
  guidanceRouteLengthMRef.current = guidanceRouteLengthM;
  navRouteLengthMRef.current = guidanceRouteLengthM;

  const guidanceIsPersonalFork =
    isPersonalForkRouteId(lockedNavigationRouteId) ||
    isPersonalForkRouteId(guidanceRouteId);

  const personalForkMainGeometry = useMemo(() => {
    if (navPlannedMainGeometryRef.current?.length) return navPlannedMainGeometryRef.current;
    if (guidanceIsPersonalFork) return null;
    return navigationGuidanceGeometry ?? guidanceRoute?.geometry ?? null;
  }, [
    guidanceIsPersonalFork,
    navigationGuidanceGeometry,
    guidanceRoute?.geometry,
    guidanceGeometryEpoch,
  ]);

  /* "Your route" (learned/breadcrumb third route) parked — Bill wants exactly
   * two routes on screen: the locked main + one forward option (Nov 18, 2026). */
  const personalForkEnabled = false;
  const personalForkNav = usePersonalForkNav({
    enabled: Boolean(personalForkEnabled && payFrequentRoutes && learnEnabled),
    navigationStarted,
    viewMode,
    mainGeometry: personalForkMainGeometry,
    userLngLat: navigationPositionLngLat,
    userAlongMainM: userAlongGuidanceM,
    destLngLat,
    headingDeg: heading,
    guidanceIsPersonalFork,
    onPersonalForkRef,
  });

  /** Plan-time: attach a strong habitual fork as "Your route" beside A/B/C. */
  const injectYourRouteIntoPlan = personalForkNav.injectYourRouteIntoPlan;
  const lastInjectedPlanKeyRef = useRef<string>("");
  useEffect(() => {
    if (!personalForkEnabled || !payFrequentRoutes || !learnEnabled || navigationStarted) return;
    if (!destLngLat || plan.routes.length < 1) return;
    if (plan.routes.some((r) => isPersonalForkRouteId(r.id))) return;
    const key = `${destLngLat[0].toFixed(4)},${destLngLat[1].toFixed(4)}|${plan.routes
      .map((r) => r.id)
      .join(",")}`;
    if (lastInjectedPlanKeyRef.current === key) return;
    /* A learned corridor (commute etc.) is the driver's actual habitual path —
       it wins over a mid-route fork when both match this plan. */
    const primaryGeometry =
      plan.routes.find((r) => r.id === "r-a")?.geometry ?? plan.routes[0]?.geometry ?? null;
    const learned = matchLearnedPlanRoute({
      clusters: learnedCorridorClusters,
      userLngLat,
      destLngLat,
      primaryGeometry,
    });
    const next = learned
      ? { ...plan, routes: [...plan.routes, learnedMatchToNavRoute(learned)] }
      : injectYourRouteIntoPlan(plan, destLngLat);
    if (next.routes.length > plan.routes.length) {
      lastInjectedPlanKeyRef.current = key;
      setPlan(next);
    }
  }, [
    personalForkEnabled,
    payFrequentRoutes,
    learnEnabled,
    navigationStarted,
    destLngLat,
    plan,
    injectYourRouteIntoPlan,
    learnedCorridorClusters,
    userLngLat,
  ]);

  /** Advisory timeline / NWS distance — snap to GPS on the route when planning, not only after Go. */
  const advisoryUserAlongM = useMemo(() => {
    const g = guidanceRoute?.geometry;
    if (!g?.length) return 0;
    /* Continuity-aware: a bent/looping route passes near itself, and the naive
     * whole-line scan jumped miles forward there on ordinary GPS jitter — the
     * Nov 30 phantom arrival. The core along anchors the scan window so only a
     * genuine rejoin/reroute can move progress far. */
    const projected = effectiveUserLngLat
      ? projectAlongRouteContinuous(effectiveUserLngLat, g, userAlongGuidanceM).alongMeters
      : 0;
    /* Core alongM resets when the corridor is replaced, which pinned Route Info's
     * YOU line on the far left late in the trip. GPS on this same line is the
     * progress they can see. */
    if (navigationStarted && Number.isFinite(userAlongGuidanceM) && userAlongGuidanceM >= 0) {
      return fartherAlongMeters(userAlongGuidanceM, projected);
    }
    return projected;
  }, [guidanceRoute?.geometry, navigationStarted, userAlongGuidanceM, effectiveUserLngLat]);

  useEffect(() => {
    if (!navigationStarted || guidanceRouteLengthM <= 1) return;
    const g = guidanceRoute?.geometry;
    const gpsAlongM =
      g && g.length >= 2 && effectiveUserLngLat
        ? closestAlongRouteMeters(effectiveUserLngLat, g).alongMeters
        : 0;
    const planM = g && g.length >= 2 ? polylineLengthMeters(g) : guidanceRouteLengthM;
    noteDriveDiagYou(userAlongGuidanceM, gpsAlongM, planM);
  }, [
    navigationStarted,
    guidanceRouteLengthM,
    guidanceRoute?.geometry,
    userAlongGuidanceM,
    effectiveUserLngLat,
  ]);

  /** Throttle heavy advisory recompute (timeline, impacts) — turn banner keeps precise along-m. */
  const heavyAdvisoryAlongM = useMemo(
    () =>
      quantizeRouteAlongForHeavyUi(
        advisoryUserAlongM,
        guidanceRouteLengthM,
        navigationStarted
      ),
    [advisoryUserAlongM, guidanceRouteLengthM, navigationStarted]
  );

  const speedMph = speedMps != null ? speedMps * 2.23694 : null;

  const driveOffRouteForwardFraming = useMemo(
    () =>
      isDriveOffRouteForwardFraming({
        driveModeUi,
        navigationStarted,
        onRoute: effectiveNavPosition.onRoute,
        offRouteLatched,
        /** Rejoin/detour leg has its own valid polyline — frame off that, not the stale locked-corridor latch. */
        followingTemporaryGuidance: Boolean(autoRejoinGuidanceRouteId),
      }),
    [
      driveModeUi,
      navigationStarted,
      effectiveNavPosition.onRoute,
      offRouteLatched,
      autoRejoinGuidanceRouteId,
    ]
  );

  /** Drive camera: polyline ahead on-corridor; vehicle heading / motion when off route. */
  const driveRouteBearingDeg = useMemo(
    () =>
      computeDriveRouteBearing({
        driveOffRouteForwardFraming,
        driveModeUi,
        effectiveUserLngLat,
        geometry: guidanceRoute?.geometry,
        speedMps,
        navigationStarted,
        userAlongGuidanceM,
        metersToManeuver: metersToBannerManeuver,
      }),
    [
      driveOffRouteForwardFraming,
      driveModeUi,
      effectiveUserLngLat,
      guidanceRoute?.geometry,
      guidanceRoute?.id,
      speedMps,
      navigationStarted,
      userAlongGuidanceM,
      metersToBannerManeuver,
    ]
  );

  /**
   * Core distance-traveled can sit at the start of the line while the puck is
   * already near the end. Miles, the clock, and the traffic slice use the
   * farther of the two, same as the progress rail.
   */
  const clockAlongM = useMemo(() => {
    if (!navigationStarted) return userAlongGuidanceM;
    const g = navigationGuidanceGeometry ?? guidanceRoute?.geometry;
    if (!g || g.length < 2) return userAlongGuidanceM;
    const gps = effectiveUserLngLat
      ? projectAlongRouteContinuous(effectiveUserLngLat, g, userAlongGuidanceM).alongMeters
      : 0;
    return fartherAlongMeters(userAlongGuidanceM, gps, guidanceRouteLengthM);
  }, [
    navigationStarted,
    navigationGuidanceGeometry,
    guidanceRoute?.geometry,
    effectiveUserLngLat,
    userAlongGuidanceM,
    guidanceRouteLengthM,
  ]);
  userAlongGuidanceMRef.current = clockAlongM;

  const { driveEtaMinutes, driveDistanceRemainingLabel, driveDistanceRemainingM } = useDriveEtaLabels({
    navigationStarted,
    scored,
    lineFocusId,
    guidanceRoute,
    guidanceRouteLengthM,
    planLengthM: maxPlanRouteLengthM,
    userAlongGuidanceM: clockAlongM,
    tripOdometerM,
    trafficOverlay,
    effectiveUserLngLat,
  });

  /* Companion headline mirrors the exact Core estimates CarPlay just drew —
   * the phone's scaled ETA can disagree by ~10 min/mi on a long live window. */
  const carPlayEtaMinutes = useMemo(() => {
    const sec = nativeNavGuidance?.durationRemainingSec;
    if (sec == null || !Number.isFinite(sec)) return driveEtaMinutes;
    return sec > 0 ? Math.max(sec, 60) / 60 : 0;
  }, [nativeNavGuidance?.durationRemainingSec, driveEtaMinutes]);
  const carPlayDistanceRemainingM = useMemo(() => {
    const m = nativeNavGuidance?.remainingM;
    return m != null && Number.isFinite(m) ? Math.max(0, m) : driveDistanceRemainingM;
  }, [nativeNavGuidance?.remainingM, driveDistanceRemainingM]);

  /** Shared by the Tools sheet and Stormy's "share my ETA" — null when no trip is live. */
  const etaShareData = useMemo<EtaShareData | null>(
    () =>
      navigationStarted && driveDistanceRemainingM != null && driveDistanceRemainingM > 0
        ? {
            destinationLabel: destinationLabel || null,
            etaMinutes: driveEtaMinutes ?? null,
            distanceRemainingM: driveDistanceRemainingM,
            useMiles: roadUsesMiles(effectiveUserLngLat),
          }
        : null,
    [
      navigationStarted,
      driveDistanceRemainingM,
      driveEtaMinutes,
      destinationLabel,
      effectiveUserLngLat,
    ]
  );

  useTripNavDisplayHealth({
    navigationStarted,
    appForeground,
    lineFocusId,
    guidanceRouteId,
    planRoutes: plan.routes,
    scored,
    alongHoldResetKey,
    guidanceRouteLengthMRef,
    userAlongGuidanceMRef,
    guidanceRouteGeomRef,
    speedMpsRef,
    trafficOverlayRef,
    setAlongHoldResetKey,
    bumpTrafficRefresh,
  });

  const {
    showTrafficCorridorOnRoute,
    showRoadNoticesOnRoute,
    navResourceBudget,
    radarMosaicSamples,
    radarSliceLoopFrames,
    radarMosaicUpdatedAt,
    radarRefreshBlocked,
    tioMinutePrecip,
    localHourlyForecast,
    localDailyForecast,
    tioRouteForecast,
    bumpRouteForecastRefresh,
    routeForecastRefreshBlocked,
    routeWeatherReady,
    guidanceSlice,
    handleRefreshRouteInfoWeather,
    routeInfoWeatherRefreshing,
    routeInfoRefreshNote,
    routeInfoRefreshNoteTone,
    advisoryNowcastLine,
    enrichedCorridorWeatherDetail,
    localForecastPanelLoading,
    radarMosaicMaxIntensity,
  } = useRouteWeatherPipeline({
    isPlus,
    settingTrafficEnabled,
    destLngLat,
    planRoutes: plan.routes,
    guidanceRoute,
    guidanceRouteId,
    guidanceRouteLengthM,
    maxPlanRouteLengthM,
    navigationStarted,
    viewMode,
    appForeground,
    showRadar,
    dataSaverMode,
    settingStormEnabled,
    settingWeatherHintsEnabled,
    progressCalloutsOpen,
    stormBarExpanded,
    effectiveUserLngLat,
    speedMps,
    lineFocusId,
    guidanceSliceRaw,
    currentNowcast,
    weatherKitEnabled: env.weatherKitEnabled,
    tomorrowIoApiKey: env.tomorrowIoApiKey,
    openWeatherApiKey: env.openWeatherApiKey,
  });

  useTripSurfaceRecovery({
    appForeground,
    hasActiveTrip:
      navigationStarted ||
      Boolean(destLngLat && plan.routes.some((r) => r.geometry && r.geometry.length >= 2)),
    navigationStarted,
    orderedRouteIds,
    planRoutes: plan.routes,
    guidanceRouteId,
    routingInFlightRef: altRoutesRefreshInFlightRef,
    routingRef,
    setFitTrigger,
    setAlongHoldResetKey,
    bumpTrafficRefresh,
    bumpRouteForecastRefresh,
    advisoryForecastRepairEnabled: navResourceBudget.advisoryForecastRepairEnabled,
    onAutoRepair: () => {
      setTapHint("Refreshing trip display…");
      window.setTimeout(() => setTapHint(null), 3500);
    },
  });

  /** Hard-snaps the follow-cam (clears the bearing smoother). Shared by the automatic
   *  watchdog below and Jeff's manual "fix camera" tap for when the watchdog misses one. */
  const resyncDriveCamera = useCallback(() => setFollowCamResyncKey((k) => k + 1), []);

  /** Wake a frozen turn banner, camera, and live data without leaving the trip.
   * No visible button — Stormy/automatic recovery can still ask for this. */
  const refreshTripInPlace = useCallback(() => {
    const now = Date.now();
    if (!shouldRunTripRefresh(lastTripRefreshAtMsRef.current || null, now)) return;
    lastTripRefreshAtMsRef.current = now;
    runTripRefresh({
      resyncCamera: resyncDriveCamera,
      bumpMapFit: () => setFitTrigger((n) => n + 1),
      refreshTraffic: bumpTrafficRefresh,
      refreshForecast: bumpRouteForecastRefresh,
      restartGuidance: restartNative,
    });
    setTapHint("Refreshing the trip.");
    window.setTimeout(() => setTapHint(null), 2500);
  }, [
    bumpRouteForecastRefresh,
    bumpTrafficRefresh,
    resyncDriveCamera,
    restartNative,
  ]);

  /** Background watchdog + self-heal: drive follow-cam bearing vs ground-truth course-over-ground.
   *  Uses the raw live GPS ref (same stream the follow-cam RAF loop itself reads), not the
   *  map-matched/held nav position — a stale corridor snap could otherwise agree with a wrong
   *  camera bearing and let a real "sideways" case pass unnoticed. */
  useDriveCameraHealth({
    navigationStarted,
    viewMode,
    appForeground,
    userLngLatRef: liveLngLatRef,
    speedMpsRef: liveSpeedMpsRef,
    cameraBearingDegRef: driveMapBearingDegRef,
    lastTravelBearingDegRef: driveLastTravelBearingDegRef,
    puckAnchorDriftPxRef: drivePuckAnchorDriftPxRef,
    onResyncCamera: resyncDriveCamera,
    holdLastGoodMap,
    isOnline,
  });

  /** Background watchdog + self-heal: live Mapbox traffic / construction / closure pipeline. */
  useLiveTrafficHealth({
    navigationStarted,
    appForeground,
    isPlus,
    isOnline,
    settingTrafficEnabled,
    hasMapboxToken: Boolean(env.mapboxToken),
    guidanceRouteId,
    trafficOverlay,
    speedMpsRef,
    bumpTrafficRefresh,
    holdLastGoodMap,
  });

  const {
    nwsAlertsAffectingActiveRoute,
    nwsAlertsForGuidanceAdvisory,
    stormNwsPuckInside,
    localForecastNwsAlerts,
    stormMapGeoJsonForMap,
    routeImpactsForUi,
    routeImpacts,
    advisoryRouteImpacts,
    advisoryStormStripBands,
    routeAheadTimeline,
    routeAheadProgressBands,
    stormOutlookBands,
    routeAheadMapBands,
    routeAlerts,
    trafficBypassContext,
    showTrafficBypassCta,
    nextHazardAtEtaLine,
    corridorTimingLines,
    driveMapRoutes,
    progressRailRoute,
    postedMph,
    postedMphIsClassEstimate,
    progressStripAlerts,
    routePlaceAnchors,
    dotEventMarkers,
    dotRouteAlerts,
    onDotMarkerTap,
  } = useRouteAheadDerivations({
    nwsMapOverlapRouteGeom,
    stormCorridorAlerts,
    effectiveUserLngLat,
    navigationStarted,
    advisoryPlusDetailOn,
    guidanceRoute,
    /* DOT match anchor = the same focus geometry the map paints. During nav
     * that is Core/nav guidance for the guidance slot; otherwise the plan
     * focus leg. Never the uncleared navigationGuidanceGeometryRef alone —
     * that was the Guatemala triangle column. */
    drawnRouteGeometry: focusGeometryForDotMatch({
      navigationStarted,
      focusId: driveMapLineFocusId,
      guidanceRouteId,
      navigationGuidanceGeometry,
      planRoutes: plan.routes,
    }),
    nwsNavCorridorGeom,
    guidanceRouteLengthM,
    userAlongGuidanceM,
    advisoryUserAlongM,
    tioRouteForecast,
    isPlus,
    advisoryLifeSafetyOn,
    radarMosaicMaxIntensity,
    guidanceSlice,
    effectiveUserLngLatRef,
    heavyAdvisoryAlongM,
    scored,
    lineFocusId,
    trafficOverlay,
    corridorWeatherDetail: enrichedCorridorWeatherDetail,
    radarMosaicSamples,
    showTrafficCorridorOnRoute,
    showRoadNoticesOnRoute,
    driveEtaMinutes,
    viewMode,
    trafficDelayMinutesForBypass,
    mapboxToken: env.mapboxToken,
    destLngLat,
    settingTrafficEnabled,
    trafficBypassCompare,
    guidanceRouteId,
    planRoutes: plan.routes,
    lockedNavigationRouteId,
    temporaryGuidanceRouteId: autoRejoinGuidanceRouteId,
    offRouteHoldPreviewActive,
    stormMapGeoJson,
    speedMps,
    horizonMph,
    horizonHazards,
  });

  /* Pre-trip briefing — departure timing + hazards/weather/why for the focused
   * planning leg. Sheet fetches its own hourly scan on open; pill lives in the
   * planning dock beside the route picker. */
  const briefingLetterFor = useCallback(
    (id: string) => routePickItems.find((i) => i.id === id)?.letter ?? "?",
    [routePickItems]
  );
  const tripBriefing = useTripBriefing({
    isPlus,
    route: guidanceRoute ?? null,
    scored,
    slice: guidanceSlice,
    impacts: routeImpacts,
    forecast: tioRouteForecast,
    forecastProvider: env.weatherKitEnabled ? "weatherKit" : "tomorrowIo",
    suggestedRouteId,
    speedMps: speedMps ?? 0,
    weatherKitEnabled: env.weatherKitEnabled,
    tomorrowIoApiKey: env.tomorrowIoApiKey,
    useMiles: roadUsesMiles(effectiveUserLngLat),
    destinationLabel,
    letterFor: briefingLetterFor,
  });

  const stormyBrief = useMemo(() => {
    const focus = plan.routes.find((r) => r.id === lineFocusId) ?? plan.routes[0];
    const facts = stormyFactsFromImpacts(routeImpactsForUi, roadUsesMiles(effectiveUserLngLat));
    return {
      ...facts,
      roads: stormyRoadRefs(focus?.turnSteps),
      forecast: (advisoryNowcastLine ?? "").replace(/\s+/g, " ").trim(),
    };
  }, [plan.routes, lineFocusId, routeImpactsForUi, effectiveUserLngLat, advisoryNowcastLine]);

  const nearbyPoiTipLine = useNearbyPoiTip({
    enabled: Boolean(env.mapboxToken),
    mapboxToken: env.mapboxToken,
    userLngLat: effectiveUserLngLat ?? userLngLat,
    speedMps,
    navigationStarted,
    hazardBannerActive: Boolean(nextHazardAtEtaLine),
    isOnline,
    appForeground,
  });

  const { toggleDemoPlaybackPlaying, resetDemoPlaybackAlongRoute } = useDemoBypassPlayback({
    demoBypassTrafficJamPlus,
    navigationStarted,
    guidanceRoute,
    guidanceRouteId,
    postedMph,
    userLngLatRef,
    demoPlaybackAlongM,
    setDemoPlaybackAlongM,
    demoPlaybackPlaying,
    setDemoPlaybackPlaying,
  });

  const {
    driveApproachBannerPick,
    setDriveApproachDismissedIds,
    hazardApproachAlertsActive,
  } = useDriveApproachBanner({
    isPlus,
    navigationStarted,
    guidanceRoute,
    guidanceRouteId,
    userAlongGuidanceM,
    speedMps,
    routeImpactsForUi,
    demoBypassTrafficJamPlus,
    demoApproachBannerOn,
    demoCloseHazardOn,
  });


  const {
    driveMapRoutesForMap,
    dotEventMarkersForMap,
    deferredNwsAlertGeoJsonForMap,
    navMapLiteMode,
    deferredRouteImpactsForUi,
    mapAlongRouteAlertsForDrive,
    mapStormAlongRouteBandsForDrive,
    driveRouteAheadLine,
  } = useDriveMapOverlays({
    navigationGuidanceGeometry,
    driveMapRoutes,
    navigationStarted,
    guidanceRouteId,
    lineFocusId: driveMapLineFocusId,
    viewMode,
    personalForkPreviewGeometry: personalForkNav.previewGeometry,
    guidanceIsPersonalFork,
    lockedNavigationRouteId,
    guidanceRoute,
    routePlaceAnchors,
    progressStripAlerts,
    routeAheadTimeline,
    advisoryRouteImpacts,
    isPlus,
    advisoryLifeSafetyOn,
    settingStormEnabled,
    nwsMapOverlapRouteGeom,
    stormCorridorAlerts,
    stormMapGeoJson,
    stormMapGeoJsonForMap,
    nwsAlertsAffectingActiveRoute,
    advisoryStormStripBands,
    guidanceRouteLengthM,
    heavyAdvisoryAlongM,
    driveEtaMinutes,
    routeAheadMapBands,
    dataSaverMode,
    plan,
    driveModeUi,
    routeImpactsForUi,
    userAlongGuidanceM,
  });


  const hazardBypass = useHazardBypass({
    computeRoutes,
    setFitTrigger,
    setTapHint,
    getRouteLine: () => guidanceRouteGeomRef.current ?? [],
    route: guidanceRoute,
    alongMeters: userAlongGuidanceM,
    items: routeAheadTimeline,
    isOnline,
    metersToManeuver: metersToBannerManeuver,
  });
  hazardBypassViewRef.current = hazardBypass.noteViewChange;

  useAdvisoryVoiceGuidance({
    enabled: false,
    navigationStarted,
    nextHazardAtEtaLine,
    driveRouteAheadLine,
    nowcastLine: advisoryNowcastLine,
    metersToManeuver: metersToBannerManeuver,
  });
  const { progressPanelAlongM, activeProgressCalloutPanel, progressCalloutUserAlongT, progressCalloutCount } =
    useProgressCalloutPanel({
      navigationStarted,
      advisoryUserAlongM,
      userAlongGuidanceM,
      tripOdometerM,
      guidanceRouteLengthM,
      guidanceRoute,
      orderedRouteIds,
      guidanceRouteId,
      routeAheadTimeline,
      routeAheadProgressBands,
      stormCorridorAlerts: allDisplayableAlerts,
      progressStripAlerts,
      guidanceSlice,
      corridorWeatherDetail: enrichedCorridorWeatherDetail,
      lineFocusId,
      tioRouteForecast,
      radarMosaicSamples,
      liveTrafficNarrative,
      driveEtaMinutes,
      stormOutlookBands,
      advisoryNowcastLine,
      currentNowcast,
      tioMinutePrecip,
      localHourlyForecast,
      nwsAlertsAffectingActiveRoute,
      progressCalloutsOpen,
      progressCalloutDetailScrollRef,
      appForeground,
      isPlus,
      settingWeatherHintsEnabled,
      destLngLat,
      planRoutes: plan.routes,
      bumpRouteForecastRefresh,
      advisoryForecastRepairEnabled: navResourceBudget.advisoryForecastRepairEnabled,
      advisoryWeatherSyncEnabled: navResourceBudget.advisoryWeatherSyncEnabled,
      bumpTrafficRefresh,
    });

  /* Wx-graph diagnostics: the glance panel fails silently when the pipeline
   * produces nothing, so record the enable/block/sample state plus what the
   * outlook actually contained into the drive dump — next drive tells us why
   * a lane drew no line instead of going blank. */
  useEffect(() => {
    const blk = (radarRefreshBlocked || routeForecastRefreshBlocked || "-").slice(0, 40);
    const outlookSteps = activeProgressCalloutPanel.outlookTimeline;
    const outlookTempSteps = outlookSteps.filter((s) => Number.isFinite(s.tempF)).length;
    const outlookPrecipMax = Math.max(
      0,
      ...outlookSteps.map((s) => s.precipPct ?? 0)
    );
    const outlookSamples = activeProgressCalloutPanel.outlookSamples;
    const outlookSampleTemps = outlookSamples.filter((s) =>
      /-?\d+\s*°F/.test(s.headline)
    ).length;
    /* an:/hd: — if ol>0 but tmp:0 with an:-1 the empty temp lane means every
     * anchor source was absent (gated fetches), not a merge bug. */
    const anchorTempF = activeProgressCalloutPanel.anchorTempF;
    const headlineTemp = /-?\d+\s*°F/.test(activeProgressCalloutPanel.wxHeadline)
      ? 1
      : 0;
    setDriveDiagWxDiag(
      `ready:${routeWeatherReady ? 1 : 0} tio:${navResourceBudget.tioRouteFetchEnabled ? 1 : 0} pt:${navResourceBudget.tioPointFetchEnabled ? 1 : 0} fc:${tioRouteForecast?.intervals?.length ?? -1} om:${tioRouteForecast?.openMeteoIntervals ?? 0} mp:${tioMinutePrecip?.minutes?.length ?? -1} hr:${localHourlyForecast?.hours?.length ?? -1} rad:${navResourceBudget.radarRouteSamplingEnabled ? 1 : 0} radarN:${radarMosaicSamples.length} wk:${isWeatherKitTokenBlocked() ? 1 : 0} blk:${blk} ol:${outlookSteps.length} tmp:${outlookTempSteps} pr:${Math.round(outlookPrecipMax)} os:${outlookSamples.length} ot:${outlookSampleTemps} an:${anchorTempF ?? -1} hd:${headlineTemp} wl:${wxLanesDebug.mounts}/${wxLanesDebug.temp}/${wxLanesDebug.precip}/${wxLanesDebug.radar}/${wxLanesDebug.wind}`
    );
  }, [
    routeWeatherReady,
    navResourceBudget,
    radarMosaicSamples.length,
    radarRefreshBlocked,
    routeForecastRefreshBlocked,
    tioRouteForecast?.intervals?.length,
    tioMinutePrecip?.minutes?.length,
    localHourlyForecast?.hours?.length,
    activeProgressCalloutPanel.outlookTimeline,
    activeProgressCalloutPanel.outlookSamples,
    activeProgressCalloutPanel.anchorTempF,
    activeProgressCalloutPanel.wxHeadline,
  ]);

  /* Posted limit for every display surface — route-step maxspeed first, horizon
   * as fallback, class estimate never. Hoisted so the diagnostic trail records
   * exactly what the driver is being shown. */
  const speedLimitDisplayMph = SPEED_LIMIT_DISPLAY_ENABLED
    ? displayedPostedSpeedMph({ route: offRouteGuidanceRoute, alongMeters: userAlongGuidanceM }) ??
      (postedMphIsClassEstimate ? null : postedMph)
    : null;

  /* Speed-source forensic: record what the sign actually displayed, transitions
   * only, minute-anchored — the drive-dump trail that answers data-vs-plumbing. */
  useEffect(() => {
    if (!SPEED_LIMIT_DISPLAY_ENABLED || !navigationStarted) return;
    /* Blank-reason tagging: 657's trails flickered despite the short-gap hold,
     * and the trail couldn't say whether blanks were Mapbox coverage holes (?g)
     * or the guidance route object losing its samples entirely during nav
     * restarts / rejoin legs (?n) — the next drive discriminates. */
    let reason: "n" | "g" | null = null;
    if (speedLimitDisplayMph == null) {
      const samples = offRouteGuidanceRoute?.postedSpeedSamples;
      reason = !samples || samples.length === 0 ? "n" : "g";
    }
    noteSpeedLimitForDiag(speedLimitDisplayMph, reason);
  }, [speedLimitDisplayMph, navigationStarted, offRouteGuidanceRoute]);

  useCarSessionPublish({
    navigationStarted,
    destinationLabel,
    nextHazardAtEtaLine,
    driveRouteAheadLine,
    nowcastLine: advisoryNowcastLine,
    puckColor: settingPuckColor,
    /* CarPlay sign prefers the route-step Directions maxspeed — it moves with
     * the road. Horizon limit is only a fallback, and the class estimate never
     * reaches the car (postedSpeedForDisplay classEstimate gate). */
    speedLimitMph: speedLimitDisplayMph,
    conditions: {
      items: navigationStarted ? routeAheadTimeline : [],
      userAlongMeters: userAlongGuidanceM,
      totalMeters: guidanceRouteLengthM,
      driveEtaMinutes,
      outlook: navigationStarted ? activeProgressCalloutPanel.outlookTimeline : [],
      localForecast: localHourlyForecast,
      nowcast: currentNowcast,
      online: isOnline,
      isPlus,
    },
  });

  /* While CarPlay is attached and a trip is navigating, the phone becomes the
   * detail view (hazards/forecast/progress) instead of a second map that can
   * disagree with the car screen — no map peek: a second moving map is a
   * distraction, and every peek/remount cycle was another unmount of the
   * live map stage (the handshake crash surface). Companion also hides when
   * the car display is "unplugged" — the phone keeps the trip on its own map
   * while CarPlay stays connected for other apps. */
  const carPlayPresence = useCarPlayActive();
  /* Scene-attached is the raw flag — the session pair needs it even while
   * detached so a phone-gone-idle trip can still release the car orphan. */
  const carPlayConnected = carPlayPresence.connected;
  const carPlayActive = carPlayConnected && !carPlayPresence.detached;
  useCarPlaySessionPair(carPlayConnected, navigationStarted, carPlayConnectedRef);
  const carPlayHazardTitles = useCarPlayHazardAlerts(carPlayActive, navigationStarted);
  const showCarPlayCompanion = carPlayActive && navigationStarted;
  const carPlayAdvisoryLine = pickAdvisoryVoiceLine({
    nextHazardAtEtaLine,
    driveRouteAheadLine,
    nowcastLine: advisoryNowcastLine,
  });

  const onStormBarExpandedChange = useCallback(
    (expanded: boolean) => {
      setStormBarExpanded(expanded);
      setFitTrigger((n) => n + 1);
    },
    [setStormBarExpanded]
  );

  /* Route-compare actions live in `useRouteCompareActions` (Phase 4e5b). The hook subscribes
   * to all four state stores (uiStore, routeCompareStore, weatherStore, tripPlanStore)
   * internally; the only App-owned dep is `setFitTrigger`. Names preserved so the existing
   * call sites in `handleTollPreview`, the hazard sheet handler, and the trip-bypass effects
   * stay unchanged. */
  const { activateRouteCompare } = useRouteCompareActions({
    setFitTrigger,
  });

  useMapboxTrafficLineSnap({
    navigationStarted,
    mapboxToken: env.mapboxToken,
    destLngLat,
    guidanceRoute,
    trafficFetchDone,
    routing,
    trafficOverlay,
    lineFocusId,
    userLngLatRef,
    routeGraphEpochRef,
    setPlan,
    setFitTrigger,
    setTapHint,
  });

  useNavAlternateRouteRefresh({
    appForeground,
    navigationStarted,
    viewMode,
    destLngLat,
    dataSaverMode,
    planRoutesLength: plan.routes.length,
    routingRef,
    altRoutesRefreshInFlightRef,
    refreshAlternateRoutesOnly,
  });

  useSeriousHazardAutoFly({
    navigationStarted,
    viewMode,
    guidanceRouteGeometry: guidanceRoute?.geometry,
    guidanceRouteId,
    userLngLat,
    heavyAdvisoryAlongM,
    deferredRouteImpactsForUi,
    seriousHazardAutoFlewRef,
    setMapFocus,
  });

  /** Rt + Mp: explore / plan on the map; Dr is follow-cam after Go. */
  const mapPlanningUi = viewMode === "route" || viewMode === "topdown";
  /** Planning taps must work even if view is briefly still Drive before the kick-out to Rt.
   * Mid-route, map taps stay locked UNLESS the driver armed +Stop — that's the only
   * sanctioned way to drop a pin stop without retargeting the destination by accident. */
  const allowDestinationPick =
    allowsMapDestinationPick(navigationStarted) ||
    (navigationStarted && (addingViaStop || pickingDestination) && mapPlanningUi);
  const routeActive = plan.routes.length > 0;
  const showCompactDest = routeActive && !searchExpanded;
  const showReturnTripButton =
    isPlus &&
    mapPlanningUi &&
    !navigationStarted &&
    !destLngLat &&
    !plan.routes.length &&
    Boolean(returnTripLeg?.geometry.length && returnTripLeg.geometry.length >= 2);
  const returnTripButtonLabel = returnTripLeg
    ? shortenReturnTripLabel(returnTripLeg.returnToLabel)
    : "";

  const {
    showStormAdvisoryChrome,
    showProgressRail,
    progressStripRouteColor,
    radarFrameClockCompact,
    radarFrameTimeLabel,
  } = useProgressRailChrome({
    isPlus,
    advisoryLifeSafetyOn,
    trafficBypassCompare,
    progressRailRoute,
    guidanceRoute,
    orderedRouteIds,
    navigationStarted,
    radarMapOverlayOn,
    radarFrameUtcSec,
  });

  const {
    activityTrailGeoJsonForMap,
    activityTrailPlanningBounds,
    homePreloadBounds,
    activityTrailAboutPanel,
    idleHomeMapFraming,
  } = useActivityTrailMap({
    isPlus,
    activityTrailMapOn,
    setActivityTrailMapOn,
    activityTrailMapLsKey: ACTIVITY_TRAIL_MAP_LS,
    learnEnabled,
    setLearnEnabled,
    homeMapFraming,
    setHomeMapFraming,
    homePreloadEnabled,
    setHomePreloadEnabled,
    activityTrailTick,
    bumpActivityTrailTick: () => setActivityTrailTick((n) => n + 1),
  });

  /* Phase 3c: Go / Stop / clear trip lifecycle (was inline in App). */
  const { clearRoute, proceedGo, handleGo, handleStopAndClear } = useTripLifecycle({
    payFrequentRoutes,
    learnEnabled,
    tollBypassEnabled,
    userLngLat,
    orderedRouteIds,
    primaryRouteId,
    planRouteIds,
    recordLearnedTrip,
    flushActiveLearnedTrip,
    resetTripLearningMachine,
    learnFromCompletedNav: personalForkNav.learnFromCompletedNav,
    resetOffRouteNavigation,
    resetNavigationPlanning,
    bumpRouteForecastRefresh,
    setAddingViaStop,
    setSearchText,
    setSearchPickHits,
    setSuggestions,
    setAllowAutocomplete,
    searchPickQueryRef,
    setGuidanceGeometryEpoch,
    setRecenterPlanningPuckTick,
    setReturnTripLeg,
    setRouting,
    setBypassBusy,
    setRouteError,
    setTollAvoidFailureNote,
    setDemoPlaybackPlaying,
    setDemoPlaybackAlongM,
    navigationStartedRef,
    navGoStartedAtRef,
    navGoGeometryRef,
    navPlannedMainGeometryRef,
    navigationGuidanceGeometryRef,
    lockedNavigationRouteIdRef,
    onPersonalForkRef,
    routeGraphEpochRef,
    routeMainFetchAbortRef,
    altRoutesFetchAbortRef,
    seriousHazardAutoFlewRef,
    tollAcceptedRouteIdsRef,
    pendingGoAfterTollRef,
    preferredAreaRouteMapRef,
    stopNativeGuidance: stopNative,
    tripOdometerMRef,
  });
  const jamHop = useJamHop({
    navigationStarted,
    line: navigationGuidanceGeometry,
    userAlongMeters: userAlongGuidanceM,
    speedMps,
    congestion: trafficOverlay?.[guidanceRouteId]?.congestionNumeric ?? null,
    steps: guidanceRoute?.turnSteps ?? [],
    destLngLat,
    destinationLabel,
    computeRoutes,
    onGo: handleGo,
  });

  const clearRouteRef = useRef(clearRoute);
  clearRouteRef.current = clearRoute;
  const computeRoutesRef = useRef(computeRoutes);
  computeRoutesRef.current = computeRoutes;

  useArrivalDetection({
    demoBypassTrafficJamPlusRef,
    navigationStartedRef,
    navigationPositionLngLatRef,
    navTargetRef,
    guidanceRouteGeomRef,
    userAlongGuidanceMRef,
    guidanceRouteLengthMRef,
    speedMpsRef,
    viaStopsRef,
    activeViaIndexRef,
    destLngLatRef,
    destinationLabelRef,
    computeRoutesRef,
    clearRouteRef,
    setTapHint,
  });

  /** Make this leg the primary (slot A / blue); used after Go, hazard “use this route”, and bypass. */
  /* Route promote / personal-fork / preview-select flow lives in
   * `nav/useRouteSelectionFlow.ts`. */
  const { handlePromoteRouteToPrimary, handlePreviewRouteSelect, commitPersonalFork } =
    useRouteSelectionFlow({
      plan,
      planRouteIds,
      orderedRouteIds,
      navigationStarted,
      viewMode,
      navigationStartedRef,
      lockedNavigationRouteIdRef,
      routingPreferenceRef,
      onPersonalForkRef,
      navPlannedMainGeometryRef,
      personalForkNav,
      personalForkMainGeometry,
      guidanceGeometry: guidanceRoute?.geometry,
      userAlongGuidanceM,
      autoRejoinGuidanceRouteId,
      offRouteLatched,
      offRouteHoldPreviewActive,
      setPlan,
      setRouteSlotOrder,
      setPreviewLegIndex,
      setViewMode,
      setTapHint,
      setFitTrigger,
      adoptLockedRouteGeometry,
      resetOffRouteNavigation,
      clearDetourGuidance,
      restartNative,
      onNavigatingPromote: handleNavigatingPromote,
    });

  /* Stormy's action dispatch lives in `stormy/useStormyAct.ts` — voice replies
   * become place picks, Go, route selects, radar toggles, and ETA shares. */
  const runStormyAct = useStormyAct({
    acceptSpokenChoice,
    resolveSpokenPlace,
    handleGo,
    handlePreviewRouteSelect,
    handleStopAndClear,
    setShowRadar,
    onRecenter: () => {
      setHomePuckFollow("follow");
      setRecenterPlanningPuckTick((n) => n + 1);
    },
    forecastPlaceShort,
    refreshTripInPlace,
    etaShareData,
  });

  /* Toll-prompt lifecycle lives in `nav/useTollAvoidFlow.ts` — the route-compute
   * prompt effect, the continue handler, and the toll-free preview kickoff. */
  const { setTollRoutePrompt, handleTollContinue, handleTollPreview } =
    useTollAvoidFlow({
      tollBypassEnabled,
      navigationStarted,
      routing,
      planRoutes: plan.routes,
      orderedRouteIds,
      previewLegIndex,
      compareActive: Boolean(trafficBypassCompare),
      proceedGo,
      setViewMode,
      setFitTrigger,
      setTollAvoidBusy,
      setTollAvoidFailureNote,
      tollAcceptedRouteIdsRef,
      pendingGoAfterTollRef,
      userLngLat,
      mapboxToken: env.mapboxToken,
      isPlus,
      stormAlertsForRouting,
      stormEnabled: settingStormEnabled,
      activateRouteCompare,
    });

  /** Close hazard sheet + advisory panel, then run (helps WKWebView apply view/focus changes). */
  const runAfterHazardSheetAction = useCallback(
    (action: () => void) => {
      setRouteHazardSheet(null);
      setActiveDotMarkerId(null);
      onStormBarExpandedChange(false);
      window.requestAnimationFrame(() => {
        window.setTimeout(action, 0);
      });
    },
    [onStormBarExpandedChange]
  );

  const activeDotMarkerId = useUiStore((s) => s.activeDotMarkerId);
  useEffect(() => {
    if (dotRouteAlerts.length > 0 && !routeHazardSheet && activeDotMarkerId) {
      const routeId = guidanceRoute?.id ?? "";
      setRouteHazardSheet({ routeId, alerts: dotRouteAlerts });
      const marker = dotEventMarkers?.find((m) => m.id === activeDotMarkerId);
      if (marker) {
        setMapFocus({ kind: "hazardOverview", hazardLng: marker.lngLat[0], hazardLat: marker.lngLat[1] });
      }
    }
  }, [dotRouteAlerts, routeHazardSheet, guidanceRoute?.id, activeDotMarkerId, dotEventMarkers, setRouteHazardSheet, setMapFocus]);

  const {
    handleTrafficBypassCompareSelect,
    handleTrafficBypassCompareCancel,
    handleTrafficBypassCompareConfirm,
    handleTrafficBypassFromHere,
    openDemoTrafficBypassCompareMock,
    hazardSheetAlternateAvailable,
    handleHazardSheetTryAlternate,
  } = useTrafficBypassFlow({
    isPlus,
    mapboxToken: env.mapboxToken,
    learnEnabled,
    settingStormEnabled,
    tollBypassEnabled,
    navigationStarted,
    demoBypassTrafficJamPlus,
    userLngLat,
    effectiveUserLngLat,
    destLngLat,
    destinationLabel,
    guidanceRoute,
    guidanceRouteId,
    userAlongGuidanceM,
    driveEtaMinutes,
    plan,
    scored,
    stormAlertsForRouting,
    routeImpactsForUi,
    trafficBypassContext,
    alternateBypassRouteId,
    routeHazardSheet,
    trafficBypassCompareRef,
    navigationStartedRef,
    routeGraphEpochRef,
    tollAcceptedRouteIdsRef,
    pendingGoAfterTollRef,
    setPlan,
    setRouteSlotOrder,
    setPreviewLegIndex,
    setViewMode,
    setFitTrigger,
    setTapHint,
    setTollRoutePrompt,
    setTollAvoidFailureNote,
    setTrafficBypassCompare,
    setBypassBusy,
    activateRouteCompare,
    handlePromoteRouteToPrimary,
    onTrafficConfirmWhileNavigating: (geometry) => {
      navigationGuidanceGeometryRef.current = geometry;
      setGuidanceGeometryEpoch((n) => n + 1);
      setAlongHoldResetKey((n) => n + 1);
    },
    proceedGo,
    computeRoutes,
    runAfterHazardSheetAction,
  });


  const handleDriveCameraBearingDeg = useCallback((deg: number | null) => {
    setDriveMapBearingDeg((prev) => {
      if (deg == null) return null;
      if (prev != null && Math.abs(prev - deg) < 1.5) return prev;
      return deg;
    });
  }, []);

  const { handleQuickReportIssue, handleAdvisoryNwsClick } = useAdvisoryInteractions({
    env,
    viewMode,
    navigationStarted,
    destLngLat,
    lineFocusId,
    guidanceRoute,
    advisoryStormStripBands,
    setRouteHazardSheet,
  });

  /** Stop navigation and clear the trip (single “cancel everything” control). */
  /* handleStopAndClear comes from useTripLifecycle (Phase 3c). */

  const {
    recordedSuggestName,
    recordedEndLabel,
    recordedStartLabel,
    setRecordedEndLabel,
    setRecordedStartLabel,
    handleSaveCurrentDestination,
    handleSaveCurrentLocation,
    openSaveRouteSheet,
    handleLoadSavedRoute,
    handleReturnToPreviousDestination,
    handleStartRecordingPath,
    handleStopRecordingSave,
    handleDiscardRecordingPath,
  } = useSavedTripActions({
    destLngLat,
    destinationLabel,
    userLngLat,
    locationError,
    forecastPlaceShort,
    mapboxToken: env.mapboxToken,
    canAddPlace,
    canAddRoute,
    plan,
    lineFocusId,
    returnTripLeg,
    addPlace,
    resetNavigationPlanning,
    setPlan,
    setDestLngLat,
    setDestinationLabel,
    setSearchText,
    setSearchExpanded,
    setAllowAutocomplete,
    setRouteError,
    setSuggestions,
    setViewMode,
    setFitTrigger,
    setSavedDrawerOpen,
    setTapHint,
    setPendingSave,
    startRouteRecording,
    tryFinishRecording,
    discardRouteRecording,
  });

  useRecordedSaveLabels({
    pendingSave,
    mapboxToken: env.mapboxToken,
    setRecordedEndLabel,
    setRecordedStartLabel,
  });

  const handleInspectTrafficStop = useCallback(() => {
    const trafficAlert = routeAlerts.find(
      (a) =>
        a.corridorKind === "traffic" &&
        (a.id === "traffic-delay" || /stopped|closure|blocked|jam/i.test(`${a.title} ${a.detail}`))
    );
    if (trafficAlert) {
      setMapFocus({
        kind: "hazardOverview",
        hazardLng: trafficAlert.lngLat[0]!,
        hazardLat: trafficAlert.lngLat[1]!,
      });
      return;
    }
    if (guidanceRoute?.geometry?.length) {
      const tLeg = trafficOverlay?.[guidanceRouteId];
      const anchor = trafficCongestionAnchorFraction(tLeg ?? null);
      if (anchor == null) return;
      const p = pointAlongPolyline(guidanceRoute.geometry, anchor);
      if (p) {
        setMapFocus({
          kind: "hazardOverview",
          hazardLng: p[0],
          hazardLat: p[1],
        });
      }
    }
  }, [routeAlerts, guidanceRoute?.geometry, trafficOverlay, guidanceRouteId]);

  const advisoryRoadDetailRows = useMemo(
    () =>
      buildAdvisoryRoadDetailRows({
        guidanceRouteId,
        trafficOverlay,
        routeAlerts,
        onInspectTrafficStop: handleInspectTrafficStop,
      }),
    [guidanceRouteId, trafficOverlay, routeAlerts, handleInspectTrafficStop]
  );

  const activityBusyLabel = useDebouncedBusyLabel({
    routing,
    bypassBusy,
    suggestLoading,
    isPlus,
    navigationStarted,
    planRoutesLength: plan.routes.length,
    trafficFetchDone,
    settingTrafficEnabled,
    mapboxToken: env.mapboxToken,
    isOnline,
    stormLoading,
    advisoryLifeSafetyOn,
    stormCorridorAlertCount: stormCorridorAlerts.length,
    stormMapFeatureCount: stormMapGeoJson?.features?.length ?? 0,
  });

  /* Phase 3a/3b + peel: DriveMap + StormAdvisoryBar prop bags assembled together so App JSX
   * stays a thin spread. */
  /* Hazard picked in the PiP Wx graph / advisory / route-info rail — PiP
   * flies to it on iPad; on phone (no PiP) the main map flies instead. */
  const [pipFocusHazard, setPipFocusHazard] = useState<{ lngLat: LngLat; label?: string } | null>(null);
  const handlePipHazardSelect = useCallback(
    (id: string) => {
      const imp =
        routeImpactsForUi.find((i) => i.id === id) ?? routeImpacts.find((i) => i.id === id);
      if (!imp) return;
      setPipFocusHazard({ lngLat: imp.lngLat, label: imp.driverHeadline });
      setMapFocus({
        kind: "hazardOverview",
        hazardLng: imp.lngLat[0]!,
        hazardLat: imp.lngLat[1]!,
      });
    },
    [routeImpactsForUi, routeImpacts]
  );
  /* Countdown ticker tap — same map focus as the PiP pick, plus the hazard
   * sheet so the driver sees WHAT the hazard is without digging. */
  const handleHazardTickerPress = useCallback(
    (id: string) => {
      const imp =
        routeImpactsForUi.find((i) => i.id === id) ?? routeImpacts.find((i) => i.id === id);
      if (!imp) return;
      setPipFocusHazard({ lngLat: imp.lngLat, label: imp.driverHeadline });
      setMapFocus({
        kind: "hazardOverview",
        hazardLng: imp.lngLat[0]!,
        hazardLat: imp.lngLat[1]!,
      });
      setRouteHazardSheet({
        routeId: guidanceRoute?.id ?? "",
        alerts: [routeImpactToRouteAlert(imp, { longDetail: true })],
      });
    },
    [routeImpactsForUi, routeImpacts, guidanceRoute?.id, setMapFocus, setRouteHazardSheet]
  );
  /* Bypass compare candidate geometry → PiP alternate line (wired in Phase 3). */
  const pipAlternateGeometry: LngLat[] | null = null;

  const { driveMapProps, stormAdvisoryBarProps } = useAppMapChromeProps({
    driveMap: {
      routes: driveMapRoutesForMap,
      lineFocusId: driveMapLineFocusId,
      suggestedRouteId,
      userLngLat: effectiveUserLngLat,
      liveLngLatRef,
      liveSpeedMpsRef,
      liveHeadingRef,
      fitTrigger,
      heading,
      routeBuildBusy: routing,
      driveRouteBearingDeg,
      metersToBannerManeuver,
      driveOffRouteForwardFraming,
      followingTemporaryGuidance: Boolean(autoRejoinGuidanceRouteId),
      speedMps,
      allowDestinationPick,
      topdownZoomRef,
      onMapClick: handleMapClick,
      savedPlaces,
      savedPlacesVisible: showOnMap,
      onSavedPlaceClick: handleSavedMarkerClick,
      orderedRouteIds,
      radarMapOverlayOn,
      dataSaverMode,
      navMapLiteMode,
      isOnline,
      onRadarFrameUtcSec: setRadarFrameUtcSec,
      alongRouteAlerts: mapAlongRouteAlertsForDrive,
      corridorRouteGeometry: guidanceRoute?.geometry,
      stormAlongRouteBands: mapStormAlongRouteBandsForDrive,
      recordingActive,
      recordingPathPreview,
      weatherAlertGeoJson: deferredNwsAlertGeoJsonForMap,
      stormBarVisible: showStormAdvisoryChrome,
      recenterPlanningPuckTick,
      navigationGuidanceGeometry,
      navPositionOnRoute: effectiveNavPosition.onRoute,
      userAlongGuidanceM,
      isPlus,
      hasMapboxToken: Boolean(env.mapboxToken),
      onDriveCameraBearingDeg: handleDriveCameraBearingDeg,
      lockedNavigationRouteId,
      activityTrailGeoJson: activityTrailGeoJsonForMap,
      guidanceRouteLengthM,
      maxPlanRouteLengthM,
      activityTrailPlanningBounds,
      idleHomeMapFraming,
      homePuckFollow,
      setHomePuckFollow,
      learnEnabled,
      homePreloadEnabled,
      homePreloadBounds,
      searchPickMarkers: searchPickMarkersForMap,
      onSearchPickMarkerClick: handleSearchPickFromMap,
      dotEventMarkers: dotEventMarkersForMap,
      onDotEventMarkerClick: onDotMarkerTap,
      progressRailVisible: showProgressRail,
      offRouteRejoinCompareActive: offRouteHoldPreviewActive || detourAutoActive,
      followCamResyncKey,
      lastTravelBearingDegOutRef: driveLastTravelBearingDegRef,
      puckAnchorDriftPxOutRef: drivePuckAnchorDriftPxRef,
      holdLastGoodMap,
      nativeFollowCamera: nativeNavActive ? nativeFollowCamera : null,
      nativeDriveMapActive: shouldUseNativeDriveMapShell({
        nativeNavActive,
        navigationStarted,
        viewMode,
      }),
      hazardBypassActive: hazardBypass.active,
      onHazardBypassPull: hazardBypass.pull,
    },
    stormAdvisoryBar: {
      isPlus,
      tioRouteForecast,
      allDisplayableAlerts,
      nwsAlertsForGuidanceAdvisory,
      stormNwsPuckInside,
      trafficDelayMinutes: guidanceSlice?.trafficDelayMinutes ?? 0,
      trafficRerouteEligible: Boolean(
        TRAFFIC_BYPASS_ENABLED &&
          isPlus &&
          env.mapboxToken &&
          userLngLat &&
          destLngLat &&
          guidanceRoute &&
          showTrafficBypassCta
      ),
      onTrafficBypassFromHere: handleTrafficBypassFromHere,
      bypassBusy,
      hasGuidanceRoute: Boolean(guidanceRoute?.geometry && guidanceRoute.geometry.length >= 2),
      advisoryRoadDetailRows,
      advisoryRouteImpacts,
      passengerRouteImpacts: routeImpactsForUi,
      advisoryStormStripBands,
      routeAheadTimeline,
      routeTotalMeters: guidanceRouteLengthM,
      userAlongMeters: advisoryUserAlongM,
      planEtaMinutes: guidanceRoute?.baseEtaMinutes ?? null,
      driveEtaMinutes: driveEtaMinutes ?? null,
      onBarExpandedChange: onStormBarExpandedChange,
      onNwsAlertClick: handleAdvisoryNwsClick,
      busyLabel: activityBusyLabel,
      staleWeatherNote: routeForecastRefreshBlocked,
      onRefreshWeather: handleRefreshRouteInfoWeather,
      driveModeUi,
      driveRouteAheadLine,
      nextHazardAtEtaLine,
      corridorTimingLines,
      advisoryPlusDetailOn,
      advisoryPromoLines,
      isOnline,
      dataLow: lowDataAdvisory || linkTooWeak,
      advisoryNowcastLine,
      currentNowcast,
      forecastAreaLabel,
      nearbyPoiTipLine,
      tioMinutePrecip,
      localHourlyForecast,
      localDailyForecast,
      localForecastNwsAlerts,
      localForecastPanelLoading,
      weatherKitPrimary: env.weatherKitEnabled,
      forecastLngLat: userLngLat,
      routePlaceAnchors,
      turnSteps: guidanceRoute?.turnSteps ?? null,
      metersToManeuver: metersToBannerManeuver,
      onOpenAbout: () => setAboutOpen(true),
      basicStatusPanelPromos,
      showDataSaverHint,
      onDismissDataSaverHint: dismissDataSaverHintAction,
    },
  });

  /* Next-hazard sync: one queue feeds the iPad countdown card, the
   * route-info / advisory highlight, and the map route-line beacon. */
  const hazardQueueInput = useMemo<DriveHazardQueueInput>(
    () => ({
      items: routeAheadTimeline,
      isPlus,
      isOnline,
      navigationStarted,
      viewMode,
      userAlongMeters: userAlongGuidanceM,
      metersToManeuver: metersToBannerManeuver,
      miles: roadUsesMiles(effectiveUserLngLat),
      offRoute: offRouteLatched,
      totalMeters: guidanceRouteLengthM,
      planEtaMinutes: guidanceRoute?.baseEtaMinutes ?? null,
      driveEtaMinutes: driveEtaMinutes ?? null,
    }),
    [
      routeAheadTimeline,
      isPlus,
      isOnline,
      navigationStarted,
      viewMode,
      userAlongGuidanceM,
      metersToBannerManeuver,
      effectiveUserLngLat,
      offRouteLatched,
      guidanceRouteLengthM,
      guidanceRoute?.baseEtaMinutes,
      driveEtaMinutes,
    ]
  );
  /* Highlight/beacon track the same "next" hazard in every nav view — the
   * countdown card itself stays drive-view only via selectDriveHazardQueue. */
  const nextDriveHazard = useMemo(
    () => selectNextDriveHazardItem(hazardQueueInput, { anyNavView: true }),
    [hazardQueueInput]
  );
  const nextHazardId = nextDriveHazard?.id ?? null;
  /* Pulsing beacon retired — Bill: the on-line hazard triangle does the job;
   * the flashing red dot read as something else entirely (Nov 18, 2026). */
  const nextHazardBeacon = null;
  const stormAdvisoryBarPropsWithNext = useMemo(
    () => ({ ...stormAdvisoryBarProps, highlightedHazardId: nextHazardId }),
    [stormAdvisoryBarProps, nextHazardId]
  );
  const driveMapPropsWithBeacon = useMemo(
    () => ({
      ...driveMapProps,
      nextHazardBeacon,
      onNextHazardBeaconPress: handleHazardTickerPress,
    }),
    [driveMapProps, nextHazardBeacon, handleHazardTickerPress]
  );

  return (
    <div
      className={buildAppShellClassName({
        navigationStarted,
        isDriveView: viewMode === "drive",
        isTopdownView: viewMode === "topdown",
        showProgressRail,
        trafficBypassCompareActive: Boolean(trafficBypassCompare),
        basemapNight,
        landscapeHandLeft: settingLandscapeSideHand === "left",
        radarFrameTimeVisible: radarMapOverlayOn && radarFrameUtcSec != null,
        basicAdBannerReservesSpace: basicAdBanner.reservesBottomSpace,
        nativeDriveMap: shouldUseNativeDriveMapShell({
          nativeNavActive,
          navigationStarted,
          viewMode,
        }),
      })}
      style={buildAppShellStyle(basicAdBanner.bannerLiftPx)}
    >
      {import.meta.env.DEV ? (
        <div
          className="stormpath-build-stamp"
          title="Local Vite dev. Marketing / store version is not kept in sync here; bump package.json only when cutting a release."
          aria-label="Development mode"
        >
          Dev
        </div>
      ) : null}
      {showCarPlayCompanion ? (
        <CarPlayCompanionView
          destinationLabel={destinationLabel}
          etaMinutes={carPlayEtaMinutes}
          distanceRemainingM={carPlayDistanceRemainingM}
          advisoryLine={carPlayAdvisoryLine}
          speedLimitMph={speedLimitDisplayMph}
          conditions={{
            items: routeAheadTimeline,
            userAlongMeters: userAlongGuidanceM,
            totalMeters: guidanceRouteLengthM,
            driveEtaMinutes,
            outlook: activeProgressCalloutPanel.outlookTimeline,
            localForecast: localHourlyForecast,
            nowcast: currentNowcast,
            online: isOnline,
            isPlus,
          }}
          rail={{
            stripGeometry: progressRailRoute?.geometry ?? [],
            userLngLat: effectiveUserLngLat,
            stripAlerts: progressStripAlerts,
            radarIntensity: guidanceSlice?.radarIntensity ?? 0,
            stripRouteColor: progressStripRouteColor,
            stripTurnSteps:
              progressRailRoute?.turnSteps && progressRailRoute.turnSteps.length >= 2
                ? progressRailRoute.turnSteps
                : undefined,
            fallbackTurnSteps: turnSteps,
            stormBands: routeAheadProgressBands,
            radarSliceSamples: radarMosaicSamples,
            radarSliceLoopFrames,
            tripOdometerM,
            timeline: routeAheadTimeline,
            routeWide: activeProgressCalloutPanel.routeWide,
            outlookSteps: activeProgressCalloutPanel.outlookTimeline,
            outlookSamples: activeProgressCalloutPanel.outlookSamples,
            radarMosaicSamples,
            radarStatusNote:
              radarRefreshBlocked ??
              (radarMosaicSamples.length > 0 ? formatRadarSampleAge(radarMosaicUpdatedAt) : null),
            windPoints: activeProgressCalloutPanel.windPoints,
            gustLinePoints: activeProgressCalloutPanel.gustLinePoints,
            gustSpikePoints: activeProgressCalloutPanel.gustSpikePoints,
            fallbackSegments: activeProgressCalloutPanel.segments.filter(
              (s) => !(s.key ?? "").startsWith("route-ahead-")
            ),
            planEtaMinutes: guidanceRoute?.baseEtaMinutes ?? null,
            progressAlongM: progressPanelAlongM,
            railTotalMeters: progressRailRoute ? polylineLengthMeters(progressRailRoute.geometry) : guidanceRouteLengthM,
            userAlongT: progressCalloutUserAlongT,
            stripTint: activeProgressCalloutPanel.stripTint,
            detailScrollRef: progressCalloutDetailScrollRef,
          }}
          advisory={stormAdvisoryBarPropsWithNext}
          carAlertedHazardTitles={carPlayHazardTitles}
          useMiles={roadUsesMiles(effectiveUserLngLat)}
          onEndTrip={handleStopAndClear}
          onUnplug={() => void detachCarPlayGuidance()}
          onOpenInfo={() => setAboutOpen(true)}
          onOpenTools={() => setToolsOpen(true)}
          onRefreshWeather={handleRefreshRouteInfoWeather}
          weatherRefreshing={routeInfoWeatherRefreshing}
          weatherRefreshNote={routeInfoRefreshNote}
          weatherRefreshNoteTone={routeInfoRefreshNoteTone}
          radarAccessToken={env.mapboxToken}
          tomorrowIoApiKey={env.tomorrowIoApiKey}
        />
      ) : (
      <AppMapStage driveMapProps={driveMapPropsWithBeacon}>
        <div className="nav-drive-overlay-stack">
            {!trafficBypassCompare ? (
            <AppTopNavCluster
              navigationStarted={navigationStarted}
              hasPlanRoutes={plan.routes.length > 0}
              turnSteps={bannerTurnSteps}
              bannerTurnIndex={bannerTurnIndex}
              metersToBannerManeuver={metersToBannerManeuver}
              bannerInstructionOverride={bannerInstructionOverride}
              bannerCurrentRoadName={bannerCurrentRoadName}
              bannerCurrentRoadRef={bannerCurrentRoadRef}
              bannerTravelingStepIndex={bannerTravelingStepIndex}
              personalForkShowChip={personalForkNav.showChip}
              personalForkShowCommittedChip={personalForkNav.showCommittedChip}
              personalForkOffer={personalForkNav.offer}
              onTakePersonalFork={() => commitPersonalFork()}
              onDismissPersonalFork={() => personalForkNav.dismissForTrip()}
              showStormAdvisoryChrome={showStormAdvisoryChrome}
              stormAdvisoryBarProps={stormAdvisoryBarPropsWithNext}
              guidanceOnCarPlay={carPlayActive && navigationStarted}
              isPlus={isPlus}
              activityBusyLabel={activityBusyLabel}
              dockNote={
                tapHint
                  ? { text: tapHint, tone: "warn" }
                  : routing && !navigationStarted && destLngLat
                    ? { text: "Planning your route…", tone: "info" }
                    : null
              }
              speedLimitMph={showCarPlayCompanion ? null : speedLimitDisplayMph}
              hazardApproachAlertsActive={hazardApproachAlertsActive}
              driveApproachBannerPick={driveApproachBannerPick}
              hazardTickerSlot={
                <DriveHazardTicker
                  items={routeAheadTimeline}
                  isPlus={isPlus}
                  isOnline={isOnline}
                  navigationStarted={navigationStarted}
                  viewMode={viewMode}
                  userAlongMeters={userAlongGuidanceM}
                  offRoute={offRouteLatched}
                  metersToManeuver={metersToBannerManeuver}
                  miles={roadUsesMiles(effectiveUserLngLat)}
                  bendHazardId={hazardBypass.hazardId}
                  onBend={hazardBypass.enter}
                  onDismissBend={hazardBypass.dismissHazard}
                  onPressHazard={handleHazardTickerPress}
                />
              }
              jamHopSlot={
                jamHop.offer ? (
                  <JamHopBanner
                    offer={jamHop.offer}
                    busy={jamHop.busy}
                    onTake={jamHop.take}
                    onDismiss={jamHop.dismiss}
                  />
                ) : null
              }
              showTrafficBypassCta={showTrafficBypassCta}
              bypassBusy={bypassBusy}
              setDemoApproachBannerOn={setDemoApproachBannerOn}
              setDemoCloseHazardOn={setDemoCloseHazardOn}
              setDriveApproachDismissedIds={setDriveApproachDismissedIds}
              openDemoTrafficBypassCompareMock={openDemoTrafficBypassCompareMock}
              handleTrafficBypassFromHere={handleTrafficBypassFromHere}
            />
            ) : null}
            {showProgressRail && (
              <AppProgressRail
                onBend={hazardBypass.manualAvailable ? () => {
                  setProgressCalloutsOpen(false);
                  hazardBypass.enter();
                } : undefined}
                bendOnline={isOnline}
                progressCalloutsOpen={progressCalloutsOpen}
                onProgressCalloutsOpenChange={setProgressCalloutsOpen}
                progressCalloutCount={progressCalloutCount}
                showRefresh={
                  isPlus &&
                  Boolean(
                    env.weatherKitEnabled ||
                      env.openWeatherApiKey ||
                      (routeWeatherReady &&
                        guidanceRoute?.geometry &&
                        guidanceRoute.geometry.length >= 2)
                  )
                }
                routeInfoWeatherRefreshing={routeInfoWeatherRefreshing}
                routeInfoRefreshNote={routeInfoRefreshNote}
                routeInfoRefreshNoteTone={routeInfoRefreshNoteTone}
                onRefreshRouteInfoWeather={handleRefreshRouteInfoWeather}
                routeAheadTimeline={routeAheadTimeline}
                routeWide={activeProgressCalloutPanel.routeWide}
                outlookSteps={activeProgressCalloutPanel.outlookTimeline}
                outlookSamples={activeProgressCalloutPanel.outlookSamples}
                radarMosaicSamples={radarMosaicSamples}
                radarSliceLoopFrames={radarSliceLoopFrames}
                radarRefreshBlocked={radarRefreshBlocked}
                radarMosaicUpdatedAt={radarMosaicUpdatedAt}
                windPoints={activeProgressCalloutPanel.windPoints}
                gustLinePoints={activeProgressCalloutPanel.gustLinePoints}
                gustSpikePoints={activeProgressCalloutPanel.gustSpikePoints}
                fallbackSegments={activeProgressCalloutPanel.segments.filter(
                  (s) => !s.key.startsWith("route-ahead-")
                )}
                guidanceRouteLengthM={guidanceRouteLengthM}
                progressPanelAlongM={progressPanelAlongM}
                planEtaMinutes={guidanceRoute?.baseEtaMinutes ?? null}
                driveEtaMinutes={driveEtaMinutes ?? null}
                progressCalloutUserAlongT={progressCalloutUserAlongT}
                stripTint={activeProgressCalloutPanel.stripTint}
                progressCalloutDetailScrollRef={progressCalloutDetailScrollRef}
                progressRailRouteGeometry={progressRailRoute?.geometry ?? []}
                effectiveUserLngLat={effectiveUserLngLat}
                progressStripAlerts={progressStripAlerts}
                radarIntensity={guidanceSlice?.radarIntensity ?? 0}
                progressStripRouteColor={progressStripRouteColor}
                progressRailRouteTurnSteps={
                  progressRailRoute?.turnSteps && progressRailRoute.turnSteps.length >= 2
                    ? progressRailRoute.turnSteps
                    : undefined
                }
                turnSteps={turnSteps}
                routeAheadProgressBands={routeAheadProgressBands}
                driveModeUi={driveModeUi}
                tripOdometerM={tripOdometerM}
                navigationStarted={navigationStarted}
                nextHazardId={nextHazardId}
                onHazardSelect={handlePipHazardSelect}
              />
            )}
          </div>

        <AppHazardSheetsHost
          routeHazardSheet={routeHazardSheet}
          hazardSheetAlternateAvailable={hazardSheetAlternateAvailable}
          bypassBusy={bypassBusy}
          onCloseRouteHazardSheet={() => {
            setRouteHazardSheet(null);
            /* The DOT-dot sheet re-opens while activeDotMarkerId stays set —
             * clearing it is what actually lets the sheet close. */
            setActiveDotMarkerId(null);
          }}
          handleHazardSheetTryAlternate={handleHazardSheetTryAlternate}
          tollAvoidFailureNote={tollAvoidFailureNote}
          tollAvoidBusy={tollAvoidBusy}
          routing={routing}
          handleTollContinue={handleTollContinue}
          handleTollPreview={handleTollPreview}
        />

        <Suspense fallback={null}>
          <SavedDestinationsDrawer
          open={savedDrawerOpen}
          onClose={() => setSavedDrawerOpen(false)}
          maxSavedPlaces={savedPlacesMax}
          maxSavedRoutes={savedRoutesMax}
          canSavePlace={canAddPlace}
          canSaveRoute={canAddRoute}
          places={savedPlaces}
          showOnMap={showOnMap}
          onToggleShowOnMap={setShowOnMap}
          onGo={(lngLat, label) => handleSavedPlaceNavigate(lngLat, label)}
          onRename={updateName}
          onDelete={removePlace}
          onSaveCurrent={destLngLat ? handleSaveCurrentDestination : null}
          onSaveCurrentLocation={userLngLat ? () => void handleSaveCurrentLocation() : null}
          currentLocationLabel={forecastAreaLabel}
          currentDestLabel={destinationLabel || null}
          currentDestLngLat={destLngLat}
          savedRoutes={savedTripRoutes}
          onSaveCurrentRoute={
            plan.routes.some((r) => r.geometry.length >= 2) && destLngLat ? openSaveRouteSheet : null
          }
          onGoSavedRoute={handleLoadSavedRoute}
          onRenameSavedRoute={updateSavedTripRouteName}
          onDeleteSavedRoute={removeSavedTripRoute}
          onStartRecordingPath={userLngLat && !recordingActive ? handleStartRecordingPath : null}
          recordingActive={recordingActive}
        />
        </Suspense>

        <PendingSaveSheets
          pendingSave={pendingSave}
          recordedSuggestName={recordedSuggestName}
          recordedStartLabel={recordedStartLabel}
          recordedEndLabel={recordedEndLabel}
          addSavedTripRoute={addSavedTripRoute}
          dismissCluster={dismissCluster}
          setPendingSave={setPendingSave}
          setTapHint={setTapHint}
        />

        <AppStatusBanners
          hasMapboxToken={Boolean(env.mapboxToken)}
          isNetlifyHost={
            typeof window !== "undefined" && window.location.hostname.includes("netlify.app")
          }
          devLocOverrideLngLat={devLocOverrideLngLat}
          locationFixSource={locationFixSource}
          locationError={locationError}
          routeError={routeError}
          safetyAck={safetyAck}
          onSafetyAck={() => setSafetyAck(true)}
          onReportIssue={
            env.supportEmail || env.supportUrl ? handleQuickReportIssue : null
          }
          isOnline={isOnline}
          pendingRoute={pendingRoute}
          onCancelPendingRoute={() => usePendingRouteStore.getState().clearPending()}
          routeSignalNote={routeSignalNote}
          navigationStarted={navigationStarted}
          hasPlanRoutes={plan.routes.length > 0}
          hasDest={Boolean(destLngLat)}
          driveModeUi={driveModeUi}
          isPlus={isPlus}
          demoBypassTrafficJamPlus={demoBypassTrafficJamPlus}
          demoPlaybackPlaying={demoPlaybackPlaying}
          demoApproachBannerOn={demoApproachBannerOn}
          demoCloseHazardOn={demoCloseHazardOn}
          trafficBypassCompareOpen={Boolean(trafficBypassCompare)}
          onToggleDemoPlayback={toggleDemoPlaybackPlaying}
          onResetDemoPlayback={resetDemoPlaybackAlongRoute}
          onToggleDemoApproachBanner={() => {
            setDemoApproachBannerOn((v) => !v);
            if (demoCloseHazardOn) setDemoCloseHazardOn(false);
          }}
          onToggleDemoCloseHazard={() => {
            setDemoCloseHazardOn((v) => !v);
            if (demoApproachBannerOn) setDemoApproachBannerOn(false);
          }}
          onOpenDemoCompare={openDemoTrafficBypassCompareMock}
        />

        <AppBottomChrome
          handleTrafficBypassCompareSelect={handleTrafficBypassCompareSelect}
          handleTrafficBypassCompareConfirm={handleTrafficBypassCompareConfirm}
          handleTrafficBypassCompareCancel={handleTrafficBypassCompareCancel}
          recordingActive={recordingActive}
          trafficBypassCompareActive={Boolean(trafficBypassCompare)}
          recordingPointCount={recordingPointCount}
          recordingLengthM={recordingLengthM}
          handleStopRecordingSave={handleStopRecordingSave}
          handleDiscardRecordingPath={handleDiscardRecordingPath}
          navigationStarted={navigationStarted}
          viewMode={viewMode}
          driveMapBearingDeg={driveMapBearingDeg}
          onOpenAbout={() => setAboutOpen(true)}
          onOpenTools={() => setToolsOpen(true)}
          panelWidgets={
            navigationStarted ? (
              <>
                <CollapsiblePanelSection id="tbt" label="turn-by-turn">
                  <div id="ipad-panel-tbt-slot" className="ipad-panel-tbt-slot" />
                </CollapsiblePanelSection>
                <CollapsiblePanelSection id="hazard" label="hazard alerts">
                  <LandscapeHazardPanel
                    {...hazardQueueInput}
                    bendHazardId={hazardBypass.hazardId}
                    onBend={hazardBypass.enter}
                    onDismissBend={hazardBypass.dismissHazard}
                    onPressHazard={handleHazardTickerPress}
                  />
                </CollapsiblePanelSection>
                <CollapsiblePanelSection id="pip" label="route info panel" className="panel-collapse--pin-bottom">
                <LandscapeInfoPip
                  accessToken={env.mapboxToken}
                  focusHazard={pipFocusHazard}
                  alternateGeometry={pipAlternateGeometry}
                  onHazardSelect={handlePipHazardSelect}
                  userLngLat={effectiveUserLngLat}
                  routes={plan.routes}
                  destLngLat={destLngLat}
                  lineFocusId={lineFocusId}
                  suggestedRouteId={suggestedRouteId}
                  orderedRouteIds={orderedRouteIds}
                  navigationStarted={navigationStarted}
                  advisoryProps={stormAdvisoryBarPropsWithNext}
                  onOpenAdvisory={() => setStormBarExpanded(true)}
                  planEtaMinutes={guidanceRoute?.baseEtaMinutes ?? null}
                  driveEtaMinutes={driveEtaMinutes}
                  nextHazardId={nextHazardId}
                  timeline={routeAheadTimeline}
                  glanceRouteWide={activeProgressCalloutPanel.routeWide}
                  glanceOutlookSteps={activeProgressCalloutPanel.outlookTimeline}
                  glanceOutlookSamples={activeProgressCalloutPanel.outlookSamples}
                  glanceRadarSamples={radarMosaicSamples}
                  glanceRadarStatusNote={
                    radarRefreshBlocked ??
                    (radarMosaicSamples.length > 0 ? formatRadarSampleAge(radarMosaicUpdatedAt) : null)
                  }
                  glanceWindPoints={activeProgressCalloutPanel.windPoints}
                  glanceGustLinePoints={activeProgressCalloutPanel.gustLinePoints}
                  glanceGustSpikePoints={activeProgressCalloutPanel.gustSpikePoints}
                  glanceFallbackSegments={activeProgressCalloutPanel.segments.filter(
                    (s) => !s.key.startsWith("route-ahead-")
                  )}
                  glanceTotalMeters={guidanceRouteLengthM}
                  glanceUserAlongMeters={progressPanelAlongM}
                  glanceUserAlongT={progressCalloutUserAlongT}
                  glanceStripTint={activeProgressCalloutPanel.stripTint}
                  progressStrip={{
                    geometry: progressRailRoute?.geometry ?? [],
                    userLngLat: effectiveUserLngLat,
                    userAlongMeters: progressPanelAlongM,
                    alerts: progressStripAlerts,
                    radarIntensity: guidanceSlice?.radarIntensity ?? 0,
                    routeLineColor: progressStripRouteColor,
                    turnSteps:
                      progressRailRoute?.turnSteps && progressRailRoute.turnSteps.length >= 2
                        ? progressRailRoute.turnSteps
                        : turnSteps,
                    stormBands: routeAheadProgressBands,
                    radarSliceSamples: radarMosaicSamples,
                    radarSliceLoopFrames,
                    driveEndsEmphasis: driveModeUi,
                    tripOdometerM,
                    tripRelativeProgress: navigationStarted,
                  }}
                />
                </CollapsiblePanelSection>
              </>
            ) : null
          }
          stormyAheadLine={driveRouteAheadLine?.text ?? null}
          stormyHazardLine={nextHazardAtEtaLine}
          stormyWeather={stormyBrief.weather}
          stormyTraffic={stormyBrief.traffic}
          stormyRoads={stormyBrief.roads}
          stormyForecast={stormyBrief.forecast}
          stormyHere={forecastPlaceShort ?? ""}
          metersToManeuver={metersToBannerManeuver}
          onStormyAct={runStormyAct}
          driveDistanceRemainingLabel={driveDistanceRemainingLabel}
          routePickItems={routePickItems}
          lineFocusId={lineFocusId}
          planRouteIds={planRouteIds}
          previewLegIndex={previewLegIndex}
          handlePreviewRouteSelect={handlePreviewRouteSelect}
          routeDockDetail={routeDockDetail}
          tripBriefingPill={
            !navigationStarted && plan.routes.length > 0 ? (
              <button
                type="button"
                className={`briefing-pill${tripBriefing.pulse ? " briefing-pill--pulse" : ""}`}
                onClick={tripBriefing.openBriefing}
                aria-label="Trip briefing — when to leave and what to expect on this route"
                title="Trip briefing"
              >
                Briefing
              </button>
            ) : null
          }
          radarMapOverlayOn={radarMapOverlayOn}
          radarFrameTimeLabel={radarFrameTimeLabel}
          radarFrameClockCompact={radarFrameClockCompact}
          planRoutesLength={plan.routes.length}
          userLngLat={userLngLat}
          onRecenterPlanningPuck={() => {
            setHomePuckFollow("follow");
            setRecenterPlanningPuckTick((n) => n + 1);
          }}
          showCompactDest={showCompactDest}
          handleCompactDestOpen={handleCompactDestOpen}
          onChangeDestination={() => {
            /* Destination picks clear via-stops; make sure an armed add-stop
             * mode can't hijack the pick into a via instead. Tapping Change
             * again disarms the map-pick without closing search. */
            setAddingViaStop(false);
            if (pickingDestination) {
              setPickingDestination(false);
              return;
            }
            setPickingDestination(true);
            handleCompactDestOpen();
            setSearchExpanded(true);
          }}
          isChangingDestination={pickingDestination}
          destinationLabel={destinationLabel}
          searchText={searchText}
          onSearchTextChange={(v) => {
            setSearchText(v);
            if (plan.routes.length === 0 || searchExpanded) setAllowAutocomplete(true);
          }}
          handleSearchFieldBeginEditing={handleSearchFieldBeginEditing}
          handleSearchFieldEndEditing={handleSearchFieldEndEditing}
          handleSearchCancelSuggestions={handleSearchCancelSuggestions}
          handleSearchDismiss={handleSearchDismiss}
          onSearchSubmit={() => void handleSearch()}
          searchPlaceholder={
            addingViaStop && destLngLat
              ? "Search your stop"
              : pickingDestination
                ? "Search destination"
                : "Search address or place"
          }
          suggestions={suggestions}
          onPickSuggestion={(h) => void handlePickSuggestion(h)}
          suggestLoading={suggestLoading}
          enableSuggestions={allowAutocomplete && (!routeActive || searchExpanded)}
          viaStops={viaStops}
          activeViaIndex={activeViaIndex}
          addingViaStop={addingViaStop}
          canAddStop={Boolean(destLngLat)}
          onStartAddStop={() => {
            /* +Stop and Change are mutually exclusive pick modes. */
            setPickingDestination(false);
            setAddingViaStop(true);
          }}
          onCancelAddStop={() => setAddingViaStop(false)}
          handleRemoveViaStop={handleRemoveViaStop}
          handleSkipViaStop={(index) => {
            void handleSkipViaStop(index);
          }}
          handleViewModeChange={handleViewModeChange}
          onOpenSaved={() => setSavedDrawerOpen(true)}
          handleGo={handleGo}
          showGo={Boolean(plan.routes.length > 0 && primaryRouteId && !navigationStarted)}
          speedMph={speedMph}
          /* Speed-over coloring shares the sign's directions value — one source
           * of truth, so the two can never disagree on the same stretch. */
          postedMph={speedLimitDisplayMph}
          postedMphIsClassEstimate={false}
          postedMphFromHorizon={false}
          useMiles={roadUsesMiles(effectiveUserLngLat)}
          handleStopAndClear={handleStopAndClear}
          hasTrip={Boolean(plan.routes.length > 0 || destLngLat)}
          showReturnTripButton={showReturnTripButton}
          returnTripButtonLabel={returnTripButtonLabel}
          returnTripTitle={
            returnTripLeg
              ? `Return to ${returnTripLeg.returnToLabel} on your previous route (reversed)`
              : undefined
          }
          handleReturnToPreviousDestination={handleReturnToPreviousDestination}
          showSavedPlacesButton={mapPlanningUi && (!navigationStarted || !routeActive)}
          driveEtaMinutes={driveEtaMinutes}
          destLngLat={destLngLat}
          onToggleRadar={() => setShowRadar((v) => !v)}
          settingRadarEnabled={settingRadarEnabled}
          driveModeUi={driveModeUi}
          showOffRouteStatusBanner={showOffRouteStatusBanner}
          detourAutoActive={detourAutoActive}
          detourRejoinDistanceLabel={detourRejoinDistanceLabel}
          routing={routing}
          onStayOnThisRoad={() => void stayOnThisRoad()}
          returnToOriginalRoute={returnToOriginalRoute}
          routeChangeOffer={routeChangeOffer}
          onRouteChangeOfferKeep={dismissRouteChangeOffer}
          onRouteChangeOfferReturn={() => void rejoinPreviousCorridor()}
          showTrafficBypassCta={showTrafficBypassCta}
          bypassBusy={bypassBusy}
          onTrafficBypassFromHere={() => void handleTrafficBypassFromHere()}
          hazardBypassActive={hazardBypass.active}
          hazardBypassBusy={hazardBypass.busy}
          hazardBypassCanUndo={hazardBypass.canUndo}
          hazardBypassAtLimit={hazardBypass.atLimit}
          onHazardBypassUndo={() => {
            void hazardBypass.undo();
          }}
          onHazardBypassCancel={() => {
            void hazardBypass.cancel();
          }}
        />
      </AppMapStage>
      )}
      <AppAboutSheetHost
        payTierProbeKey={payTierProbeKey}
        reprobePayTier={reprobePayTier}
        activityTrailAboutPanel={activityTrailAboutPanel}
        homePuckFollow={homePuckFollow}
        onHomePuckFollowChange={(mode) => {
          setHomePuckFollow(mode);
          writeHomePuckFollow(mode);
          if (mode === "follow") setRecenterPlanningPuckTick((n) => n + 1);
        }}
        tierLabel={tierLabel}
        onReplayCoachmarks={handleReplayCoachmarks}
        setTapHint={setTapHint}
        carPlayDetached={carPlayConnected && carPlayPresence.detached}
        onPlugInCarPlay={() => void attachCarPlayGuidance()}
      />

      <ToolsSheet
        open={toolsOpen}
        onClose={() => setToolsOpen(false)}
        etaShare={etaShareData}
        useMiles={roadUsesMiles(effectiveUserLngLat)}
      />

      {tripBriefing.open ? (
        <TripBriefingSheet
          briefing={isPlus ? tripBriefing.briefing : null}
          locked={!isPlus}
          onSeePlus={() => {
            tripBriefing.closeBriefing();
            setAboutOpen(true);
          }}
          onClose={tripBriefing.closeBriefing}
        />
      ) : null}

      {firstOpenStudioOpen ? (
        <FirstOpenStudio onClose={() => setFirstOpenStudioOpen(false)} />
      ) : (
        <Coachmarks replayKey={coachmarksReplayKey} />
      )}
    </div>
  );
}
