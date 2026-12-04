import carSessionSwift from "../../../plugins/stormpath-car-session/ios/Sources/StormpathCarSessionPlugin/StormpathCarSessionPlugin.swift?raw";
import carPlaySwift from "../../../plugins/stormpath-mapbox-navigation/ios/Sources/StormpathMapboxNavigationPlugin/StormPathCarPlay.swift?raw";
import navPluginSwift from "../../../plugins/stormpath-mapbox-navigation/ios/Sources/StormpathMapboxNavigationPlugin/StormpathMapboxNavigationPlugin.swift?raw";
import { beforeEach, describe, expect, it, vi } from "vitest";

const bridge = vi.hoisted(() => ({
  native: false,
  publish: vi.fn().mockResolvedValue({ ok: true }),
  clear: vi.fn(),
  carPlayConnected: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => bridge.native } }));
vi.mock("@stormpath/car-session", () => ({ StormpathCarSession: {
  publish: bridge.publish,
  clear: bridge.clear,
  carPlayConnected: bridge.carPlayConnected,
} }));
vi.mock("@stormpath/mapbox-navigation", () => ({
  StormpathMapboxNavigation: {
    detachCarPlayGuidance: vi.fn().mockResolvedValue({ detached: false }),
    attachCarPlayGuidance: vi.fn().mockResolvedValue({ attached: false }),
  },
}));

import { buildCarConditions, carPlayConnected, publishCarSession } from "../carSessionPublish";
import type { TimelineItem } from "../../nav/routeAheadSync";

const hazard: TimelineItem = {
  id: "road-1", track: "road", label: "Road closure", severity: "avoid",
  startMeters: 5000, endMeters: 6000, crossesRoute: true,
  detailLine: "Right lane closed",
};
const base = {
  items: [hazard], userAlongMeters: 1000, totalMeters: 10000,
  driveEtaMinutes: 20, outlook: [], localForecast: null, nowcast: null,
  online: true, isPlus: true,
};

beforeEach(() => {
  bridge.native = false;
  vi.clearAllMocks();
});

describe("CarPlay conditions snapshot", () => {
  it("keeps only route-crossing hazards so the car popup matches the phone", () => {
    const sections = buildCarConditions({ ...base, items: [hazard, {
      ...hazard, id: "nws-1", track: "nws", label: "Flood warning", crossesRoute: false,
      etaStale: true,
    }] });
    const rows = sections.find((s) => s.title === "Route hazards")!.items;
    /* "Nearby — not crossing" items are context, not route hazards: the car
     * popup must not fire for them (build 562 false-positive report). */
    expect(rows).toHaveLength(1);
    expect(rows[0]!.detail).toContain("Right lane closed");
  });

  it("drops passed and expired hazards without claiming the road is clear", () => {
    const sections = buildCarConditions({ ...base, items: [
      { ...hazard, endMeters: 900 },
      { ...hazard, expiresIso: "2000-01-01T00:00:00Z" },
    ] });
    expect(sections[0]!.items[0]!.detail).toContain("not proof of a clear road");
  });

  it("labels offline information and withholds Plus-only forecast data", () => {
    const sections = buildCarConditions({ ...base, online: false, isPlus: false });
    expect(sections[0]!.items[0]!.detail).toContain("Offline");
    expect(sections.find((s) => s.title === "Route forecast")!.items[0]!.detail).toContain("Plus");
  });

  it("formats local probabilities as percentages and excludes old local snapshots", () => {
    const localForecast = {
      fetchedAt: Date.now(), lat: 38, lng: -90, provider: "tomorrowIo" as const,
      hours: [{ timeIso: new Date(Date.now() + 3600_000).toISOString(), offsetHours: 1,
        tempF: 60, precipIntensityMmh: 2, precipProbability: 0.8, windMph: 12, conditions: "Rain" }],
    };
    const sections = buildCarConditions({ ...base, localForecast });
    expect(sections[2]!.items[0]!.detail).toContain("Precipitation 80%");
    const stale = buildCarConditions({ ...base, localForecast: { ...localForecast, fetchedAt: Date.now() - 3 * 3600_000 } });
    expect(stale[2]!.items[0]!.title).toBe("Forecast unavailable");
  });

  it("preserves forecast temperatures, precipitation, and winds without graph UI", () => {
    const sections = buildCarConditions({ ...base, outlook: [{
      key: "end", shortLabel: "End", fraction: 1, tempF: 61,
      conditions: "Rain", precipPct: 80, precipHint: 0.8, etaLabel: "20 min", windGustMph: 25, icon: "",
    }] });
    const row = sections.find((s) => s.title === "Route forecast")!.items[0]!;
    expect(row.detail).toContain("61°F");
    expect(row.detail).toContain("80%");
    expect(row.detail).toContain("25 mph");
  });

  it("survives missing severity, label, outlook, and hours (CarPlay GO companion path)", () => {
    const broken = { ...hazard } as Record<string, unknown>;
    delete broken.severity;
    delete broken.label;
    const sections = buildCarConditions({
      ...base,
      items: [broken as unknown as TimelineItem],
      outlook: null as unknown as [],
      localForecast: {
        fetchedAt: Date.now(),
        lat: 38,
        lng: -90,
        provider: "tomorrowIo" as const,
        hours: undefined as unknown as [],
      },
    });
    const row = sections.find((s) => s.title === "Route hazards")!.items[0]!;
    expect(row.title).toMatch(/^INFO · Hazard$/i);
    expect(sections.find((s) => s.title === "Route forecast")!.items[0]!.title).toBe(
      "Forecast unavailable"
    );
  });
});

describe("CarPlay native bridge", () => {
  it("does nothing on web", async () => {
    await publishCarSession({ navigating: true });
    expect(bridge.publish).not.toHaveBeenCalled();
  });

  it("publishes conditions and map configuration without starting navigation", async () => {
    bridge.native = true;
    const conditions = buildCarConditions(base);
    await publishCarSession({ navigating: false, destinationLabel: "Old trip",
      advisoryLine: "Old advisory", maneuverLine: "Old turn", conditions,
      radarTileBase: "https://stormpath2.netlify.app/.netlify/functions/rainviewer-tile", puckColor: "orange" });
    expect(bridge.clear).not.toHaveBeenCalled();
    expect(bridge.publish).toHaveBeenCalledWith(expect.objectContaining({
      navigating: false, destinationLabel: "", advisoryLine: "", maneuverLine: "",
      conditionsJson: JSON.stringify(conditions), puckColor: "orange",
      radarTileBase: "https://stormpath2.netlify.app/.netlify/functions/rainviewer-tile",
    }));
  });

  it("keeps the bridge optional when native publication fails", async () => {
    bridge.native = true;
    bridge.publish.mockRejectedValueOnce(new Error("Unavailable"));
    await expect(publishCarSession({ navigating: true })).resolves.toBeUndefined();
  });

  it("preserves native CarPlay presence diagnostics for support copies", async () => {
    bridge.native = true;
    bridge.carPlayConnected.mockResolvedValueOnce({
      connected: true,
      detached: false,
      flagged: true,
      sceneStates: "CPTemplateApplicationSceneSessionRoleApplication:ForegroundActive",
    });
    await expect(carPlayConnected()).resolves.toEqual({
      connected: true,
      detached: false,
      flagged: true,
      sceneStates: "CPTemplateApplicationSceneSessionRoleApplication:ForegroundActive",
    });
  });

  it("uses the delegate-written CarPlay flag without resurrecting stale scene objects", () => {
    expect(carSessionSwift).toContain('"connected": flagged');
    expect(carSessionSwift).not.toContain("flagged || sceneAlive");
    expect(carSessionSwift).not.toContain("CPTemplateApplicationScene");
  });

  it("clears the native CarPlay flag from the universal scene-disconnect callback too", () => {
    expect(carPlaySwift).toContain("public func sceneDidDisconnect(_ scene: UIScene)");
    expect(carPlaySwift).toContain('UserDefaults.standard.set(false, forKey: "stormpath.car.sceneConnected")');
  });

  it("keeps Unplug usable as an escape hatch when ghost presence has no live native session", () => {
    expect(navPluginSwift).toContain('UserDefaults.standard.set(true, forKey: "stormpath.car.navDetached")');
    expect(navPluginSwift).toContain('"forced": true');
  });

  it("car displays the corridor Core navigates — approved or vetoed (4.22.1 semantics)", () => {
    /* Candidates are staged, then drawn on commit AND on reject — the car
     * mirrors Core's truth; the phone veto owns only the phone's line. A
     * blank car screen while voice routes is the worse failure (build 663). */
    expect(navPluginSwift).toContain("pendingNavRoutes = navigationRoutes");
    expect(navPluginSwift).toContain("pendingNavRoutes = routes");
    expect(navPluginSwift).toContain("commitGuidanceRoute");
    expect(carPlaySwift).toContain("applyGuidanceRoutes");
    expect(navPluginSwift).not.toContain("StormPathCarPlay.shared.routesChanged(routes)");
    expect(navPluginSwift).toContain('call.resolve(["rejected": true, "displayed": routes != nil])');
    expect(navPluginSwift).toContain('"durationRemainingSec": progress.durationRemaining');
  });
});
