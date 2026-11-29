import type { CurrentNowcast } from "../services/openWeatherClient";
import type {
  MinutePrecipForecast,
  PointDailyForecast,
  PointHourlyForecast,
} from "../services/tomorrowIo";
import type { RouteImpact } from "../nav/routeImpacts";
import type { TimelineItem } from "./RouteHazardTimeline";
import type { NormalizedWeatherAlert } from "../weatherAlerts/types";
import type { DriveAheadLine } from "../nav/driveRouteAhead";
import type { AdvisoryPromoLine, BasicStatusPanelPromos } from "../config/basicAds";
import type {
  StormAdvisoryBarProps,
  StormRoadDetailRow,
  StormStripBand,
} from "./StormAdvisoryBar";
import type { CorridorTimingExplainLine } from "../nav/corridorTimingExplain";
import { buildPassengerAdvisoryLine } from "../nav/passengerAdvisory";
import type { RoutePlaceAnchor } from "../nav/routePlaceReference";
import type { RouteTurnStep } from "../nav/types";
import type { RouteForecast } from "../services/tomorrowIo";
import { deriveDestinationArrival } from "../forecast/destinationArrival";

/**
 * StormAdvisoryBar prop assembly — Phase 3b.
 *
 * Same idea as {@link useDriveMapProps}: App owns the sources; this module applies
 * Plus/Basic gating and builds the bar's prop contract so App JSX stays thin.
 */

export type BuildStormAdvisoryBarPropsInput = {
  isPlus: boolean;
  /** About → NWS master switch (fetch + map polygons + advisory). */
  settingStormEnabled: boolean;
  stormLoading: boolean;
  stormError: string | null;
  stormCorridorAlertsLength: number;
  stormMapHasFeatures: boolean;
  allDisplayableAlerts: NormalizedWeatherAlert[];
  nwsAlertsForGuidanceAdvisory: NormalizedWeatherAlert[];
  stormNwsPuckInside: NormalizedWeatherAlert[];
  trafficDelayMinutes: number;
  /** Pre-resolved: either the bypass handler or undefined (App decides CTA eligibility). */
  onTrafficReroute: (() => void) | undefined;
  bypassBusy: boolean;
  /** About → Road impacts & traffic master switch. */
  settingTrafficEnabled: boolean;
  hasGuidanceRoute: boolean;
  advisoryRoadDetailRows: StormRoadDetailRow[];
  advisoryRouteImpacts: RouteImpact[] | null;
  /** Weather impacts before the Plus-only UI filter, so Basic can still hear a close warning. */
  passengerRouteImpacts?: RouteImpact[] | null;
  advisoryStormStripBands: StormStripBand[] | null;
  routeAheadTimeline: TimelineItem[] | null;
  routeTotalMeters: number;
  userAlongMeters: number;
  planEtaMinutes: number | null;
  driveEtaMinutes: number | null;
  stormBarExpanded: boolean;
  onBarExpandedChange: (expanded: boolean) => void;
  onNwsAlertClick: (alert: NormalizedWeatherAlert) => void;
  busyLabel: string | null;
  staleWeatherNote: string | null;
  onRefreshWeather: (() => void) | null;
  driveModeUi: boolean;
  driveRouteAheadLine: DriveAheadLine | null;
  nextHazardAtEtaLine: string | null;
  corridorTimingLines?: CorridorTimingExplainLine[];
  advisoryPlusDetailOn: boolean;
  advisoryPromoLines: AdvisoryPromoLine[];
  isOnline: boolean;
  dataLow?: boolean;
  navigationStarted: boolean;
  advisoryNowcastLine: string | null;
  currentNowcast: CurrentNowcast | null;
  forecastAreaLabel: string | null;
  tioMinutePrecip: MinutePrecipForecast | null;
  localHourlyForecast: PointHourlyForecast | null;
  localDailyForecast: PointDailyForecast | null;
  /** Corridor forecast for the active/focused route — final interval is the
   * destination at arrival time. Plus-only surfacing downstream. */
  tioRouteForecast: RouteForecast | null;
  destinationLabel: string | null;
  localForecastNwsAlerts: NormalizedWeatherAlert[];
  localForecastPanelLoading: boolean;
  weatherKitPrimary: boolean;
  forecastLngLat: [number, number] | null;
  onOpenSubscription: () => void;
  basicStatusPanelPromos: BasicStatusPanelPromos | null;
  showDataSaverHint: boolean;
  onOpenDataSaverSettings: () => void;
  onDismissDataSaverHint: () => void;
  nearbyPoiTipLine?: string | null;
  routePlaceAnchors?: RoutePlaceAnchor[] | null;
  turnSteps?: RouteTurnStep[] | null;
  metersToManeuver?: number | null;
};

export function buildStormAdvisoryBarProps(
  input: BuildStormAdvisoryBarPropsInput
): StormAdvisoryBarProps {
  const {
    isPlus,
    settingStormEnabled,
    stormLoading,
    stormError,
    stormCorridorAlertsLength,
    stormMapHasFeatures,
    allDisplayableAlerts,
    nwsAlertsForGuidanceAdvisory,
    stormNwsPuckInside,
    trafficDelayMinutes,
    onTrafficReroute,
    bypassBusy,
    settingTrafficEnabled,
    hasGuidanceRoute,
    advisoryRoadDetailRows,
    advisoryRouteImpacts,
    passengerRouteImpacts = null,
    advisoryStormStripBands,
    routeAheadTimeline,
    routeTotalMeters,
    userAlongMeters,
    planEtaMinutes,
    driveEtaMinutes,
    stormBarExpanded,
    onBarExpandedChange,
    onNwsAlertClick,
    busyLabel,
    staleWeatherNote,
    onRefreshWeather,
    driveModeUi,
    driveRouteAheadLine,
    nextHazardAtEtaLine,
    corridorTimingLines = [],
    advisoryPlusDetailOn,
    advisoryPromoLines,
    isOnline,
    dataLow = false,
    navigationStarted,
    advisoryNowcastLine,
    currentNowcast,
    forecastAreaLabel,
    tioMinutePrecip,
    localHourlyForecast,
    localDailyForecast,
    tioRouteForecast,
    destinationLabel,
    localForecastNwsAlerts,
    localForecastPanelLoading,
    weatherKitPrimary,
    forecastLngLat,
    onOpenSubscription,
    basicStatusPanelPromos,
    showDataSaverHint,
    onOpenDataSaverSettings,
    onDismissDataSaverHint,
    nearbyPoiTipLine = null,
    routePlaceAnchors = null,
    turnSteps = null,
    metersToManeuver = null,
  } = input;

  const passengerLine = buildPassengerAdvisoryLine({
    hasRoute: hasGuidanceRoute,
    navigationStarted,
    metersToManeuver,
    nowMs: Date.now(),
    impacts: passengerRouteImpacts ?? advisoryRouteImpacts,
    placeAnchors: routePlaceAnchors,
    turnSteps,
    userAlongM: userAlongMeters,
    totalM: routeTotalMeters,
    planEtaMinutes,
    driveEtaMinutes,
    minutePrecip: tioMinutePrecip,
  });

  const plusNwsLoading =
    isPlus && stormLoading && stormCorridorAlertsLength === 0 && !stormMapHasFeatures;

  return {
    featureEnabled: true,
    sessionOn: isPlus && settingStormEnabled,
    loading: plusNwsLoading,
    error: isPlus ? stormError : null,
    corridorAlerts: isPlus ? allDisplayableAlerts : [],
    overlappingAlerts: isPlus ? nwsAlertsForGuidanceAdvisory : [],
    nwsAtLocationAlerts: isPlus ? stormNwsPuckInside : [],
    trafficDelayMinutes,
    onTrafficReroute,
    trafficRerouteBusy: bypassBusy,
    roadDetailEnabled: isPlus && settingTrafficEnabled,
    hasGuidanceRoute,
    roadDetailRows: isPlus ? advisoryRoadDetailRows : [],
    routeImpacts: isPlus ? advisoryRouteImpacts : null,
    stormStripBands: isPlus ? advisoryStormStripBands : null,
    routeAheadTimeline: isPlus ? routeAheadTimeline : null,
    routeTotalMeters,
    userAlongMeters,
    planEtaMinutes,
    driveEtaMinutes,
    barExpanded: stormBarExpanded,
    onBarExpandedChange,
    onNwsAlertClick,
    busyLabel,
    staleWeatherNote,
    onRefreshWeather,
    driveRouteAheadLine: driveModeUi ? driveRouteAheadLine : null,
    nextHazardAtEtaLine: isPlus ? nextHazardAtEtaLine : null,
    corridorTimingLines: isPlus ? corridorTimingLines : [],
    advisoryTier: advisoryPlusDetailOn ? "plus" : "basic",
    ownsPlus: isPlus,
    promoLines: advisoryPromoLines,
    isOnline,
    dataLow,
    basicNavAdvisoryMode: !isPlus,
    navigationStarted,
    /* Basic + Plus: current conditions / nowcast for banner + compact panel. */
    nowcastLine: advisoryNowcastLine,
    passengerLine,
    nearbyPoiTipLine,
    currentNowcast,
    forecastAreaLabel,
    minutePrecipForecast: isPlus ? tioMinutePrecip : null,
    /* 24h / 7-day / location NWS alerts — Plus only. */
    hourlyForecast: isPlus ? localHourlyForecast : null,
    dailyForecast: isPlus ? localDailyForecast : null,
    destinationArrival: isPlus
      ? deriveDestinationArrival({
          forecast: tioRouteForecast,
          destinationLabel,
          etaMinutes: driveEtaMinutes ?? planEtaMinutes,
        })
      : null,
    localForecastNwsAlerts: isPlus ? localForecastNwsAlerts : [],
    nwsForecastLoading: plusNwsLoading,
    nwsForecastError: isPlus ? stormError : null,
    basicForecastLoading: localForecastPanelLoading,
    weatherKitPrimary,
    forecastLngLat,
    onOpenSubscription,
    basicStatusPanelPromos,
    dataSaverHint: showDataSaverHint
      ? {
          onOpenSettings: onOpenDataSaverSettings,
          onDismiss: onDismissDataSaverHint,
        }
      : null,
  };
}

export type { StormRoadDetailRow, StormStripBand };
