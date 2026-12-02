import { Capacitor } from "@capacitor/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { getPayTier, PAY_TIER_OVERRIDE_LS_KEY } from "../billing/payFeatures";
import { getBasicBannerDebugLine } from "../ads/adMobClient";
import {
  clearDriveDumps,
  driveDiagSnapshot,
  formatDriveDiagLines,
  listDriveDumps,
  type DriveDumpEntry,
} from "../nav/driveDiagnostics";
import { getDedupeStats } from "../utils/requestDeduplication";
import { getOfflineTileBucketCounts, getOfflineTileStats } from "../map/offlineTileCache";
import { getRouteCacheHitStats, getRouteCacheStats } from "../utils/routeCache";
import { getPlusEntitlementDebugSnapshot } from "../billing/revenueCat";
import { useRevenueCat } from "../billing/useRevenueCat";
import {
  formatPlusSubscribeButton,
  PLUS_AUTO_RENEW_DISCLOSURE,
  PLUS_SUBSCRIPTION_FALLBACK_PRICE_LINE,
  PLUS_SUBSCRIPTION_TITLE,
} from "../billing/subscriptionCopy";
import { getWebEnv } from "../config/env";
import { isCrashReportingEnabled } from "../monitoring/sentry";
import { lastCrashDiagnosticsLines } from "../monitoring/lastCrash";
import { stormpathVersionChipLabel, stormpathVersionLabel } from "../appVersion";
import { stormpathBuildFlavor, stormpathFlavorChipLabel } from "../config/buildFlavor";
import { safeStorage } from "../storage/safeStorage";
import { MapKeyPanel } from "./MapKeyPanel";
import { DotCoveragePanel } from "./DotCoveragePanel";
import { PUCK_COLORS, puckColorById, type PuckColorId } from "./puckColor";
import { StormPathSourcesAttribution } from "./StormPathSourcesAttribution";
import type { HomeMapFraming } from "../map/homeMapFraming";
import type { RadarDisplayMode } from "../state/settingsStore";
import { STORMY_AVAILABLE } from "../stormy/stormyAvailability";
import { STORMY_COMMANDS } from "../stormy/stormyCommands";
import { STORMY_VOICE_HINT } from "../stormy/stormyVoiceHint";
import type { VoiceLevel } from "../voice/voiceLevel";
import type { GuidanceLanguagePref } from "../utils/guidanceLanguage";
import type { HomePuckFollowMode } from "../map/homePuckFollow";
import { RV_VEHICLE_DIMS, TRUCK_VEHICLE_DIMS, type VehicleMode } from "../nav/vehicleProfile";
import { carPlayConnected } from "../services/carSessionPublish";

type ActivityTrailPanel = {
  count: number;
  spanDays: number | null;
  oldestLabel: string;
  newestLabel: string;
  /** Master opt-in: when off, no new dots are recorded and nothing is ranked / framed by the trail. */
  learnEnabled: boolean;
  onLearnEnabledChange: (on: boolean) => void;
  showOnMap: boolean;
  onShowOnMapChange: (on: boolean) => void;
  /** Launch / idle map: auto, GPS street view, or usual driving area (when enough dots). */
  homeMapFraming: HomeMapFraming;
  onHomeMapFramingChange: (mode: HomeMapFraming) => void;
  /** Enough trail dots to offer “usual area” home framing. */
  homeAreaAvailable: boolean;
  /** Wi‑Fi tile cache warm over density-capped home region. */
  homePreloadEnabled: boolean;
  onHomePreloadEnabledChange: (on: boolean) => void;
  homePreloadAvailable: boolean;
  homePreloadSizeLabel: string | null;
  onClear: () => void;
};

type Props = {
  open: boolean;
  onClose: () => void;
  /** Bumped from App after dev tier override so `getPayTier()` is reflected in About without reload. */
  payTierProbeKey?: number;
  /** When set (dev + most prod builds), run after mutating {@link PAY_TIER_OVERRIDE_LS_KEY} so the app re-reads tier. */
  onPayTierOverride?: () => void;
  /** Plus: sparse GPS dot history on this device — stats + map overlay toggle */
  activityTrail?: ActivityTrailPanel | null;
  /** Home screen (no trip): keep puck centered vs free map panning. */
  homePuckFollow: HomePuckFollowMode;
  onHomePuckFollowChange: (mode: HomePuckFollowMode) => void;
  settings: {
    radarEnabled: boolean;
    radarDisplayMode: RadarDisplayMode;
    stormEnabled: boolean;
    trafficEnabled: boolean;
    weatherHintsEnabled: boolean;
    dataSaverEnabled: boolean;
    autoRerouteEnabled: boolean;
    voiceGuidanceEnabled: boolean;
    voiceLevel: VoiceLevel;
    assistantEnabled: boolean;
    assistantName: string;
    gpsHighRefreshEnabled: boolean;
    mapMatchingEnabled: boolean;
    /** Landscape / side view only — portrait layout ignores this */
    landscapeSideHand: "right" | "left";
    puckColor: PuckColorId;
    guidanceLanguage: GuidanceLanguagePref;
    vehicleMode: VehicleMode;
    vehicleHeightFt: number;
    vehicleWidthFt: number;
    vehicleWeightLb: number;
    dotEventsEnabled: boolean;
    winterConditionsEnabled: boolean;
  };
  onSettings: (next: Props["settings"]) => void;
  /** Replays the first-launch coachmark walk-through. Resets the suppression flag and asks
   * App.tsx to show the tour again. About sheet closes itself before the tour starts. */
  onReplayCoachmarks?: () => void;
  /** When false, auto-reroute / bypass settings are hidden (feature not shippable yet). */
  liveRerouteEnabled?: boolean;
  /** Opens the StormPath Tools sheet (extras: share ETA, mileage log, …). */
  onOpenTools?: () => void;
  /** CarPlay scene is connected but the car display was "unplugged" from the
   * live trip — show the Plug In row that re-attaches guidance on the car. */
  carPlayDetached?: boolean;
  /** Re-attaches CarPlay guidance to the live trip (inverse of companion Unplug). */
  onPlugInCarPlay?: () => void;
};

function dumpDateLabel(ms: number): string {
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function dumpEntryText(d: DriveDumpEntry, versionLabel: string): string {
  const when = dumpDateLabel(d.savedAtMs);
  return `StormPath ${versionLabel} — drive dump ${when}${d.ageLabel ? ` (${d.ageLabel})` : ""}\n${d.text}`;
}

/**
 * Map “About” — version, subscription tier, credits, and placeholders for store submission (privacy/terms/support).
 */
export function AboutSheet({
  open,
  onClose,
  payTierProbeKey = 0,
  onPayTierOverride,
  activityTrail = null,
  homePuckFollow,
  onHomePuckFollowChange,
  settings,
  onSettings,
  onReplayCoachmarks,
  liveRerouteEnabled = true,
  onOpenTools,
  carPlayDetached = false,
  onPlugInCarPlay,
}: Props) {
  const dev = import.meta.env.DEV;
  const tier = useMemo(() => getPayTier(), [open, payTierProbeKey]);
  const tierLabel = tier === "plus" ? "Plus" : "Basic";
  const plus = tier === "plus";
  const payTierOverrideMode = useMemo((): "none" | "free" | "plus" => {
    if (!onPayTierOverride) return "none";
    const v = safeStorage.get(PAY_TIER_OVERRIDE_LS_KEY)?.toLowerCase();
    if (v === "free") return "free";
    if (v === "plus" || v === "pro") return "plus";
    return "none";
  }, [onPayTierOverride, open, payTierProbeKey]);
  const env = useMemo(() => getWebEnv(), []);
  const [supportNote, setSupportNote] = useState("");
  const [iapDebugLine, setIapDebugLine] = useState("");
  const [offlineTileLine, setOfflineTileLine] = useState("Offline tiles: …");
  const [carPlayDiagLine, setCarPlayDiagLine] = useState("CarPlay: …");
  /* Phase 7 — native IAP through RevenueCat. `iap.ready` is true only when configure
   * resolved successfully (native + non-empty `VITE_REVENUECAT_API_KEY_IOS`); when false,
   * the panel below falls back to the existing `env.upgradeUrl` link. */
  const iap = useRevenueCat();
  const subscribePackages = iap.plusPackages.length
    ? iap.plusPackages
    : iap.defaultPackage
      ? [iap.defaultPackage]
      : [];
  const privacyPolicyHref = env.privacyPolicyUrl;
  const termsOfUseHref = env.termsUrl;
  const syncedEntitlementOnOpenRef = useRef(false);
  /* Clear any leftover purchase / restore banner the next time the sheet reopens. */
  useEffect(() => {
    if (!open) {
      syncedEntitlementOnOpenRef.current = false;
      iap.clearMessage();
    }
  }, [open, iap]);

  /* One silent sync per About open — avoids infinite restore loop on Basic. */
  useEffect(() => {
    if (!open || plus || !iap.ready || syncedEntitlementOnOpenRef.current) return;
    syncedEntitlementOnOpenRef.current = true;
    void iap.syncEntitlement();
  }, [open, plus, iap.ready, iap.syncEntitlement]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    setSupportNote("");
    let cancelled = false;
    void getPlusEntitlementDebugSnapshot().then((line) => {
      if (!cancelled) setIapDebugLine(line);
    });
    /* IDB bucket counts are async — the line renders "…" until they land. */
    setOfflineTileLine("Offline map: …");
    void getOfflineTileBucketCounts().then((b) => {
      if (cancelled) return;
      setOfflineTileLine(
        `Offline map: home ${b.home}/300 · route ${b.corridor}/160 · ${getOfflineTileStats().servedOffline} served offline`
      );
    });
    setCarPlayDiagLine("CarPlay: …");
    void carPlayConnected().then((s) => {
      if (cancelled) return;
      const flag = s.flagged == null ? "flag n/a" : `flag ${s.flagged ? "yes" : "no"}`;
      const scenes = s.sceneStates ? ` · scenes ${s.sceneStates}` : "";
      setCarPlayDiagLine(
        `CarPlay: ${s.connected ? "connected" : "not connected"}${s.detached ? " · detached" : ""} · ${flag}${scenes}`
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open, payTierProbeKey, iap.message]);

  const [activityTrailClearStep, setActivityTrailClearStep] = useState<"idle" | "confirm">("idle");
  const [activityTrailClearAck, setActivityTrailClearAck] = useState(false);
  const [diagnosticsCopied, setDiagnosticsCopied] = useState(false);
  const [driveDumps, setDriveDumps] = useState<DriveDumpEntry[]>([]);
  const [dumpCopiedId, setDumpCopiedId] = useState<number | null>(null);
  useEffect(() => {
    if (!open) {
      setActivityTrailClearStep("idle");
      setActivityTrailClearAck(false);
      setDiagnosticsCopied(false);
      setDumpCopiedId(null);
    } else {
      setDriveDumps(listDriveDumps());
    }
  }, [open]);

  if (!open) return null;

  const versionLabel = stormpathVersionLabel({ dev });
  const flavor = stormpathBuildFlavor();
  const flavorChip = stormpathFlavorChipLabel();
  /* Empty until a trip has run — normal installs see the same panel as always. */
  const driveDiagLines = formatDriveDiagLines(driveDiagSnapshot());
  const diagnosticsLines = [
    `StormPath ${versionLabel}`,
    `Plan: ${tierLabel}`,
    `Binary: ${flavor}${flavor === "testflight" ? " (forced Plus)" : flavor === "appstore" ? " (Basic until IAP)" : ""}`,
    `Crash reporting: ${isCrashReportingEnabled() ? "on (automatic for serious errors)" : "off"}`,
    `Online: ${typeof navigator === "undefined" ? "unknown" : navigator.onLine ? "yes" : "no"}`,
    `Voice: ${settings.voiceLevel}, Data saver: ${
      settings.dataSaverEnabled ? "on" : "off"
    }`,
    `Landscape UI: ${settings.landscapeSideHand === "left" ? "left hand" : "right hand"}`,
    `Puck color: ${puckColorById(settings.puckColor).label.toLowerCase()}`,
    `Vehicle: ${
      settings.vehicleMode === "large"
        ? `large ${settings.vehicleHeightFt}ft x ${settings.vehicleWidthFt}ft x ${settings.vehicleWeightLb}lb`
        : "car"
    }`,
    `Providers: mapbox=${env.mapboxToken ? "on" : "off"}, openweather=${
      env.openWeatherApiKey ? "on" : "off"
    }, tomorrowIo=${env.tomorrowIoApiKey ? "on" : "off"}`,
    iapDebugLine || "iap: loading…",
    carPlayDiagLine,
    getBasicBannerDebugLine(),
    `API dedupe: ${getDedupeStats().hits} shared / ${getDedupeStats().misses} unique`,
    `Route cache: ${getRouteCacheHitStats().hits} hits / ${getRouteCacheHitStats().misses} misses (${getRouteCacheStats().count} stored)`,
    offlineTileLine,
    `Service worker: ${typeof navigator !== "undefined" && "serviceWorker" in navigator ? "registered" : "n/a"}`,
    ...lastCrashDiagnosticsLines(),
    ...driveDiagLines,
  ];
  const diagnosticsText = diagnosticsLines.join("\n");
  const supportEmail = env.supportEmail.trim();

  /* Vehicle dims commit on blur — typing "13.5" must not snap to a clamp mid-entry. */
  const commitVehicleDim = (
    field: "vehicleHeightFt" | "vehicleWidthFt" | "vehicleWeightLb",
    raw: string,
    fallback: number,
    el: HTMLInputElement
  ) => {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) onSettings({ ...settings, [field]: n });
    else el.value = String(fallback);
  };

  return (
    <>
      <div className="about-sheet-scrim" role="presentation" onClick={onClose} />
      <div
        className="about-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-sheet-title"
      >
        <header className="about-sheet__header">
          <div className="about-sheet__header-top">
            <div className="about-sheet__header-title">
              <h2 id="about-sheet-title" className="about-sheet__title">
                StormPath
              </h2>
              <p className="about-sheet__tagline">
                Multi-route driving with live conditions on your route.
              </p>
              <p className="about-sheet__tagline about-sheet__tagline--entity">A PeckTech LLC product</p>
            </div>
            <button type="button" className="about-sheet__close" onClick={onClose} aria-label="Close info">
              Close
            </button>
          </div>
          <div className="about-sheet__header-meta">
            <span
              className="about-sheet__chip"
              title={
                dev
                  ? "Local dev — semver from package.json; TestFlight build numbers appear in shipped IPAs only."
                  : "Matches TestFlight: version from package.json, build number from CI (same as TestFlight list)."
              }
            >
              {stormpathVersionChipLabel({ dev })}
            </span>
            <span
              className={`about-sheet__chip about-sheet__chip--tier${
                plus ? " about-sheet__chip--plus" : " about-sheet__chip--basic"
              }`}
            >
              {tierLabel}
            </span>
            {Capacitor.isNativePlatform() && flavorChip ? (
              <span
                className="about-sheet__chip"
                title={
                  flavor === "appstore"
                    ? "Customer IPA — Basic until Subscribe / Restore. Submit this binary, not TestFlight Plus."
                    : "Internal TestFlight — Plus is forced on this build. Do not submit this IPA to the App Store."
                }
              >
                {flavorChip}
              </span>
            ) : null}
          </div>
        </header>

        {onPayTierOverride ? (
          <div
            className="about-sheet__tier-preview about-sheet__panel about-sheet__panel--devtools"
            role="group"
            aria-label="Test pay tier override"
          >
            <p className="about-sheet__tier-preview-label">Test pay tier</p>
            <div className="about-sheet__tier-preview-btns">
              <button
                type="button"
                className={`about-sheet__tier-preview-btn${
                  payTierOverrideMode === "free" ? " about-sheet__tier-preview-btn--active" : ""
                }`}
                onClick={() => {
                  safeStorage.set(PAY_TIER_OVERRIDE_LS_KEY, "free");
                  onPayTierOverride?.();
                }}
              >
                Basic
              </button>
              <button
                type="button"
                className={`about-sheet__tier-preview-btn${
                  payTierOverrideMode === "plus" ? " about-sheet__tier-preview-btn--active" : ""
                }`}
                onClick={() => {
                  safeStorage.set(PAY_TIER_OVERRIDE_LS_KEY, "plus");
                  onPayTierOverride?.();
                }}
              >
                Plus
              </button>
              <button
                type="button"
                className={`about-sheet__tier-preview-btn${
                  payTierOverrideMode === "none" ? " about-sheet__tier-preview-btn--active" : ""
                }`}
                onClick={() => {
                  safeStorage.remove(PAY_TIER_OVERRIDE_LS_KEY);
                  onPayTierOverride?.();
                }}
              >
                Build default
              </button>
            </div>
            <p className="about-sheet__tier-preview-hint">
              Sets <code className="saved-drawer-code">{PAY_TIER_OVERRIDE_LS_KEY}</code> (same as{" "}
              <code className="saved-drawer-code">getPayTier()</code>). Shown in Vite dev, or in production only when{" "}
              <code className="saved-drawer-code">VITE_PAY_TIER_TEST_PANEL=true</code> (internal QA). Store review
              builds should leave that unset. <strong>Build default</strong> removes the override (dev → Plus unless{" "}
              <code className="saved-drawer-code">VITE_PAY_TIER</code> says otherwise).
            </p>
          </div>
        ) : null}

        <div className="about-sheet__sections">
          {carPlayDetached && onPlugInCarPlay ? (
            <button type="button" className="about-sheet__panel tools-entry" onClick={onPlugInCarPlay}>
              <div className="tools-entry__body">
                <div className="tools-entry__title">Plug In</div>
                <div className="tools-entry__sub">
                  Put this trip back on the car screen — the phone keeps navigating either way.
                </div>
              </div>
              <div className="tools-entry__chev" aria-hidden>
                ›
              </div>
            </button>
          ) : null}
          <details className="about-sheet__panel about-sheet__panel--subscription about-sheet__details">
            <summary>Subscription</summary>
            <p className="about-sheet__p">
              <strong>{PLUS_SUBSCRIPTION_TITLE}</strong> is an optional auto-renewing subscription.
            </p>
            {subscribePackages.length === 0 && (
              <p className="about-sheet__p about-sheet__iap-price">{PLUS_SUBSCRIPTION_FALLBACK_PRICE_LINE}</p>
            )}
            <div className="about-sheet__upgrade-actions">
              {!plus && (
                <>
                  {iap.ready ? (
                    subscribePackages.length > 0 ? (
                      subscribePackages.map((pkg) => (
                        <button
                          key={pkg.identifier || pkg.product?.identifier || formatPlusSubscribeButton(pkg)}
                          type="button"
                          className="about-sheet__upgrade-btn"
                          onClick={() => void iap.purchase(pkg)}
                          disabled={iap.busy}
                        >
                          {iap.purchasing
                            ? "Working…"
                            : formatPlusSubscribeButton(pkg, iap.trialEligibility[pkg.product.identifier] === true)}
                        </button>
                      ))
                    ) : (
                      <button type="button" className="about-sheet__upgrade-btn" disabled>
                        Loading subscription…
                      </button>
                    )
                  ) : Capacitor.isNativePlatform() && env.revenueCatApiKeyIos ? (
                    <button type="button" className="about-sheet__upgrade-btn" disabled>
                      Loading subscription…
                    </button>
                  ) : env.upgradeUrl ? (
                    <a
                      className="about-sheet__upgrade-btn"
                      href={env.upgradeUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Upgrade to {PLUS_SUBSCRIPTION_TITLE}
                    </a>
                  ) : Capacitor.isNativePlatform() ? (
                    <span className="about-sheet__upgrade-muted">
                      In-app Subscribe isn&apos;t in this build — add{" "}
                      <code className="saved-drawer-code">VITE_REVENUECAT_API_KEY_IOS</code> to GitHub
                      Actions secrets and rebuild the <strong>appstore</strong> track.
                    </span>
                  ) : (
                    <span className="about-sheet__upgrade-muted">Upgrade link not set.</span>
                  )}
                </>
              )}
              {iap.ready && (
                <button
                  type="button"
                  className="about-sheet__upgrade-link"
                  onClick={() => void iap.restore()}
                  disabled={iap.busy}
                >
                  {iap.restoring ? "Restoring…" : "Restore purchases"}
                </button>
              )}
              {env.manageSubscriptionUrl ? (
                <a
                  className="about-sheet__upgrade-link"
                  href={env.manageSubscriptionUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Manage subscription
                </a>
              ) : (
                <span className="about-sheet__upgrade-muted">Manage-subscription link not set.</span>
              )}
            </div>
            <p className="about-sheet__iap-legal">{PLUS_AUTO_RENEW_DISCLOSURE}</p>
            <p className="about-sheet__iap-legal-links">
              <a href={privacyPolicyHref} target="_blank" rel="noreferrer">
                Privacy Policy
              </a>
              {" · "}
              <a href={termsOfUseHref} target="_blank" rel="noreferrer">
                Terms of Use (EULA)
              </a>
            </p>
            {iap.message && (
              <p
                className={
                  iap.messageKind === "success"
                    ? "about-sheet__upgrade-success"
                    : "about-sheet__upgrade-muted"
                }
                role={iap.messageKind === "error" ? "alert" : "status"}
              >
                {iap.message}
              </p>
            )}
          </details>

          {!plus && (
            <details className="about-sheet__panel about-sheet__panel--subscription about-sheet__details">
              <summary>What Plus adds</summary>
              <ul className="about-sheet__bullets" aria-label="Plus features">
                <li>
                  <strong>Stormy</strong> — command list on the map. She sets one place, starts or stops the route,
                  and reads the trip. She is not an AI.
                </li>
                <li>
                  <strong>NWS</strong> — full storm map, every active warning, route overlap, and hazard details (Plus
                  only; Basic is navigation, radar, and limited saved places/routes)
                </li>
                <li>
                  <strong>Traffic</strong> overlay + slowdown alerts (Mapbox)
                </li>
                <li>
                  <strong>Weather</strong> — local forecast at your position, route hints (OpenWeather), and minute
                  precip (Tomorrow.io)
                </li>
                {liveRerouteEnabled ? (
                  <li>
                    <strong>Off-route choices</strong> — map view + B/C rejoin paths (your route stays until you pick)
                  </li>
                ) : null}
                <li>
                  <strong>Patterns</strong> — preferred A/B/C per area + frequent-route learning
                </li>
              </ul>
              <p className="about-sheet__p">Plus toggles live in Settings below.</p>
            </details>
          )}

          <DotCoveragePanel />

          {/* DOT data layers — Plus; both default on */}
          <div className="about-sheet__settings-card">
            <label className="about-sheet__setting">
              <input
                type="checkbox"
                checked={settings.dotEventsEnabled}
                onChange={(e) => onSettings({ ...settings, dotEventsEnabled: e.target.checked })}
              />
              <span>
                <strong>Road construction &amp; incidents</strong> — state DOT work zones,
                closures, and incidents on your route
              </span>
            </label>
            <label className="about-sheet__setting">
              <input
                type="checkbox"
                checked={settings.winterConditionsEnabled}
                onChange={(e) => onSettings({ ...settings, winterConditionsEnabled: e.target.checked })}
              />
              <span>
                <strong>Winter road conditions</strong> — ice, snow, and treated-road reports
              </span>
            </label>
          </div>

          <details className="about-sheet__panel about-sheet__details">
            <summary>Voice</summary>
            <fieldset className="about-sheet__voice-levels">
              <legend className="about-sheet__p about-sheet__p--tight">Pick one.</legend>
              {(
                [
                  ["off", "No voice", "Buttons only. Nothing speaks the turns."],
                  ["basic", "Basic voice", "The computer voice already on the phone. Next turn, and Stormy's short lines."],
                  ["enhanced", "Downloaded voice", "Speaks with the voice you select on the iPhone. A Siri voice cannot be used."],
                ] as const
              ).map(([id, title, detail]) => (
                <label key={id} className="about-sheet__setting about-sheet__settings-card">
                  <input
                    type="radio"
                    name="stormpath-voice-level"
                    checked={settings.voiceLevel === id}
                    onChange={() => onSettings({ ...settings, voiceLevel: id })}
                  />
                  <span>
                    <strong>{title}</strong> — {detail}
                  </span>
                </label>
              ))}
            </fieldset>

            <label className="about-sheet__setting about-sheet__settings-card">
              <span>
                <strong>Spoken language</strong>
                <select
                  value={settings.guidanceLanguage}
                  onChange={(e) =>
                    onSettings({
                      ...settings,
                      guidanceLanguage: (e.target.value === "en" ? "en" : "system") as GuidanceLanguagePref,
                    })
                  }
                  style={{ display: "block", marginTop: 8, maxWidth: "100%" }}
                >
                  <option value="system">Phone language</option>
                  <option value="en">English</option>
                </select>
                Turn-by-turn, place search, and weather phrases follow this. The buttons stay in English.
                Choose English here if the phone is in another language and you want the voice in English.
                The change applies the next time you plan a route.
              </span>
            </label>

            {settings.voiceLevel === "enhanced" ? (
              <p className="about-sheet__p about-sheet__settings-card">
                <strong>Download a voice.</strong> {STORMY_VOICE_HINT}
              </p>
            ) : null}

            <div className="about-sheet__p about-sheet__settings-card">
              <strong>Commands that work.</strong>
              <p className="about-sheet__p about-sheet__p--tight">
                Basic voice and Downloaded voice need these words. She speaks the next turn. She does not read the
                weather or the road. One place at a time. Say “Take me to” and the place, then “Go.”
              </p>
              <ul className="about-sheet__bullets">
                {STORMY_COMMANDS.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </details>

          <details className="about-sheet__panel about-sheet__panel--settings about-sheet__details">
            <summary>Settings</summary>
            <div className="about-sheet__settings">
              {/* 1. Radar + display options */}
              <div
                className={`about-sheet__settings-card${settings.radarEnabled ? "" : " about-sheet__settings-card--muted"}`}
              >
                <label className="about-sheet__setting">
                  <input
                    type="checkbox"
                    checked={settings.radarEnabled}
                    onChange={(e) => onSettings({ ...settings, radarEnabled: e.target.checked })}
                  />
                  <span>
                    <strong>Radar</strong> — enable the Rad button (US: Tomorrow.io, elsewhere: RainViewer)
                  </span>
                </label>
                <fieldset
                  className={`about-sheet__home-framing about-sheet__home-framing--nested${settings.radarEnabled ? "" : " disabled"}`}
                >
                  <legend className="about-sheet__home-framing-legend">Radar display</legend>
                  <p className="about-sheet__p about-sheet__p--tight">
                    Choose how precipitation shows on the map when radar is on.
                  </p>
                  <label className="about-sheet__home-framing-option">
                    <input
                      type="radio"
                      name="radar-display-mode"
                      disabled={!settings.radarEnabled}
                      checked={settings.radarDisplayMode === "motion"}
                      onChange={() => onSettings({ ...settings, radarDisplayMode: "motion" })}
                    />
                    <span>
                      <strong>Motion loop</strong> — crossfade through recent radar frames.
                    </span>
                  </label>
                  <label className="about-sheet__home-framing-option">
                    <input
                      type="radio"
                      name="radar-display-mode"
                      disabled={!settings.radarEnabled}
                      checked={settings.radarDisplayMode === "still_arrows"}
                      onChange={() => onSettings({ ...settings, radarDisplayMode: "still_arrows" })}
                    />
                    <span>
                      <strong>Latest frame</strong> — single current mosaic (lighter on data).
                    </span>
                  </label>
                </fieldset>
              </div>

              {/* 2. Map follow */}
              <fieldset className="about-sheet__settings-card about-sheet__home-framing">
                <legend className="about-sheet__home-framing-legend">Map follow (no active trip)</legend>
                <p className="about-sheet__p about-sheet__p--tight">
                  Before you set a destination, choose whether the map stays locked on your GPS puck or
                  lets you pan and zoom freely without the camera snapping back.
                </p>
                <label className="about-sheet__home-framing-option">
                  <input
                    type="radio"
                    name="home-puck-follow"
                    checked={homePuckFollow === "follow"}
                    onChange={() => onHomePuckFollowChange("follow")}
                  />
                  <span>
                    <strong>Keep puck centered</strong> — while you drive, the map moves under you and your
                    location stays in the middle (tap <strong>My location</strong> anytime to re-center after
                    panning).
                  </span>
                </label>
                <label className="about-sheet__home-framing-option">
                  <input
                    type="radio"
                    name="home-puck-follow"
                    checked={homePuckFollow === "explore"}
                    onChange={() => onHomePuckFollowChange("explore")}
                  />
                  <span>
                    <strong>Explore the map</strong> — pan and zoom anywhere; your puck moves on the map but
                    won&apos;t pull the camera back until you tap <strong>My location</strong>.
                  </span>
                </label>
              </fieldset>

              {/* 3. Side view */}
              <div
                className="about-sheet__settings-card about-sheet__tier-preview"
                role="group"
                aria-label="Side view handedness"
              >
                <p className="about-sheet__tier-preview-label">Side view (landscape) — dominant hand</p>
                <div className="about-sheet__tier-preview-btns">
                  <button
                    type="button"
                    className={`about-sheet__tier-preview-btn${settings.landscapeSideHand === "left" ? " about-sheet__tier-preview-btn--active" : ""}`}
                    onClick={() => onSettings({ ...settings, landscapeSideHand: "left" })}
                  >
                    Left
                  </button>
                  <button
                    type="button"
                    className={`about-sheet__tier-preview-btn${settings.landscapeSideHand === "right" ? " about-sheet__tier-preview-btn--active" : ""}`}
                    onClick={() => onSettings({ ...settings, landscapeSideHand: "right" })}
                  >
                    Right
                  </button>
                </div>
                <p className="about-sheet__tier-preview-hint">
                  Only applies in landscape. Portrait stays the same — use this when you mount the phone on your other
                  side.
                </p>
              </div>

              <div className="about-sheet__settings-card about-sheet__tier-preview" role="group" aria-label="Puck color">
                <p className="about-sheet__tier-preview-label">Puck color</p>
                <div className="about-sheet__puck-colors">
                  {PUCK_COLORS.map((color) => {
                    const active = settings.puckColor === color.id;
                    return (
                      <button
                        key={color.id}
                        type="button"
                        className={`about-sheet__puck-color${active ? " about-sheet__puck-color--active" : ""}`}
                        aria-pressed={active}
                        onClick={() => onSettings({ ...settings, puckColor: color.id })}
                      >
                        <span
                          className="about-sheet__puck-swatch"
                          style={{ background: color.fill, borderColor: color.stroke }}
                        />
                        {color.label}
                      </button>
                    );
                  })}
                </div>
                <p className="about-sheet__tier-preview-hint">
                  The route line stays blue. Orange, gold, or white is easier to pick out on it.
                </p>
              </div>

              {/* Vehicle size — RV/truck routing around posted height/width/weight limits */}
              <div
                className="about-sheet__settings-card about-sheet__tier-preview"
                role="group"
                aria-label="Vehicle size"
              >
                <p className="about-sheet__tier-preview-label">Vehicle size</p>
                <div className="about-sheet__tier-preview-btns">
                  <button
                    type="button"
                    className={`about-sheet__tier-preview-btn${settings.vehicleMode === "car" ? " about-sheet__tier-preview-btn--active" : ""}`}
                    onClick={() => onSettings({ ...settings, vehicleMode: "car" })}
                  >
                    Car
                  </button>
                  <button
                    type="button"
                    className={`about-sheet__tier-preview-btn${settings.vehicleMode === "large" ? " about-sheet__tier-preview-btn--active" : ""}`}
                    onClick={() => onSettings({ ...settings, vehicleMode: "large" })}
                  >
                    RV or truck
                  </button>
                </div>
                {settings.vehicleMode === "large" ? (
                  <>
                    <div
                      style={{
                        display: "flex",
                        gap: 12,
                        flexWrap: "wrap",
                        marginTop: 10,
                        alignItems: "flex-end",
                      }}
                    >
                      <label className="about-sheet__p about-sheet__p--tight">
                        Height (ft)
                        <input
                          key={`veh-h-${settings.vehicleHeightFt}`}
                          type="number"
                          inputMode="decimal"
                          min={4}
                          max={20}
                          step={0.5}
                          defaultValue={settings.vehicleHeightFt}
                          onBlur={(e) =>
                            commitVehicleDim("vehicleHeightFt", e.target.value, settings.vehicleHeightFt, e.target)
                          }
                          style={{ display: "block", marginTop: 4, width: "6em" }}
                        />
                      </label>
                      <label className="about-sheet__p about-sheet__p--tight">
                        Width (ft)
                        <input
                          key={`veh-w-${settings.vehicleWidthFt}`}
                          type="number"
                          inputMode="decimal"
                          min={4}
                          max={12}
                          step={0.5}
                          defaultValue={settings.vehicleWidthFt}
                          onBlur={(e) =>
                            commitVehicleDim("vehicleWidthFt", e.target.value, settings.vehicleWidthFt, e.target)
                          }
                          style={{ display: "block", marginTop: 4, width: "6em" }}
                        />
                      </label>
                      <label className="about-sheet__p about-sheet__p--tight">
                        Weight (lb)
                        <input
                          key={`veh-lb-${settings.vehicleWeightLb}`}
                          type="number"
                          inputMode="numeric"
                          min={500}
                          max={150000}
                          step={500}
                          defaultValue={settings.vehicleWeightLb}
                          onBlur={(e) =>
                            commitVehicleDim("vehicleWeightLb", e.target.value, settings.vehicleWeightLb, e.target)
                          }
                          style={{ display: "block", marginTop: 4, width: "7em" }}
                        />
                      </label>
                    </div>
                    <div className="about-sheet__tier-preview-btns" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="about-sheet__tier-preview-btn"
                        onClick={() =>
                          onSettings({
                            ...settings,
                            vehicleHeightFt: RV_VEHICLE_DIMS.heightFt,
                            vehicleWidthFt: RV_VEHICLE_DIMS.widthFt,
                            vehicleWeightLb: RV_VEHICLE_DIMS.weightLb,
                          })
                        }
                      >
                        RV defaults
                      </button>
                      <button
                        type="button"
                        className="about-sheet__tier-preview-btn"
                        onClick={() =>
                          onSettings({
                            ...settings,
                            vehicleHeightFt: TRUCK_VEHICLE_DIMS.heightFt,
                            vehicleWidthFt: TRUCK_VEHICLE_DIMS.widthFt,
                            vehicleWeightLb: TRUCK_VEHICLE_DIMS.weightLb,
                          })
                        }
                      >
                        Truck defaults
                      </button>
                    </div>
                    <p className="about-sheet__tier-preview-hint">
                      Routes avoid roads with posted height, width, or weight limits where the map data
                      covers them — coverage varies by region. Hazmat, axle-weight, and trailer-length
                      rules are not covered. Applies the next time you plan a route.
                    </p>
                  </>
                ) : (
                  <p className="about-sheet__tier-preview-hint">
                    Driving an RV, bus, or truck? Choose &quot;RV or truck&quot; so routes avoid roads
                    with posted size and weight limits.
                  </p>
                )}
              </div>

              {/* 4. Checkbox toggles */}
              <label className={`about-sheet__setting about-sheet__settings-card${plus ? "" : " disabled"}`}>
                <input
                  type="checkbox"
                  checked={settings.stormEnabled}
                  disabled={!plus}
                  onChange={(e) => onSettings({ ...settings, stormEnabled: e.target.checked })}
                />
                <span>
                  {plus ? (
                    <>
                      <strong>NWS weather alerts</strong> — fetch warnings, map polygons, and route advisories
                    </>
                  ) : (
                    <>
                      <strong>Status strip</strong> — tips and offers on Basic. Local forecast, NWS hazards, and map
                      polygons are <em>Plus</em> only.
                    </>
                  )}
                </span>
              </label>

              <label className={`about-sheet__setting about-sheet__settings-card${plus ? "" : " disabled"}`}>
                <input
                  type="checkbox"
                  checked={settings.trafficEnabled}
                  disabled={!plus}
                  onChange={(e) => onSettings({ ...settings, trafficEnabled: e.target.checked })}
                />
                <span>
                  <strong>Road impacts &amp; traffic</strong> — Mapbox traffic along routes, slowdowns, and road
                  notices {!plus ? <em>(Plus)</em> : null}
                </span>
              </label>

              <label className={`about-sheet__setting about-sheet__settings-card${plus ? "" : " disabled"}`}>
                <input
                  type="checkbox"
                  checked={settings.weatherHintsEnabled}
                  disabled={!plus}
                  onChange={(e) => onSettings({ ...settings, weatherHintsEnabled: e.target.checked })}
                />
                <span>
                  <strong>Weather hints</strong> (OpenWeather) — sample conditions along routes{" "}
                  {!plus ? <em>(Plus)</em> : null}
                </span>
              </label>

              <label className="about-sheet__setting about-sheet__settings-card">
                <input
                  type="checkbox"
                  checked={settings.dataSaverEnabled}
                  onChange={(e) => onSettings({ ...settings, dataSaverEnabled: e.target.checked })}
                />
                <span>
                  <strong>Data saver</strong> — slower NWS/traffic refresh, one route leg at a time while
                  planning, static radar (no animation), and Tomorrow.io only when the advisory or corridor
                  forecast is open. Good for long drives on cellular data. Also follows your phone&apos;s
                  &quot;use less data&quot; when set.
                </span>
              </label>

              {liveRerouteEnabled ? (
                <label className={`about-sheet__setting about-sheet__settings-card${plus ? "" : " disabled"}`}>
                  <input
                    type="checkbox"
                    checked={settings.autoRerouteEnabled}
                    disabled={!plus}
                    onChange={(e) => onSettings({ ...settings, autoRerouteEnabled: e.target.checked })}
                  />
                  <span>
                    <strong>Auto detour</strong> — when you leave your chosen route, StormPath finds a short
                    local path to rejoin ahead and follows it in drive view. Your locked route stays until you
                    rejoin or pick another detour (B/C). Tap <strong>More options</strong> for alternates.
                    {!plus ? <em> (Plus)</em> : null}
                  </span>
                </label>
              ) : null}

              {plus && activityTrail ? (
                <details className="about-sheet__details about-sheet__settings-card">
                  <summary>Activity trail</summary>
                  <div className="about-sheet__settings">
                    <label className="about-sheet__setting about-sheet__settings-card">
                      <input
                        type="checkbox"
                        checked={activityTrail.learnEnabled}
                        onChange={(e) => activityTrail.onLearnEnabledChange(e.target.checked)}
                      />
                      <span>
                        <strong>Learn where I drive</strong> — save sparse GPS dots on this device so the map and search can
                        favor your area. Turn off any time; existing dots stay until you erase them.
                      </span>
                    </label>
                    <label className="about-sheet__setting about-sheet__settings-card">
                      <input
                        type="checkbox"
                        checked={activityTrail.showOnMap}
                        onChange={(e) => activityTrail.onShowOnMapChange(e.target.checked)}
                      />
                      <span>
                        <strong>Show activity dots on map</strong> — cyan trail of where you’ve been (zoom in to see density)
                      </span>
                    </label>
                    <label
                      className={`about-sheet__setting about-sheet__settings-card${activityTrail.homePreloadAvailable ? "" : " disabled"}`}
                    >
                      <input
                        type="checkbox"
                        checked={activityTrail.homePreloadEnabled}
                        disabled={!activityTrail.homePreloadAvailable}
                        onChange={(e) => activityTrail.onHomePreloadEnabledChange(e.target.checked)}
                      />
                      <span>
                        <strong>Preload my usual area (Wi‑Fi only)</strong> — after enough trail dots, quietly
                        cache map tiles around where you usually drive so the map fills in faster on weak signal.
                        {activityTrail.homePreloadSizeLabel ? (
                          <> Estimated cache: {activityTrail.homePreloadSizeLabel}.</>
                        ) : (
                          <> Need more dots first.</>
                        )}
                      </span>
                    </label>
                    <fieldset className="about-sheet__settings-card about-sheet__home-framing">
                      <legend className="about-sheet__home-framing-legend">Home map view (no active trip)</legend>
                      <p className="about-sheet__p about-sheet__p--tight">
                        When you open StormPath or finish a trip, the map centers like{" "}
                        <strong>My location</strong> or frames your <strong>usual driving area</strong> when enough trail dots
                        exist.
                      </p>
                      <label className="about-sheet__home-framing-option">
                        <input
                          type="radio"
                          name="home-map-framing"
                          checked={activityTrail.homeMapFraming === "auto"}
                          onChange={() => activityTrail.onHomeMapFramingChange("auto")}
                        />
                        <span>
                          <strong>Auto</strong> — usual area when the trail has enough dots ({activityTrail.homeAreaAvailable ? "available now" : "not enough yet"}), otherwise My location
                        </span>
                      </label>
                      <label className="about-sheet__home-framing-option">
                        <input
                          type="radio"
                          name="home-map-framing"
                          checked={activityTrail.homeMapFraming === "my_location"}
                          onChange={() => activityTrail.onHomeMapFramingChange("my_location")}
                        />
                        <span>
                          <strong>My location</strong> — street-level on your GPS (same as the My location button)
                        </span>
                      </label>
                      <label className={`about-sheet__home-framing-option${activityTrail.homeAreaAvailable ? "" : " disabled"}`}>
                        <input
                          type="radio"
                          name="home-map-framing"
                          checked={activityTrail.homeMapFraming === "activity_area"}
                          disabled={!activityTrail.homeAreaAvailable}
                          onChange={() => activityTrail.onHomeMapFramingChange("activity_area")}
                        />
                        <span>
                          <strong>My usual area</strong> — zoom to where your trail shows you usually drive
                          {!activityTrail.homeAreaAvailable ? " (need more dots)" : null}
                        </span>
                      </label>
                    </fieldset>
                    <div className="about-sheet__settings-card">
                      <p className="about-sheet__p">
                        With this on, StormPath saves sparse GPS dots (about every minute while you move) to learn where
                        you usually drive. That helps <strong>frame the map</strong> around your area,{" "}
                        <strong>rank search suggestions</strong> nearer places you know,{" "}
                        <strong>prefer familiar alternates</strong> when A/B/C routes are built, offer{" "}
                        <strong>Your route</strong> when you repeatedly leave the main path at the same exit, and show the cyan
                        overlay below. Trip detection for “frequent routes” uses a separate path.
                      </p>
                      <details className="about-sheet__details about-sheet__details--inline">
                        <summary>How it works</summary>
                        <p className="about-sheet__p">
                          Dots accrue only with the app open; older points drop when storage is full (~22k). Frequent-route rows
                          in Saved still need similar drives at least twice.
                        </p>
                      </details>
                      <dl className="about-sheet__meta">
                        <div className="about-sheet__meta-row">
                          <dt>Dots saved</dt>
                          <dd>{activityTrail.count.toLocaleString()}</dd>
                        </div>
                        {activityTrail.spanDays != null && (
                          <div className="about-sheet__meta-row">
                            <dt>Span</dt>
                            <dd>~{activityTrail.spanDays.toFixed(0)} days</dd>
                          </div>
                        )}
                        <div className="about-sheet__meta-row">
                          <dt>Range</dt>
                          <dd>
                            {activityTrail.oldestLabel} → {activityTrail.newestLabel}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <div className="about-sheet__trail-clear">
                      {activityTrailClearStep === "idle" ? (
                        <button
                          type="button"
                          className="about-sheet__trail-clear-btn"
                          onClick={() => {
                            setActivityTrailClearAck(false);
                            setActivityTrailClearStep("confirm");
                          }}
                        >
                          Erase activity trail…
                        </button>
                      ) : (
                        <div className="about-sheet__trail-clear-panel" role="alertdialog" aria-labelledby="trail-clear-title">
                          <p id="trail-clear-title" className="about-sheet__trail-clear-title">
                            Erase all activity trail data?
                          </p>
                          <p className="about-sheet__trail-clear-text">
                            This permanently deletes every saved GPS dot on this device. You will lose home map framing,
                            search ranking for your area, familiar route suggestions, and Wi‑Fi map preload for your usual
                            territory. StormPath will behave like a fresh install until new dots accumulate.
                          </p>
                          <label className="about-sheet__trail-clear-ack">
                            <input
                              type="checkbox"
                              checked={activityTrailClearAck}
                              onChange={(e) => setActivityTrailClearAck(e.target.checked)}
                            />
                            <span>I understand this cannot be undone</span>
                          </label>
                          <div className="about-sheet__trail-clear-row">
                            <button
                              type="button"
                              className="about-sheet__trail-clear-cancel"
                              onClick={() => {
                                setActivityTrailClearStep("idle");
                                setActivityTrailClearAck(false);
                              }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="about-sheet__trail-clear-confirm-btn"
                              disabled={!activityTrailClearAck}
                              onClick={() => {
                                activityTrail.onClear();
                                setActivityTrailClearStep("idle");
                                setActivityTrailClearAck(false);
                              }}
                            >
                              Erase trail data
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </details>
              ) : null}

            </div>
          </details>

          <details className="about-sheet__panel about-sheet__details">
            <summary>Map key, tips, and privacy</summary>
            <MapKeyPanel />
            {onReplayCoachmarks && (
              <section className="about-sheet__panel about-sheet__panel--help">
                <p className="about-sheet__muted-line">
                  Forgot what a button does? Re-arm the in-app tips and they'll explain each
                  piece of UI again the first time you see it (advisory bar, view-cycle
                  button, route progress bar, and the i info button).
                </p>
                <div className="about-sheet__help-actions">
                  <button
                    type="button"
                    className="about-sheet__btn about-sheet__btn--ghost"
                    onClick={onReplayCoachmarks}
                  >
                    Show tips again
                  </button>
                </div>
              </section>
            )}
            <details className="about-sheet__panel about-sheet__panel--privacy about-sheet__details">
              <summary>Privacy, safety &amp; data</summary>
              <p className="about-sheet__p">
                <strong>Data:</strong> Map, routing, and traffic use <strong>Mapbox</strong> when configured; live radar
                uses <strong>Tomorrow.io</strong> in the US and <strong>RainViewer</strong> elsewhere; US warning shapes use <strong>NWS</strong> (api.weather.gov);
                corridor and local forecasts use <strong> Weather</strong> (Apple WeatherKit) when enabled for this build,
                with optional Tomorrow.io / OpenWeather fallbacks when those keys are present.
                {STORMY_AVAILABLE ? (
                  <>
                    {" "}
                    Stormy hears you with Apple dictation, the same kind the search keyboard uses, so a destination can
                    leave the phone for that recognition. She decides what to do on the phone. She does not send the
                    trip to a chat service.
                  </>
                ) : null}
              </p>
              <StormPathSourcesAttribution
                theme="dark"
                includeAppleWeather={env.weatherKitEnabled}
                className="about-sheet__apple-weather"
              />
              <p className="about-sheet__p">
                <strong>Forecasts in the app:</strong> tap the side progress bar for <strong>Route info</strong>{" "}
                (corridor temp/rain, route radar strip, wind gusts, NWS + traffic bands, and hazard cards). Expand the
                storm advisory bar for local weather at your GPS. Map <strong>Rad</strong> is live precipitation radar at the
                current time; colored NWS shapes follow the <strong>NWS weather alerts</strong> setting in About.
              </p>
              <p className="about-sheet__p">
                <strong>Privacy:</strong> Location is for position, routing, and conditions. The map can keep
                your GPS while the screen is locked; spoken turn prompts only play while StormPath is on
                screen. Plus frequent-route data stays on this device unless you sync later.
              </p>
              <p className="about-sheet__p">
                <strong>Safety:</strong> Follow posted signs and warnings. StormPath may be incomplete — don’t use the app
                while driving; use a passenger or pull over.
              </p>
              <p className="about-sheet__p">
                <a
                  href={env.privacyPolicyUrl || "/privacy.html"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Privacy Policy
                </a>
                {" · "}
                <a
                  href={env.termsUrl || "/terms.html"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Terms of Use (EULA)
                </a>
                {" · "}
                {env.supportUrl ? (
                  <a href={env.supportUrl} target="_blank" rel="noreferrer">
                    Support
                  </a>
                ) : env.supportEmail ? (
                  <a href={`mailto:${env.supportEmail}`}>Email support</a>
                ) : (
                  <>Support not set</>
                )}
              </p>
            </details>
          </details>

          <details className="about-sheet__panel about-sheet__details">
            <summary>When data looks wrong</summary>
            <p className="about-sheet__p">
              StormPath stitches together your phone, your network, and several live data providers. If one link is
              weak, the rest of the app can still work — so a blank radar layer does not always mean routing failed, and
              a working map does not guarantee every forecast loaded.
            </p>
            <p className="about-sheet__p">
              <strong>Usually not the app alone:</strong>
            </p>
            <ul className="about-sheet__bullets">
              <li>
                <strong>No or poor connection</strong> — map tiles, radar, alerts, traffic, and forecasts need cellular
                or Wi‑Fi. Offline mode keeps your last route; live layers pause until you reconnect.
              </li>
              <li>
                <strong>Provider delay or outage</strong> — Mapbox, NWS, RainViewer, OpenWeather, or Tomorrow.io can be
                slow, rate-limited, or down. We show a short note in the advisory bar when we know which feed failed.
              </li>
              <li>
                <strong>Phone / GPS</strong> — location permission, low power mode, or weak GPS can delay the puck,
                reroute, or “at your location” forecasts.
              </li>
              <li>
                <strong>Your settings</strong> — Radar, NWS, and road/traffic can be off in About.{" "}
                <strong>Drive</strong> view hides the radar overlay by design.
              </li>
              <li>
                <strong>Region or build</strong> — NWS polygons are US-focused. Some builds ship without every API key;
                Support diagnostics shows which providers are on for this install.
              </li>
            </ul>
            <p className="about-sheet__p">
              <strong>What to try:</strong> reconnect, wait a minute and open the advisory bar again, confirm toggles
              and <strong>Rad</strong> in Route/Map view, then copy <strong>Support diagnostics</strong> below if you
              email us — that shows online status and which providers this build has, not your personal data.
            </p>
          </details>

          {onOpenTools ? (
            <button type="button" className="about-sheet__panel tools-entry" onClick={onOpenTools}>
              <div className="tools-entry__body">
                <div className="tools-entry__title">StormPath Tools</div>
                <div className="tools-entry__sub">Share ETA, trip utilities, and extras.</div>
              </div>
              <div className="tools-entry__chev" aria-hidden>
                ›
              </div>
            </button>
          ) : null}
          <details className="about-sheet__panel about-sheet__panel--support about-sheet__details">
            <summary>Support diagnostics</summary>
            <p className="about-sheet__p">
              Send bug reports, suggestions, feature requests, or general feedback. Include diagnostics (no personal
              info — version, toggles, and which data providers are configured) so we can tell an app bug from a network
              or provider issue faster.
            </p>
            <label className="about-sheet__setting about-sheet__setting--stack">
              <span>
                <strong>Your message</strong> (problem report, suggestion/request, or how StormPath is doing)
              </span>
              <textarea
                className="about-sheet__support-note"
                value={supportNote}
                onChange={(e) => setSupportNote(e.target.value)}
                rows={4}
                placeholder="Example: Route rerouted into a closed road near downtown around 6:40 PM; also requesting avoid unpaved roads."
              />
            </label>
            <div className="about-sheet__upgrade-actions">
              <button
                type="button"
                className="about-sheet__upgrade-link about-sheet__btn"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(diagnosticsText);
                    setDiagnosticsCopied(true);
                  } catch {
                    window.prompt("Copy diagnostics", diagnosticsText);
                    setDiagnosticsCopied(false);
                  }
                }}
              >
                Copy diagnostics
              </button>
              <button
                type="button"
                className="about-sheet__upgrade-link about-sheet__btn"
                disabled={!supportEmail}
                title={supportEmail ? `Email ${supportEmail}` : "Support email not configured"}
                onClick={() => {
                  if (!supportEmail) return;
                  const subject = encodeURIComponent(`StormPath support (${versionLabel})`);
                  const body = encodeURIComponent(
                    `${supportNote.trim() ? `Message:\n${supportNote.trim()}\n\n` : ""}Diagnostics:\n${diagnosticsText}`
                  );
                  window.location.href = `mailto:${supportEmail}?subject=${subject}&body=${body}`;
                }}
              >
                Email feedback with diagnostics
              </button>
            </div>
            {diagnosticsCopied ? (
              <p className="about-sheet__p" role="status">
                Diagnostics copied.
              </p>
            ) : null}
            <p className="about-sheet__p">
              {supportEmail ? (
                <>
                  Sends to <strong>{supportEmail}</strong> through your default email app.
                </>
              ) : (
                <>Support email not configured for this build.</>
              )}
            </p>
            <p className="about-sheet__p" style={{ marginTop: 12 }}>
              <strong>Saved drive dumps{driveDumps.length ? ` (${driveDumps.length})` : ""}</strong>
            </p>            <p className="about-sheet__p">
              Each drive's diagnostics save automatically and survive app restarts — kept for about 48
              hours. Copy a dump and paste it to support when something feels off on the road.
            </p>
            {driveDumps.length === 0 ? (
              <p className="about-sheet__p about-sheet__p--tight">
                No dumps yet — they appear after your first drive.
              </p>
            ) : (
              <ul className="about-sheet__dump-list">
                {driveDumps.map((d) => (
                  <li key={d.tripId} className="about-sheet__dump-row">
                    <div className="about-sheet__dump-meta">
                      <strong>{dumpDateLabel(d.savedAtMs)}</strong>
                      {d.ageLabel ? <span className="about-sheet__dump-age">{d.ageLabel}</span> : null}
                    </div>
                    <p className="about-sheet__dump-summary">{d.summary}</p>
                    <button
                      type="button"
                      className="about-sheet__upgrade-link about-sheet__btn about-sheet__dump-copy"
                      onClick={async () => {
                        const text = dumpEntryText(d, versionLabel);
                        try {
                          await navigator.clipboard.writeText(text);
                          setDumpCopiedId(d.tripId);
                        } catch {
                          window.prompt("Copy drive dump", text);
                        }
                      }}
                    >
                      {dumpCopiedId === d.tripId ? "Copied" : "Copy"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {driveDumps.length > 0 ? (
              <div className="about-sheet__upgrade-actions">
                <button
                  type="button"
                  className="about-sheet__upgrade-link about-sheet__btn"
                  onClick={async () => {
                    const text = driveDumps.map((d) => dumpEntryText(d, versionLabel)).join("\n\n---\n\n");
                    try {
                      await navigator.clipboard.writeText(text);
                      setDumpCopiedId(-1);
                    } catch {
                      window.prompt("Copy drive dumps", text);
                    }
                  }}
                >
                  {dumpCopiedId === -1 ? "Copied all" : "Copy all dumps"}
                </button>
                <button
                  type="button"
                  className="about-sheet__upgrade-link about-sheet__btn"
                  onClick={() => {
                    clearDriveDumps();
                    setDriveDumps([]);
                  }}
                >
                  Clear
                </button>
              </div>
            ) : null}

          </details>

        </div>

        <div className="about-sheet__actions">
          <button type="button" className="name-sheet-btn name-sheet-btn--primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </>
  );
}

