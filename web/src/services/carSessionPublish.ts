import { Capacitor } from "@capacitor/core";
import { StormpathCarSession } from "@stormpath/car-session";
import { StormpathMapboxNavigation } from "@stormpath/mapbox-navigation";
import type { TimelineItem } from "../nav/routeAheadSync";
import type { RouteOutlookStep } from "../nav/routeForecastTimeline";
import { formatRouteAlertTiming, isAlertExpired } from "../nav/routeAlertTiming";
import type { PointHourlyForecast } from "./tomorrowIo";
import type { CurrentNowcast } from "./openWeatherClient";

export type CarConditionSection = {
  title: string;
  items: { title: string; detail: string; expiresAt?: number }[];
};

export type CarConditionsInput = {
  items: TimelineItem[];
  userAlongMeters: number;
  totalMeters: number;
  driveEtaMinutes: number | null;
  outlook: RouteOutlookStep[];
  localForecast: PointHourlyForecast | null;
  nowcast: CurrentNowcast | null;
  online: boolean;
  isPlus: boolean;
};

export function buildCarConditions(p: CarConditionsInput): CarConditionSection[] {
  const status = p.online ? "Phone snapshot" : "Offline — saved phone snapshot";
  const hazards = p.items
    /* "Nearby — not crossing" entries are context, not route hazards — the
     * car popup must not fire for them. */
    .filter((item) => item.crossesRoute !== false && item.endMeters >= p.userAlongMeters && !isAlertExpired(item.expiresIso))
    .sort((a, b) => a.startMeters - b.startMeters)
    .map((item) => {
      const timing = formatRouteAlertTiming({
        ...item, userAlongMeters: p.userAlongMeters, totalMeters: p.totalMeters,
        planEtaMinutes: p.driveEtaMinutes, driveEtaMinutes: p.driveEtaMinutes,
      });
      return {
        title: `${(item.severity ?? "info").toUpperCase()} · ${item.label ?? "Hazard"}`,
        detail: [status, item.crossesRoute === false ? "Nearby — not crossing route" : null,
          timing.timingLine, item.etaStale ? "Likely over before you reach it" : null,
          item.coarsePreview ? "Distant outlook" : null,
          item.developingLater ? "Developing later" : null, item.detailLine].filter(Boolean).join(" · "),
        ...(item.expiresIso ? { expiresAt: Date.parse(item.expiresIso) / 1000 } : {}),
      };
    });
  const plusRequired = [{ title: "Plus feature", detail: "Route and local forecast details require Plus." }];
  const outlook = (p.outlook ?? []).filter((step) => step.fraction * p.totalMeters >= p.userAlongMeters)
    .map((step) => ({
      title: `${step.shortLabel}${step.etaLabel ? ` · ${step.etaLabel}` : ""}`,
      detail: [step.conditions, step.tempF == null ? null : `${Math.round(step.tempF)}°F`,
        step.precipPct == null ? null : `Precipitation ${Math.round(step.precipPct)}%`,
        step.windGustMph == null ? null : `Gusts ${Math.round(step.windGustMph)} mph`].filter(Boolean).join(" · "),
    }));
  const now = Date.now();
  const local = (p.localForecast && now - p.localForecast.fetchedAt < 2 * 60 * 60_000
    ? (p.localForecast.hours ?? []) : []).filter((hour) => Date.parse(hour.timeIso) + 60 * 60_000 > now)
    .map((hour) => ({
      title: new Date(hour.timeIso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
      detail: `${hour.conditions} · ${Math.round(hour.tempF)}°F · Precipitation ${Math.round(hour.precipProbability * 100)}% · Wind ${Math.round(hour.windMph)} mph`,
      expiresAt: Date.parse(hour.timeIso) / 1000 + 3600,
    }));
  if (p.nowcast && now - p.nowcast.fetchedAtMs < 30 * 60_000) {
    local.unshift({
      title: "Now",
      detail: `${p.nowcast.conditions} · ${Math.round(p.nowcast.tempF)}°F · Feels like ${Math.round(p.nowcast.feelsLikeF)}°F · Wind ${Math.round(p.nowcast.windMph)} mph`,
      expiresAt: p.nowcast.fetchedAtMs / 1000 + 1800,
    });
  }
  return [
    { title: "Route hazards", items: hazards.length ? hazards : [{ title: "No hazards in this snapshot", detail: `${status} — not proof of a clear road.` }] },
    { title: "Route forecast", items: !p.isPlus ? plusRequired : outlook.length ? outlook : [{ title: "Forecast unavailable", detail: "No route forecast in the phone snapshot." }] },
    { title: "Local forecast", items: !p.isPlus ? plusRequired : local.length ? local : [{ title: "Forecast unavailable", detail: "No recent local forecast in the phone snapshot." }] },
  ];
}

export type CarPlayConnectionState = {
  connected: boolean;
  detached: boolean;
  /** Native diagnostics: persisted delegate flag, when the iOS plugin provides it. */
  flagged?: boolean;
  /** Native diagnostics: UIKit scene roles/states, when the iOS plugin provides them. */
  sceneStates?: string;
};

/** Car screen state: `connected` = CarPlay scene alive; `detached` = scene
 * alive but the car display was "unplugged" from the live trip (phone keeps
 * navigating — the companion should hide even though the scene is up).
 * Web/disconnected on failure. */
export async function carPlayConnected(): Promise<CarPlayConnectionState> {
  if (!Capacitor.isNativePlatform()) return { connected: false, detached: false };
  try {
    const result = await StormpathCarSession.carPlayConnected();
    return {
      connected: result.connected === true,
      detached: result.detached === true,
      flagged: result.flagged,
      sceneStates: result.sceneStates,
    };
  } catch {
    return { connected: false, detached: false };
  }
}

/** "StormPath-only unplug": end the car's nav display while the trip keeps
 * running on the phone — CarPlay stays connected so Audible etc. keep
 * playing, and the car's idle map offers Resume to re-attach guidance. */
export async function detachCarPlayGuidance(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const result = await StormpathMapboxNavigation.detachCarPlayGuidance();
    return result.detached === true;
  } catch {
    return false;
  }
}

/** Phone-side "Plug In": re-attach the car display to the live trip after a
 * StormPath-only unplug — the same re-arm the car's Resume button performs.
 * No-op when nothing is detached; false on web/failure. */
export async function attachCarPlayGuidance(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const result = await StormpathMapboxNavigation.attachCarPlayGuidance();
    return result.attached === true;
  } catch {
    return false;
  }
}

/**
 * Read-and-clear the hazard titles the CarPlay scene just announced. Returns
 * the announced "SEVERITY · label" strings so the phone can highlight the
 * same hazards; empty when nothing is pending or on web.
 */
export async function consumeCarPlayHazardAlert(): Promise<string[]> {
  if (!Capacitor.isNativePlatform()) return [];
  try {
    const result = await StormpathCarSession.carPlayHazardAlert();
    return Array.isArray(result.titles)
      ? result.titles.filter((t): t is string => typeof t === "string" && t.length > 0)
      : [];
  } catch {
    return [];
  }
}

/**
 * CarPlay destination card: split a Mapbox-style place name
 * ("Best Buy, 123 Main St, Springfield, IL 62701, United States") into
 * display lines — name / street / city·state·zip — so the card reads like an
 * address instead of one truncated line. Returns "" when there isn't enough
 * structure to bother.
 */
export function formatCarDestinationAddress(label: string | null | undefined): string {
  const parts = (label ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 3) return "";
  const name = parts[0]!;
  const streetIdx = parts.findIndex((p, i) => i > 0 && /^\d/.test(p));
  const street = streetIdx > 0 ? parts[streetIdx]! : null;
  const tail = parts.slice(streetIdx > 0 ? streetIdx + 1 : 1);
  /* Drop a trailing country segment — CarPlay cards don't need it. */
  const locale = tail.length > 1 ? tail.slice(0, -1) : tail;
  const cityLine = locale.join(", ");
  const lines = [name];
  if (street) lines.push(street);
  if (cityLine) lines.push(cityLine);
  return lines.length >= 3 ? lines.join("\n") : "";
}

/** Push trip/advisory snapshot for a future CarPlay scene (no-op on web). */
export async function publishCarSession(payload: {
  navigating: boolean;
  destinationLabel?: string | null;
  /** Multi-line "name\nstreet\ncity, ST zip" for the CarPlay destination card. */
  destinationAddress?: string | null;
  advisoryLine?: string | null;
  maneuverLine?: string | null;
  conditions?: CarConditionSection[];
  /** JSON [{s,e,c}] — route-meter hazard spans + hex color for CarPlay line paint. */
  hazardSpansJson?: string;
  radarTileBase?: string;
  puckColor?: string;
  /**
   * Posted limit in mph from Mapbox data only (electronic horizon or Directions
   * maxspeed). Null / omitted when there is no sourced value — the road-class
   * estimate is deliberately never sent to the car screen.
   */
  speedLimitMph?: number | null;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StormpathCarSession.publish({
      navigating: payload.navigating,
      destinationLabel: payload.navigating ? payload.destinationLabel?.trim() || "" : "",
      destinationAddress: payload.navigating ? payload.destinationAddress?.trim() || "" : "",
      advisoryLine: payload.navigating ? payload.advisoryLine?.trim() || "" : "",
      maneuverLine: payload.navigating ? payload.maneuverLine?.trim() || "" : "",
      conditionsJson: JSON.stringify(payload.conditions ?? []),
      hazardSpansJson: payload.hazardSpansJson ?? "[]",
      radarTileBase: payload.radarTileBase ?? "",
      puckColor: payload.puckColor ?? "blue",
      speedLimitMph: payload.navigating ? Math.round(payload.speedLimitMph ?? 0) : 0,
    });
  } catch {
    /* CarPlay bridge optional until entitlement + scene are live */
  }
}
