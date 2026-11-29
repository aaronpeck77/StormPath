import { useMemo } from "react";
import { letterAddressLines } from "./letterAddress";
import type { LngLat } from "../nav/types";
import type { CurrentNowcast } from "../services/openWeatherClient";
import type { MinutePrecipForecast, PointDailyForecast, PointHourlyForecast } from "../services/tomorrowIo";
import type { NormalizedWeatherAlert } from "../weatherAlerts/types";
import {
  dedupeNwsAlertsForDisplay,
  isHeatRelatedNwsAlert,
} from "../weatherAlerts/localForecastNws";
import { nwsGlanceSummary } from "../weatherAlerts/nwsDriveSummary";
import {
  feelsLikeCellColor,
  formatHeatIndexLine,
  formatWindChillLine,
  heatIndexNotable,
  hourComfortCallout,
  isWindChillDisplay,
  dailyPrecipBadge,
  dailyPrecipAccentColor,
  precipDisplayLabel,
  precipIsActive,
  precipTypeColor,
  resolveHourFeelsLikeF,
  resolveIntervalFeelsLikeF,
  uvIndexColor,
  windChillNotable,
  type PrecipTypeCode,
} from "../forecast/localForecastVisual";
import { enrichDailyWithHourlyApparent } from "../forecast/localForecastDaily";
import { StormPathSourcesAttribution } from "./StormPathSourcesAttribution";
import { fahrenheitToCelsius, mphToKmh, roadUsesMiles, weatherUsesFahrenheit } from "../utils/displayUnits";
import {
  formatDailyDayLabel,
  formatForecastUpdatedAt,
  formatMinutePrecipNowLine,
  latestForecastFetchedAtMs,
} from "../utils/forecastDisplay";
import {
  buildNextHourLanes,
  formatHourlySlotTimeLabel,
  hourlyPrecipForDisplay,
  hourlyStripHeadline,
  nextHourHeadline,
  nextHourPeakFeels,
  NEXT_HOUR_MINUTES,
  upcomingHourlySlots,
} from "../forecast/localForecastStrips";
import { buildLocalNightBands } from "../forecast/chartNightBands";
import { isNightAt } from "../forecast/solarDayNight";
import { ChartNightBandOverlay } from "./ChartNightBandLayer";

function nwsRowSeverityClass(a: NormalizedWeatherAlert): string {
  if (a.severity === "Extreme" || /tornado warning/i.test(a.event ?? "")) return "avoid";
  if (a.severity === "Severe" || /warning/i.test(a.event ?? "")) return "serious";
  if (a.severity === "Moderate") return "caution";
  return "info";
}

function titleCase(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function usesAppleWeather(opts: {
  weatherKitPrimary: boolean;
  hourly?: PointHourlyForecast | null;
  daily?: PointDailyForecast | null;
}): boolean {
  return (
    opts.weatherKitPrimary ||
    opts.hourly?.provider === "weatherKit" ||
    opts.daily?.provider === "weatherKit"
  );
}

function localProviderLabel(opts: {
  weatherKitPrimary: boolean;
  hourly?: PointHourlyForecast | null;
  daily?: PointDailyForecast | null;
  hasNowcast: boolean;
}): string {
  if (usesAppleWeather(opts)) return " Weather";
  if (opts.hourly?.provider === "openWeather") return "OpenWeather";
  if (opts.hasNowcast) return "OpenWeather";
  return "Forecast";
}

type Props = {
  areaLabel: string;
  nowcast?: CurrentNowcast | null;
  minutePrecip?: MinutePrecipForecast | null;
  hourlyForecast?: PointHourlyForecast | null;
  dailyForecast?: PointDailyForecast | null;
  locationAlerts?: NormalizedWeatherAlert[];
  nwsLoading?: boolean;
  nwsError?: string | null;
  onLocationAlertClick?: (alert: NormalizedWeatherAlert) => void;
  variant?: "full" | "basic";
  forecastLoading?: boolean;
  weatherKitPrimary?: boolean;
  /** Forecast anchor — civil night shading on local strips. */
  forecastLngLat?: LngLat | null;
};

export function AdvisoryLocalForecast({
  areaLabel,
  nowcast,
  minutePrecip,
  hourlyForecast,
  dailyForecast,
  locationAlerts = [],
  nwsLoading = false,
  nwsError = null,
  onLocationAlertClick,
  variant = "full",
  forecastLoading = false,
  weatherKitPrimary = false,
  forecastLngLat = null,
}: Props) {
  const isBasic = variant === "basic";
  const forecastLat = forecastLngLat?.[1] ?? null;
  const forecastLng = forecastLngLat?.[0] ?? null;
  const weatherCelsius = forecastLngLat ? !weatherUsesFahrenheit(forecastLngLat) : false;
  const roadMiles = roadUsesMiles(forecastLngLat);
  const showAppleWeatherAttr = usesAppleWeather({
    weatherKitPrimary,
    hourly: hourlyForecast,
    daily: dailyForecast,
  });
  const provider = localProviderLabel({
    weatherKitPrimary,
    hourly: hourlyForecast,
    daily: dailyForecast,
    hasNowcast: Boolean(nowcast),
  });

  const hours = hourlyForecast?.hours ?? [];
  const days = useMemo(
    () => enrichDailyWithHourlyApparent(dailyForecast?.days ?? [], hours),
    [dailyForecast?.days, hours]
  );
  const hasNow = Boolean(nowcast || minutePrecip?.now);
  const hasNextHour = !isBasic && (Boolean(minutePrecip?.minutes?.length) || hours.length > 0);
  const hasDay = hours.length > 0;
  const hasMultiDay = !isBasic && days.length > 0;
  const showWeekSection =
    !isBasic && (hasMultiDay || (weatherKitPrimary && forecastLoading && !days.length));
  const showNwsBlock = !isBasic && (locationAlerts.length > 0 || nwsLoading || Boolean(nwsError?.trim()));

  const metaUpdated = useMemo(() => {
    const ms = latestForecastFetchedAtMs(
      nowcast?.fetchedAtMs,
      minutePrecip?.fetchedAt,
      hourlyForecast?.fetchedAt,
      dailyForecast?.fetchedAt
    );
    return ms != null ? formatForecastUpdatedAt(ms) : null;
  }, [nowcast?.fetchedAtMs, minutePrecip?.fetchedAt, hourlyForecast?.fetchedAt, dailyForecast?.fetchedAt]);

  const hourSamples = useMemo(() => upcomingHourlySlots(hours, 24), [hours]);

  const nextHourLanes = useMemo(
    () =>
      buildNextHourLanes({
        nowcast,
        minutePrecip,
        hours,
        lat: forecastLat,
        lng: forecastLng,
      }),
    [nowcast, minutePrecip, hours, forecastLat, forecastLng]
  );

  const nextHourNightBands = useMemo(() => {
    if (forecastLat == null || forecastLng == null) return [];
    return buildLocalNightBands({
      lat: forecastLat,
      lng: forecastLng,
      durationMs: NEXT_HOUR_MINUTES * 60_000,
    });
  }, [forecastLat, forecastLng]);

  const dayNightBands = useMemo(() => {
    if (forecastLat == null || forecastLng == null || hourSamples.length === 0) return [];
    const first = new Date(hourSamples[0]!.timeIso).getTime();
    const last = new Date(hourSamples[hourSamples.length - 1]!.timeIso).getTime();
    const durationMs = Math.max(3_600_000, last - first + 3_600_000);
    return buildLocalNightBands({
      lat: forecastLat,
      lng: forecastLng,
      startMs: Number.isFinite(first) ? first : Date.now(),
      durationMs,
      segments: hourSamples.length,
    });
  }, [forecastLat, forecastLng, hourSamples]);

  const nextHourSummary = useMemo(
    () => nextHourHeadline({ nowcast, minutePrecip, hours }),
    [nowcast, minutePrecip, hours]
  );

  const dayStripSummary = useMemo(() => hourlyStripHeadline(hours), [hours]);

  const nextHourHeatLine = useMemo(() => {
    const peak = nextHourPeakFeels({ nowcast, hours });
    if (!heatIndexNotable(peak)) return null;
    return formatHeatIndexLine(peak, weatherCelsius);
  }, [nowcast, hours, weatherCelsius]);

  const resolvedNowFeels = useMemo(() => {
    if (!nowcast) return null;
    return resolveHourFeelsLikeF({
      tempF: nowcast.tempF,
      feelsLikeF: nowcast.feelsLikeF,
      humidityPct: nowcast.humidityPct,
      windMph: nowcast.windGustMph ?? nowcast.windMph,
    });
  }, [nowcast]);

  const dayHeatPeakLine = useMemo(() => {
    let maxFeels = -Infinity;
    for (const h of hourSamples) {
      maxFeels = Math.max(maxFeels, resolveIntervalFeelsLikeF(h));
    }
    if (!Number.isFinite(maxFeels) || !heatIndexNotable(maxFeels)) return null;
    return formatHeatIndexLine(maxFeels, weatherCelsius);
  }, [hourSamples, weatherCelsius]);

  const dayColdLine = useMemo(() => {
    let minFeels = Infinity;
    let coldestAir = 0;
    let coldestWind = 0;
    for (const h of hourSamples) {
      const feels = resolveIntervalFeelsLikeF(h);
      if (feels < minFeels) {
        minFeels = feels;
        coldestAir = h.tempF;
        coldestWind = h.windGustMph ?? h.windMph ?? 0;
      }
    }
    if (!Number.isFinite(minFeels) || !windChillNotable(minFeels, coldestAir, coldestWind)) {
      return null;
    }
    return formatWindChillLine(minFeels, weatherCelsius);
  }, [hourSamples, weatherCelsius]);

  const nextHourColdLine = useMemo(() => {
    const upcoming = upcomingHourlySlots(hours, 2);
    const h0 = upcoming[0];
    const h1 = upcoming[1] ?? h0;
    const slots = [
      nowcast
        ? resolveHourFeelsLikeF({
            tempF: nowcast.tempF,
            feelsLikeF: nowcast.feelsLikeF,
            humidityPct: nowcast.humidityPct,
            windMph: nowcast.windGustMph ?? nowcast.windMph,
          })
        : null,
      h0 ? resolveIntervalFeelsLikeF(h0) : null,
      h1 ? resolveIntervalFeelsLikeF(h1) : null,
    ].filter((v): v is number => v != null);
    if (!slots.length) return null;
    const minFeels = Math.min(...slots);
    const coldestAir = Math.min(
      nowcast?.tempF ?? Infinity,
      h0?.tempF ?? Infinity,
      h1?.tempF ?? Infinity
    );
    const coldestWind = Math.max(
      nowcast?.windGustMph ?? nowcast?.windMph ?? 0,
      h0?.windGustMph ?? h0?.windMph ?? 0,
      h1?.windGustMph ?? h1?.windMph ?? 0
    );
    if (!windChillNotable(minFeels, coldestAir, coldestWind)) return null;
    return formatWindChillLine(minFeels, weatherCelsius);
  }, [nowcast, hours, weatherCelsius]);

  const weekHeatLine = useMemo(() => {
    let peak = -Infinity;
    for (const d of days) {
      if (d.maxFeelsLikeF != null) peak = Math.max(peak, d.maxFeelsLikeF);
    }
    if (!Number.isFinite(peak) || !heatIndexNotable(peak)) return null;
    return formatHeatIndexLine(peak, weatherCelsius);
  }, [days, weatherCelsius]);

  const weekColdLine = useMemo(() => {
    let low = Infinity;
    let lowAir = 0;
    for (const d of days) {
      if (d.minFeelsLikeF != null && d.minFeelsLikeF < low) {
        low = d.minFeelsLikeF;
        lowAir = d.lowF;
      }
    }
    if (!Number.isFinite(low) || !isWindChillDisplay(low, lowAir)) return null;
    return formatWindChillLine(low, weatherCelsius);
  }, [days, weatherCelsius]);

  const nowHeatLine = useMemo(() => {
    if (resolvedNowFeels == null || !heatIndexNotable(resolvedNowFeels)) return null;
    return formatHeatIndexLine(resolvedNowFeels, weatherCelsius);
  }, [resolvedNowFeels, weatherCelsius]);

  const nowColdLine = useMemo(() => {
    if (resolvedNowFeels == null || !nowcast) return null;
    if (heatIndexNotable(resolvedNowFeels)) return null;
    if (!windChillNotable(resolvedNowFeels, nowcast.tempF, nowcast.windGustMph ?? nowcast.windMph)) {
      return null;
    }
    return formatWindChillLine(resolvedNowFeels, weatherCelsius);
  }, [resolvedNowFeels, nowcast, weatherCelsius]);

  const displayLocationAlerts = useMemo(() => {
    let alerts = dedupeNwsAlertsForDisplay(locationAlerts);
    if (nowHeatLine) {
      alerts = alerts.filter((a) => !isHeatRelatedNwsAlert(a));
    }
    return alerts;
  }, [locationAlerts, nowHeatLine]);

  const hasNws = displayLocationAlerts.length > 0;

  if (isBasic) {
    if (!hasNow && !hasDay && !forecastLoading) return null;
  } else if (!hasNow && !hasNextHour && !hasDay && !showWeekSection && !showNwsBlock && !forecastLoading) {
    return null;
  }

  const heroTemp = nowcast?.tempF ?? minutePrecip?.now?.tempF;
  const heroConditions = nowcast?.conditions
    ? titleCase(nowcast.conditions)
    : minutePrecip?.now?.conditions
      ? titleCase(minutePrecip.now.conditions)
      : null;

  return (
    <section className="adv-dash adv-dash--here" aria-label={`Weather at ${areaLabel}`}>
      <header className="adv-dash__zone adv-dash__zone--letter">
        <div className="adv-dash__zone-addr">
          {letterAddressLines(areaLabel).map((line) => (
            <span className="adv-dash__zone-addr-line" key={line}>
              {line}
            </span>
          ))}
          <span className="adv-dash__zone-note">Conditions where you are now</span>
        </div>
        <div className="adv-dash__zone-side">
          <span className="adv-dash__zone-tag">Local Forecast</span>
          <span className="adv-dash__zone-meta" title={provider}>
            {metaUpdated ?? provider}
          </span>
        </div>
      </header>

      {forecastLoading && !hasNow && !hasNextHour && !hasDay && !showWeekSection ? (
        <p className="adv-dash__empty adv-dash__block adv-dash__block--now">Loading forecast</p>
      ) : null}

      {(hasNow && heroTemp != null) || showNwsBlock ? (
        <div className="adv-dash__block adv-dash__block--now">
          {hasNow && heroTemp != null ? (
        <div className="adv-dash__hero">
          <div className="adv-dash__hero-temp" aria-hidden>
            {heroTemp}
            <span className="adv-dash__hero-degree">°</span>
          </div>
          <div className="adv-dash__hero-body">
            {heroConditions ? <p className="adv-dash__hero-sky">{heroConditions}</p> : null}
            <div className="adv-dash__stat-grid">
              {nowcast &&
              resolvedNowFeels != null &&
              (heatIndexNotable(resolvedNowFeels) ||
                Math.abs(resolvedNowFeels - nowcast.tempF) >= 3) ? (
                <div className="adv-dash__stat">
                  <span className="adv-dash__stat-k">Feels like</span>
                  <span
                    className="adv-dash__stat-v"
                    style={{
                      color: heatIndexNotable(resolvedNowFeels)
                        ? feelsLikeCellColor(resolvedNowFeels)
                        : undefined,
                    }}
                  >
                    {resolvedNowFeels}°
                  </span>
                </div>
              ) : null}
              {nowcast && nowcast.windMph >= 1 ? (
                <div className="adv-dash__stat">
                  <span className="adv-dash__stat-k">Wind</span>
                  <span className="adv-dash__stat-v">
                    {nowcast.windGustMph != null && nowcast.windGustMph >= nowcast.windMph + 8
                      ? `${nowcast.windMph} to ${nowcast.windGustMph}`
                      : nowcast.windMph}
                    <span className="adv-dash__stat-u"> miles per hour</span>
                  </span>
                </div>
              ) : null}
              {nowcast?.uvIndex != null && nowcast.uvIndex >= 3 ? (
                <div className="adv-dash__stat">
                  <span className="adv-dash__stat-k">UV</span>
                  <span className="adv-dash__stat-v" style={{ color: uvIndexColor(nowcast.uvIndex) }}>
                    {Math.round(nowcast.uvIndex)}
                  </span>
                </div>
              ) : null}
              {nowcast?.humidityPct != null && nowcast.tempF >= 75 ? (
                <div className="adv-dash__stat">
                  <span className="adv-dash__stat-k">Humidity</span>
                  <span className="adv-dash__stat-v">{nowcast.humidityPct}%</span>
                </div>
              ) : null}
            </div>
            {nowHeatLine ? <p className="adv-dash__heat-callout">{nowHeatLine}</p> : null}
            {nowColdLine ? <p className="adv-dash__cold-callout">{nowColdLine}</p> : null}
            {!nowcast && minutePrecip?.now ? (
              <p className="adv-dash__hero-fallback">{formatMinutePrecipNowLine(minutePrecip.now)}</p>
            ) : null}
          </div>
        </div>
          ) : null}

      {showNwsBlock && hasNws ? (
        <ul className="adv-dash__local-alerts" role="list">
          {displayLocationAlerts.map((a) => {
            const label = a.event?.trim() || "Alert";
            const sev = nwsRowSeverityClass(a);
            const detail = nwsGlanceSummary(a);
            return (
              <li key={a.id}>
                {onLocationAlertClick ? (
                  <button
                    type="button"
                    className={`adv-dash__local-alert adv-dash__local-alert--${sev}`}
                    onClick={() => onLocationAlertClick(a)}
                  >
                    <span className="adv-dash__local-alert-tag">NWS</span>
                    <span className="adv-dash__local-alert-text">
                      {label}
                      {detail ? ` · ${detail}` : ""}
                    </span>
                  </button>
                ) : (
                  <p className={`adv-dash__local-alert adv-dash__local-alert--static adv-dash__local-alert--${sev}`}>
                    <span className="adv-dash__local-alert-tag">NWS</span>
                    <span className="adv-dash__local-alert-text">{label}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : showNwsBlock && nwsLoading ? (
        <p className="adv-dash__empty">Checking National Weather Service alerts</p>
      ) : null}
        </div>
      ) : null}

      <div className="adv-dash__strips">
        {hasNextHour ? (
          <div
            className={`adv-dash__block adv-dash__block--hour adv-dash__strip adv-dash__strip--micro${
              nextHourHeatLine ? " adv-dash__strip--heat" : ""
            }${nextHourColdLine ? " adv-dash__strip--cold" : ""}`}
          >
            <div className="adv-dash__strip-head">
              <span className="adv-dash__strip-label">Next hour</span>
              <span className="adv-dash__strip-answer">{nextHourSummary}</span>
            </div>
            {nextHourHeatLine ? (
              <p className="adv-dash__heat-callout">{nextHourHeatLine}</p>
            ) : null}
            {nextHourColdLine ? (
              <p className="adv-dash__cold-callout">{nextHourColdLine}</p>
            ) : null}
            <div className="adv-dash__lane-legend" aria-hidden>
              <span className="adv-dash__legend-swatch adv-dash__legend-swatch--heat">Heat index (or wind chill)</span>
              <span className="adv-dash__legend-swatch adv-dash__legend-swatch--rain">Rain or snow</span>
              <span className="adv-dash__legend-swatch adv-dash__legend-swatch--wind">Wind</span>
            </div>
            <div className="adv-dash__micro-stack" aria-label="Next hour at a glance">
              <ChartNightBandOverlay bands={nextHourNightBands} className="adv-dash__night-overlay" />
              <div className="adv-dash__bar adv-dash__bar--lane" aria-hidden>
                {nextHourLanes.map((cell, i) => (
                  <div
                    key={`heat-${i}`}
                    className={`adv-dash__bar-cell${cell.isNight ? " adv-dash__bar-cell--night" : ""}`}
                    style={{ background: cell.heatColor }}
                  />
                ))}
              </div>
              <div className="adv-dash__bar adv-dash__bar--lane" aria-hidden>
                {nextHourLanes.map((cell, i) => (
                  <div
                    key={`precip-${i}`}
                    className={`adv-dash__bar-cell${cell.isNight ? " adv-dash__bar-cell--night" : ""}`}
                    style={{ background: cell.precipColor }}
                  />
                ))}
              </div>
              <div className="adv-dash__wind-lane" aria-hidden>
                {nextHourLanes.map((cell, i) => (
                  <div
                    key={`wind-${i}`}
                    className={`adv-dash__wind-cell${cell.isNight ? " adv-dash__wind-cell--night" : ""}`}
                  >
                    <span
                      className="adv-dash__wind-fill"
                      style={{ height: cell.windHeightPct, background: cell.windColor }}
                    />
                  </div>
                ))}
              </div>
            </div>
            <div className="adv-dash__micro-axis" aria-hidden>
              <span>Now</span>
              <span>15 min</span>
              <span>30 min</span>
              <span>45 min</span>
              <span>60 min</span>
            </div>
          </div>
        ) : null}

        {hasDay && !isBasic ? (
          <div
            className={`adv-dash__block adv-dash__block--day adv-dash__strip adv-dash__strip--day${
              dayHeatPeakLine ? " adv-dash__strip--heat" : ""
            }${dayColdLine ? " adv-dash__strip--cold" : ""}`}
          >
            <div className="adv-dash__strip-head">
              <span className="adv-dash__strip-label">Next 24 hours</span>
              <span className="adv-dash__strip-answer">{dayStripSummary}</span>
            </div>
            {dayHeatPeakLine ? (
              <p className="adv-dash__heat-callout">{dayHeatPeakLine}</p>
            ) : null}
            {dayColdLine ? <p className="adv-dash__cold-callout">{dayColdLine}</p> : null}
            <div className="adv-dash__lane-legend" aria-hidden>
              <span className="adv-dash__legend-swatch adv-dash__legend-swatch--heat">Color = heat index (or wind chill)</span>
              <span className="adv-dash__legend-swatch adv-dash__legend-swatch--rain">Bottom stripe = rain or snow</span>
            </div>
            <div className="adv-dash__hour-scroll" role="img" aria-label={`Hourly forecast at ${areaLabel}`}>
              <div className="adv-dash__hour-row adv-dash__hour-row--timed">
                <ChartNightBandOverlay bands={dayNightBands} className="adv-dash__night-overlay adv-dash__night-overlay--hours" />
                {hourSamples.map((h) => {
                  const feels = resolveIntervalFeelsLikeF(h);
                  const air = Math.round(h.tempF);
                  const gust = h.windGustMph ?? h.windMph ?? 0;
                  const comfort = hourComfortCallout(feels, air, gust);
                  const heatSlot = comfort.kind === "heat";
                  const coldSlot = comfort.kind === "cold";
                  const timeLabel = formatHourlySlotTimeLabel(h.timeIso);
                  const isNowSlot = timeLabel === "Now";
                  const slotMs = new Date(h.timeIso).getTime();
                  const nightSlot =
                    forecastLat != null &&
                    forecastLng != null &&
                    Number.isFinite(slotMs) &&
                    isNightAt(forecastLat, forecastLng, slotMs + 1_800_000);
                  const minutePrecipActive = Boolean(
                    minutePrecip?.minutes
                      .slice(0, 15)
                      .some((m) =>
                        precipIsActive(
                          m.precipIntensityMmh,
                          m.precipProbability,
                          m.precipType as PrecipTypeCode
                        )
                      )
                  );
                  const precip = hourlyPrecipForDisplay(h, {
                    isNowSlot,
                    nowPrecipMmh:
                      nowcast?.precipInPerHr != null ? nowcast.precipInPerHr * 25.4 : null,
                    minutePrecipActive: minutePrecip ? minutePrecipActive : undefined,
                  });
                  const precipLabel = precipDisplayLabel(
                    precip.type,
                    precip.intensityMmh,
                    precip.probability
                  );
                  const precipColor = precipTypeColor(
                    precip.type,
                    precip.intensityMmh,
                    precip.probability
                  );
                  return (
                    <div
                      key={h.timeIso}
                      className={`adv-dash__hour-card${
                        heatSlot ? " adv-dash__hour-card--heat" : ""
                      }${coldSlot ? " adv-dash__hour-card--cold" : ""}${
                        precip.active ? " adv-dash__hour-card--wet" : ""
                      }${nightSlot ? " adv-dash__hour-card--night" : ""}`}
                      style={{
                        background: feelsLikeCellColor(feels),
                        borderBottomColor: precip.active ? precipColor : "transparent",
                      }}
                      title={`${timeLabel}: feels like ${
                        weatherCelsius ? fahrenheitToCelsius(feels) : feels
                      }°${
                        air !== feels ? `, air ${weatherCelsius ? fahrenheitToCelsius(air) : air}°` : ""
                      }${precipLabel ? `, ${precipLabel}` : ", dry"}${
                        gust >= 18
                          ? `, gusts to ${roadMiles ? Math.round(gust) : mphToKmh(gust)} ${
                              roadMiles ? "mph" : "km/h"
                            }`
                          : ""
                      }`}
                    >
                      <span className="adv-dash__hour-time">{timeLabel}</span>
                      <span className="adv-dash__hour-temp">
                        {weatherCelsius ? fahrenheitToCelsius(feels) : feels}°
                      </span>
                      {air !== feels ? (
                        <span className="adv-dash__hour-air">Air {air}°</span>
                      ) : null}
                      {precipLabel ? (
                        <span
                          className="adv-dash__hour-precip-tag"
                          style={{
                            borderColor: precipTypeColor(
                              precip.type,
                              precip.intensityMmh,
                              precip.probability
                            ),
                          }}
                        >
                          {precipLabel}
                        </span>
                      ) : null}
                      {gust >= 18 ? (
                        <span className="adv-dash__hour-wind-tag">Wind {Math.round(gust)}</span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {hasDay && isBasic ? (
          <div className="adv-dash__block adv-dash__block--day adv-dash__strip">
            <div className="adv-dash__strip-head">
              <span className="adv-dash__strip-label">Outlook</span>
            </div>
            <p className="adv-dash__strip-note">
              {resolveIntervalFeelsLikeF({
                tempF: hours[0]?.tempF ?? 0,
                feelsLikeF: hours[0]?.feelsLikeF,
                humidityPct: hours[0]?.humidityPct,
                windMph: hours[0]?.windMph,
                windGustMph: hours[0]?.windGustMph,
              })}
              ° now · check expanded view for detail
            </p>
          </div>
        ) : null}

        {hasMultiDay ? (
          <div
            className={`adv-dash__block adv-dash__block--week adv-dash__strip adv-dash__strip--week${
              weekHeatLine ? " adv-dash__strip--heat" : ""
            }${weekColdLine ? " adv-dash__strip--cold" : ""}`}
          >
            <div className="adv-dash__strip-head">
              <span className="adv-dash__strip-label">Next seven days</span>
            </div>
            {weekHeatLine ? <p className="adv-dash__heat-callout">{weekHeatLine}</p> : null}
            {weekColdLine ? <p className="adv-dash__cold-callout">{weekColdLine}</p> : null}
            <div className="adv-dash__week-scroll" role="img" aria-label={`Daily forecast at ${areaLabel}`}>
              <div className="adv-dash__week-row">
                {days.slice(0, 7).map((d, i) => {
                  const peakFeels = d.maxFeelsLikeF;
                  const lowFeels = d.minFeelsLikeF;
                  const colorFeels = peakFeels ?? d.highF;
                  const heatDay = peakFeels != null && heatIndexNotable(peakFeels);
                  const coldDay =
                    lowFeels != null && isWindChillDisplay(lowFeels, d.lowF);
                  const precipBadge = dailyPrecipBadge(d);
                  const precipAccent = precipBadge
                    ? dailyPrecipAccentColor(
                        precipBadge.type,
                        d.precipChance,
                        d.snowfallCm
                      )
                    : null;
                  return (
                  <div
                    key={d.dateIso}
                    className={`adv-dash__week-cell${heatDay ? " adv-dash__week-cell--heat" : ""}${
                      coldDay ? " adv-dash__week-cell--cold" : ""
                    }${precipBadge ? " adv-dash__week-cell--wet" : ""}`}
                    style={{
                      background: feelsLikeCellColor(colorFeels),
                      ...(precipAccent ? { borderBottomColor: precipAccent } : null),
                    }}
                  >
                    <span className="adv-dash__week-day">{formatDailyDayLabel(d, i)}</span>
                    <span className="adv-dash__week-hi">{d.highF}° high</span>
                    <span className="adv-dash__week-lo">{d.lowF}° low</span>
                    {heatDay && peakFeels != null ? (
                      <span
                        className="adv-dash__week-heat"
                        style={{ borderColor: feelsLikeCellColor(peakFeels) }}
                      >
                        Heat index up to {peakFeels}°
                        {peakFeels > d.highF + 1 ? ` · Air ${d.highF}°` : ""}
                      </span>
                    ) : peakFeels != null && peakFeels > d.highF + 2 ? (
                      <span className="adv-dash__week-heat adv-dash__week-heat--mild">
                        Feels like up to {peakFeels}°
                      </span>
                    ) : null}
                    {coldDay && lowFeels != null ? (
                      <span
                        className="adv-dash__week-cold"
                        style={{ borderColor: feelsLikeCellColor(lowFeels) }}
                      >
                        Wind chill to {lowFeels}°
                        {lowFeels < d.lowF - 1 ? ` · Air ${d.lowF}°` : ""}
                      </span>
                    ) : null}
                    {d.daytimeConditions ? (
                      <span className="adv-dash__week-cond">{d.daytimeConditions}</span>
                    ) : null}
                    {precipBadge ? (
                      <span
                        className="adv-dash__week-precip"
                        style={{ borderColor: precipAccent ?? undefined }}
                      >
                        {precipBadge.label}
                      </span>
                    ) : null}
                  </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : showWeekSection ? (
          <div className="adv-dash__block adv-dash__block--week adv-dash__strip adv-dash__strip--week">
            <div className="adv-dash__strip-head">
              <span className="adv-dash__strip-label">Next seven days</span>
            </div>
            <p className="adv-dash__strip-note">Loading daily forecast from  Weather</p>
          </div>
        ) : null}
      </div>

      <StormPathSourcesAttribution
        theme="dark"
        includeAppleWeather={showAppleWeatherAttr}
        className="adv-dash__apple-weather"
      />
    </section>
  );
}
