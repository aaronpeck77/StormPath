import type { MapViewMode } from "./DriveMap";
import type { LngLat } from "../nav/types";
import type { RouteChangeOffer } from "../nav/routeConsent";
import { useEffect, useMemo, useState } from "react";
import {
  shouldShowManualOffRouteUi,
  shouldShowTrafficBypassUi,
} from "../nav/constants";
import {
  formatArrivalClockCompact,
  formatArrivalClockParts,
  formatEtaDuration,
  formatEtaDurationToolbar,
} from "./formatEta";
import { displaySpeed, speedUnitLabel } from "../utils/displayUnits";
import { SPEED_LIMIT_DISPLAY_ENABLED } from "../nav/postedSpeed";
import { ROUTE_ACTIVE_COLOR } from "./mapRouteStyle";
import { TABLET_LANDSCAPE_MQ } from "./LandscapeNavigationDock";
const VIEW_CYCLE: { mode: MapViewMode; label: string; line: string }[] = [
  { mode: "route", label: "Rt", line: ROUTE_ACTIVE_COLOR },
  { mode: "drive", label: "Dr", line: "#22c55e" },
  { mode: "topdown", label: "Mp", line: "#a855f7" },
];

function hexToRgba(hex: string, a: number): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return `rgba(100, 116, 139, ${a})`;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

type Props = {
  viewMode: MapViewMode;
  onViewMode: (m: MapViewMode) => void;
  onOpenSaved: () => void;
  navigationStarted: boolean;
  onGo: () => void;
  showGo: boolean;
  speedMph: number | null;
  postedMph: number | null;
  /** False outside the US and the UK: show km/h. The mph values above stay in miles for the over-speed check. */
  useMiles?: boolean;
  /** Lim is a road-class average, not map data — never drives the over-speed warning. */
  postedMphIsClassEstimate?: boolean;
  /** Lim came from the road ahead. Show the number without an estimate mark. */
  postedMphFromHorizon?: boolean;
  onStop: () => void;
  hasTrip: boolean;
  /** Planning with no destination: quick return along the reversed last Go route. */
  showReturnTripButton?: boolean;
  returnTripLabel?: string;
  returnTripTitle?: string;
  onReturnTrip?: () => void;
  /** ★ in route / map (topdown): shown while navigating; hidden in drive only (saves bar space) */
  showSavedPlacesButton: boolean;
  /** Rt/Mp/Dr cycle — set false to hide entirely */
  showViewCycleButton?: boolean;
  /** Rt/Dr/Mp cycle only after Go — planning stays in route view with control disabled */
  viewCycleDisabled?: boolean;
  /** Active leg ETA while driving (minutes, fused score) */
  driveEtaMinutes: number | null;
  /** Destination pin — arrival clock is dest-local, including weekday/zone on long trips. */
  destLngLat?: LngLat | null;
  showRadar: boolean;
  onToggleRadar: () => void;
  /** When false, hide the Rad button entirely (not just inactive). */
  showRadarButton?: boolean;
  radarEnabled?: boolean;
  /** Compact no-meridiem mosaic time shown inside the Rad button when radar is on. */
  radarClockCompact?: string | null;
  /** Driver left the locked route — choose stay vs return. */
  showOffRouteBanner?: boolean;
  offRouteRejoinActive?: boolean;
  offRouteRejoinDistanceLabel?: string | null;
  offRouteOptionsBusy?: boolean;
  onStayOnThisRoad?: () => void;
  onReturnToOriginalRoute?: () => void;
  /** Traffic bypass (moved off progress bar) */
  showTrafficBypass?: boolean;
  bypassBusy?: boolean;
  onTrafficBypass?: () => void;
  /** Pull the live route around a hazard. Drive opens it. Undo and Cancel live on the overview. */
  hazardBypassActive?: boolean;
  hazardBypassBusy?: boolean;
  hazardBypassCanUndo?: boolean;
  hazardBypassAtLimit?: boolean;
  onHazardBypassEnter?: () => void;
  onHazardBypassUndo?: () => void;
  onHazardBypassCancel?: () => void;
  /** Highway-tier route-change consent (docs/ROUTE_CONSENT.md). The new route
   *  is already guiding — this card only gates the return-to-original choice
   *  and auto-dismisses on timeout. */
  routeChangeOffer?: RouteChangeOffer | null;
  onRouteChangeOfferKeep?: () => void;
  onRouteChangeOfferReturn?: () => void;
};

export function BottomToolbar({
  viewMode,
  onViewMode,
  onOpenSaved,
  navigationStarted,
  onGo,
  showGo,
  speedMph,
  postedMph,
  useMiles = true,
  postedMphIsClassEstimate = false,
  postedMphFromHorizon = false,
  onStop,
  hasTrip,
  showReturnTripButton = false,
  returnTripLabel = "",
  returnTripTitle,
  onReturnTrip,
  showSavedPlacesButton,
  showViewCycleButton = true,
  viewCycleDisabled = false,
  driveEtaMinutes,
  destLngLat = null,
  showRadar,
  onToggleRadar,
  showRadarButton = true,
  radarEnabled = true,
  radarClockCompact = null,
  showOffRouteBanner = false,
  offRouteRejoinActive = false,
  offRouteRejoinDistanceLabel = null,
  offRouteOptionsBusy = false,
  onStayOnThisRoad,
  onReturnToOriginalRoute,
  showTrafficBypass = false,
  bypassBusy = false,
  onTrafficBypass,
  hazardBypassActive = false,
  hazardBypassBusy = false,
  hazardBypassCanUndo = false,
  hazardBypassAtLimit = false,
  onHazardBypassEnter,
  onHazardBypassUndo,
  onHazardBypassCancel,
  routeChangeOffer = null,
  onRouteChangeOfferKeep,
  onRouteChangeOfferReturn,
}: Props) {
  const viewEntry = VIEW_CYCLE.find((v) => v.mode === viewMode) ?? VIEW_CYCLE[0]!;
  const cycleViewMode = () => {
    const i = VIEW_CYCLE.findIndex((v) => v.mode === viewMode);
    const next = VIEW_CYCLE[(i + 1) % VIEW_CYCLE.length]!;
    onViewMode(next.mode);
  };

  /** Wall-clock tick so arrival time stays honest; also resets when live ETA changes. */
  const [etaTickMs, setEtaTickMs] = useState(() => Date.now());
  useEffect(() => {
    if (!navigationStarted) return;
    setEtaTickMs(Date.now());
    const id = window.setInterval(() => setEtaTickMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [navigationStarted, driveEtaMinutes]);

  /* iPad landscape panel has room for the unabbreviated ETA read-out —
   * full weekday, full "hr/min" duration, and the zone when it differs. */
  const [tabletLandscape, setTabletLandscape] = useState(
    () => typeof window !== "undefined" && window.matchMedia(TABLET_LANDSCAPE_MQ).matches
  );
  useEffect(() => {
    const mq = window.matchMedia(TABLET_LANDSCAPE_MQ);
    const apply = () => setTabletLandscape(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const arrivalAtMs = useMemo(() => {
    const m = driveEtaMinutes ?? 0;
    if (m <= 0) return null;
    return etaTickMs + Math.round(m) * 60_000;
  }, [etaTickMs, driveEtaMinutes]);
  const arrivalClockParts = useMemo(
    () =>
      arrivalAtMs != null
        ? formatArrivalClockParts(arrivalAtMs, {
            destLngLat,
            nowMs: etaTickMs,
            weekdayFormat: tabletLandscape ? "long" : "short",
          })
        : null,
    [arrivalAtMs, destLngLat, etaTickMs, tabletLandscape]
  );

  const driveNavUi = navigationStarted && viewMode === "drive";
  const mapNavUi = navigationStarted && viewMode === "topdown";
  const routeUi = viewMode === "route";
  const [drivePhoneLayout, setDrivePhoneLayout] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 520px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 520px)");
    const apply = () => setDrivePhoneLayout(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  /** Mapbox posted limit when available — small buffer reduces GPS jitter. */
  const SPEED_OVER_BUFFER_MPH = 3;
  const speedOverPosted =
    speedMph != null &&
    postedMph != null &&
    postedMph > 0 &&
    !postedMphIsClassEstimate &&
    speedMph > postedMph + SPEED_OVER_BUFFER_MPH;

  return (
    <div
      className={`nav-bottom-toolbar${driveNavUi ? " nav-bottom-toolbar--drive" : ""}${
        driveNavUi && drivePhoneLayout ? " nav-bottom-toolbar--drive-phone" : ""
      }${mapNavUi ? " nav-bottom-toolbar--mapnav" : ""}${
        mapNavUi && drivePhoneLayout ? " nav-bottom-toolbar--mapnav-phone" : ""
      }${routeUi ? " nav-bottom-toolbar--route" : ""}`}
      aria-label="Map and trip controls"
    >
      {hazardBypassActive ? (
        <div className="nav-hazard-bypass" role="status">
          <span className="nav-hazard-bypass__text">
            {hazardBypassBusy
              ? "Following the roads…"
              : hazardBypassAtLimit
                ? "Two bends. Undo one, or tap the view button to drive this line."
                : "Pull the line, then let go. The view button drives this line."}
          </span>
          <div className="nav-hazard-bypass__actions">
            <button
              type="button"
              className="nav-bottom-off-route__btn"
              disabled={hazardBypassBusy || !hazardBypassCanUndo}
              onClick={onHazardBypassUndo}
            >
              Undo
            </button>
            <button
              type="button"
              className="nav-bottom-off-route__btn nav-bottom-off-route__btn--primary"
              disabled={hazardBypassBusy}
              onClick={onHazardBypassCancel}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {routeChangeOffer && onRouteChangeOfferKeep ? (
        <div className="nav-bottom-off-route nav-bottom-off-route--offer" role="status">
          <span className="nav-bottom-off-route__text">
            Route changed — same destination.
            {routeChangeOffer.rejoinsPrevious ? " New line rejoins your route ahead." : ""}
          </span>
          <div className="nav-bottom-off-route__actions">
            {onRouteChangeOfferReturn ? (
              <button
                type="button"
                className="nav-bottom-off-route__btn nav-bottom-off-route__btn--primary"
                onClick={onRouteChangeOfferReturn}
              >
                Return to original
              </button>
            ) : null}
            <button
              type="button"
              className="nav-bottom-off-route__btn"
              onClick={onRouteChangeOfferKeep}
            >
              Keep new route
            </button>
          </div>
        </div>
      ) : null}
      {shouldShowManualOffRouteUi() && showOffRouteBanner && (
        <div className="nav-bottom-off-route" role="status">
          <span className="nav-bottom-off-route__text">
            {offRouteRejoinActive
              ? `Returning to your route${offRouteRejoinDistanceLabel ? ` — ${offRouteRejoinDistanceLabel}` : ""}.`
              : offRouteOptionsBusy && !onStayOnThisRoad
                ? "Updating directions…"
                : "You're off your route."}
          </span>
          {(onStayOnThisRoad || onReturnToOriginalRoute) && (
            <div className="nav-bottom-off-route__actions">
              {onStayOnThisRoad ? (
                <button
                  type="button"
                  className="nav-bottom-off-route__btn nav-bottom-off-route__btn--primary"
                  disabled={offRouteOptionsBusy}
                  onClick={onStayOnThisRoad}
                >
                  {offRouteOptionsBusy ? "Updating…" : "Stay on this road"}
                </button>
              ) : null}
              {onReturnToOriginalRoute && !offRouteRejoinActive ? (
                <button
                  type="button"
                  className="nav-bottom-off-route__btn"
                  disabled={offRouteOptionsBusy}
                  onClick={onReturnToOriginalRoute}
                >
                  Return to original route
                </button>
              ) : null}
            </div>
          )}
        </div>
      )}
      {navigationStarted && shouldShowTrafficBypassUi() && showTrafficBypass && onTrafficBypass && (
        <div className="nav-bottom-bypass-chip">
          <button
            type="button"
            className="nav-bottom-bypass-chip__btn"
            disabled={bypassBusy}
            onClick={onTrafficBypass}
            title="Compare alternate routes"
          >
            {bypassBusy ? "Bypass…" : "Traffic bypass"}
          </button>
        </div>
      )}
      <div className="nav-bottom-toolbar__main">
        <div className="nav-bottom-toolbar__left">
          {navigationStarted && (
            <div className="nav-bottom-stats-row nav-bottom-stats-row--lead" aria-label="Speed and limit">
              <div className="nav-bottom-stat">
                <span className="nav-bottom-stat-k">Spd</span>
                <span
                  className={`nav-bottom-stat-v${speedOverPosted ? " nav-bottom-stat-v--speed-over" : ""}`}
                  title={speedOverPosted ? "Over posted speed limit — follow road signs" : undefined}
                >
                  {speedMph != null ? displaySpeed(speedMph, useMiles) : "—"}
                  <small> {speedUnitLabel(useMiles)}</small>
                </span>
              </div>
              {SPEED_LIMIT_DISPLAY_ENABLED ? (
              <div className="nav-bottom-stat">
                <span className="nav-bottom-stat-k">Lim</span>
                <span
                  className={`nav-bottom-stat-v${postedMphIsClassEstimate && !postedMphFromHorizon ? " nav-bottom-stat-v--limit-guess" : ""}`}
                  title={
                    postedMph == null
                      ? "No reliable map limit here — obey posted road signs"
                      : postedMphFromHorizon
                        ? "Limit from the road ahead. Obey the posted sign."
                        : postedMphIsClassEstimate
                          ? "No map limit here — typical limit for this class of road. Obey posted road signs."
                          : "Map estimate only — always obey posted road signs. Not for enforcement."
                  }
                >
                  {postedMph != null ? displaySpeed(postedMph, useMiles) : "—"}
                  {postedMph != null && !postedMphFromHorizon ? (
                    <small>{postedMphIsClassEstimate ? " ~est" : " est"}</small>
                  ) : null}
                </span>
              </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="nav-bottom-toolbar__center">
          <div className="nav-bottom-toolbar__modes">
            {showViewCycleButton && (
              <button
                type="button"
                title={
                  viewCycleDisabled
                    ? "Tap Go to start — then you can switch between Route, Drive, and Map view."
                    : hazardBypassActive && viewMode === "route"
                      ? "Drive the line on screen."
                      : `${viewEntry.label}: ${viewEntry.mode === "route" ? "Route overview" : viewEntry.mode === "drive" ? "Drive / navigation" : "Map top-down"}. Tap for next view.`
                }
                className="nav-mode-cycle"
                disabled={viewCycleDisabled}
                style={
                  viewCycleDisabled
                    ? {
                        borderColor: "rgba(255, 255, 255, 0.22)",
                        background: "rgba(71, 85, 105, 0.35)",
                        boxShadow: "none",
                      }
                    : {
                        borderColor: viewEntry.line,
                        background: hexToRgba(viewEntry.line, 0.22),
                        boxShadow: "none",
                      }
                }
                onClick={cycleViewMode}
              >
                <span className="nav-mode-cycle__label">{viewEntry.label}</span>
                <span className="nav-mode-cycle__hint">view</span>
              </button>
            )}
            {driveNavUi && onHazardBypassEnter ? (
              <button
                type="button"
                className="nav-mode-sq nav-mode-sq--bend"
                title="Pull the route around a hazard"
                disabled={hazardBypassBusy}
                onClick={onHazardBypassEnter}
              >
                <span className="nav-mode-sq--radar__name">Bend</span>
              </button>
            ) : null}
            {/* Rad: route + map (topdown) while navigating; hidden in drive to save bar space */}
            {!driveNavUi && showRadarButton && (
              <button
                type="button"
                title={
                  radarEnabled
                    ? showRadar
                      ? "Radar on — tap to hide precipitation"
                      : "Radar off — tap to show precipitation"
                    : "Radar disabled in Settings"
                }
                className={`nav-mode-sq nav-mode-sq--radar${showRadar ? " is-on" : " is-off"}`}
                aria-pressed={showRadar}
                aria-label={showRadar ? "Radar on" : "Radar off"}
                onClick={radarEnabled ? onToggleRadar : undefined}
                disabled={!radarEnabled}
              >
                <span className="nav-mode-sq--radar__name">Rad</span>
                <span className="nav-mode-sq--radar__state">{showRadar ? radarClockCompact ?? "On" : "Off"}</span>
              </button>
            )}
            {routeUi && showGo && (
              <button type="button" className="nav-mode-sq nav-mode-sq--go" onClick={onGo} title="Start navigation">
                Go
              </button>
            )}
            {showReturnTripButton && onReturnTrip ? (
              <button
                type="button"
                className="nav-mode-sq nav-mode-sq--return"
                onClick={onReturnTrip}
                aria-label={
                  returnTripTitle ??
                  (returnTripLabel
                    ? `Return to ${returnTripLabel}`
                    : "Return to previous destination")
                }
                title={returnTripTitle ?? "Return to where you started your last trip"}
              >
                <span className="nav-mode-sq--return__glyph" aria-hidden>
                  ↩
                </span>
                <span className="nav-mode-sq--return__label">{returnTripLabel || "Return"}</span>
              </button>
            ) : null}
            {showSavedPlacesButton && (
              <button
                type="button"
                title="Saved places"
                className="nav-mode-sq nav-mode-sq--saved"
                onClick={onOpenSaved}
              >
                ★
              </button>
            )}
            {navigationStarted && (
              <button type="button" className="nav-bottom-tool nav-bottom-tool--stop" onClick={onStop}>
                Stop
              </button>
            )}
            {routeUi && !navigationStarted && hasTrip && (
              <button type="button" className="nav-bottom-tool nav-bottom-tool--stop" onClick={onStop}>
                Stop
              </button>
            )}
          </div>
        </div>

        <div className="nav-bottom-toolbar__right">
          {!routeUi && showGo && (
            <button type="button" className="nav-bottom-go" onClick={onGo}>
              Go
            </button>
          )}

          {!routeUi && !navigationStarted && hasTrip && (
            <button type="button" className="nav-bottom-tool nav-bottom-tool--stop nav-bottom-tool--solo" onClick={onStop}>
              Stop
            </button>
          )}

          {navigationStarted &&
          driveEtaMinutes != null &&
          driveEtaMinutes > 0 &&
          arrivalAtMs != null &&
          arrivalClockParts ? (
            <div
              className="nav-bottom-toolbar__drive-meta"
              aria-label={`ETA ${formatArrivalClockCompact(arrivalAtMs, { destLngLat, nowMs: etaTickMs })}, ${formatEtaDuration(driveEtaMinutes)} remaining`}
            >
              <div className="nav-bottom-toolbar__drive-eta-compact">
                <span className="nav-bottom-toolbar__drive-eta-line nav-bottom-toolbar__drive-eta-line--arrival">
                  <span className="nav-bottom-toolbar__drive-eta-prefix">ETA </span>
                  <span className="nav-bottom-toolbar__drive-eta-clock">{arrivalClockParts.clock}</span>
                  {tabletLandscape && arrivalClockParts.zone ? (
                    <span className="nav-bottom-toolbar__drive-eta-zone"> {arrivalClockParts.zone}</span>
                  ) : null}
                </span>
                <span className="nav-bottom-toolbar__drive-eta-line nav-bottom-toolbar__drive-eta-line--remaining">
                  {arrivalClockParts.weekday ? `${arrivalClockParts.weekday} · ` : ""}
                  {tabletLandscape
                    ? formatEtaDuration(driveEtaMinutes)
                    : formatEtaDurationToolbar(driveEtaMinutes)}
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
