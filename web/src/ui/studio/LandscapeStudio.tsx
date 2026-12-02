import { useMemo, useState } from "react";

/**
 * Landscape layout studio — a dev/review harness activated with ?studio=landscape.
 * Never shown to real users; main.tsx renders it INSTEAD of the app.
 *
 * Why: phone-landscape layout bugs are nearly impossible to review on a PC —
 * the breakage lives inside media queries keyed to short, wide viewports.
 * The studio embeds the real app in an iframe at exact device dimensions, so
 * the app's own media queries fire truthfully and every interaction (plan a
 * route, hit Go, flip views) behaves as it would on the phone.
 *
 * Bill's report (Dec 1): landscape Drive/VR views fine, but in map/route view
 * the right-side control stack overflows and pushes the bottom info off-screen,
 * making the view-cycle buttons unreachable.
 */

type DevicePreset = {
  id: string;
  label: string;
  width: number;
  height: number;
};

const DEVICES: DevicePreset[] = [
  { id: "iphone-se", label: "iPhone SE (667×375)", width: 667, height: 375 },
  { id: "iphone-std", label: "iPhone standard (844×390)", width: 844, height: 390 },
  { id: "iphone-max", label: "iPhone Max (926×428)", width: 926, height: 428 },
  { id: "ipad", label: "iPad (1024×768)", width: 1024, height: 768 },
];

export function landscapeStudioActive(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("studio") === "landscape";
}

/* Coachmark one-shot tips and first-run modals share localStorage with the
 * frame (same origin), so the studio pre-dismisses them all before the frame
 * boots — otherwise every studio session opens buried under "Got it" cards
 * that a real phone user dismissed months ago. */
const COACHMARK_IDS = [
  "advisory-bar",
  "info-button",
  "view-cycle",
  "add-a-stop",
  "progress-rail-v2",
  "progress-rail",
  "route-info-panel",
];

function preDismissCoachmarks(): void {
  try {
    for (const id of COACHMARK_IDS) {
      window.localStorage.setItem(`stormpath:coachmark:${id}:v1`, "done");
    }
  } catch {
    /* storage unavailable — frame will show tips, harmless */
  }
}

/* Same-origin frame → the studio can inspect the app's DOM directly. The
 * probe answers the only question that matters for overflow bugs: the shell
 * is N pixels too big, and THESE are the elements sticking out. */
function probeOverflow(frameEl: HTMLIFrameElement | null): string {
  const doc = frameEl?.contentDocument;
  if (!doc) return "frame not ready";
  const vw = frameEl!.clientWidth;
  const vh = frameEl!.clientHeight;
  const root = doc.documentElement;
  const lines: string[] = [
    `viewport ${vw}×${vh} — document scrolls to ${root.scrollWidth}×${root.scrollHeight}` +
      ` (overflow x${Math.max(0, root.scrollWidth - vw)} y${Math.max(0, root.scrollHeight - vh)})`,
  ];
  const offenders: { cls: string; over: number; rect: string }[] = [];
  doc.querySelectorAll("body *").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const overRight = r.right - vw;
    const overBottom = r.bottom - vh;
    if (overRight > 1 || overBottom > 1) {
      const cls = (el.className?.toString() ?? el.tagName).split(" ").slice(0, 2).join(".");
      offenders.push({
        cls,
        over: Math.max(overRight, overBottom),
        rect: `${Math.round(r.width)}×${Math.round(r.height)} @${Math.round(r.left)},${Math.round(r.top)}` +
          ` right+${Math.round(overRight)} bottom+${Math.round(overBottom)}`,
      });
    }
  });
  offenders.sort((a, b) => b.over - a.over);
  const seen = new Set<string>();
  for (const o of offenders.slice(0, 12)) {
    if (seen.has(o.cls)) continue;
    seen.add(o.cls);
    lines.push(`${o.cls}: ${o.rect}`);
  }
  /* Space budget: every vertical piece of the right-side panel column, in
   * order — the overflow verdict needs the full expense report, not just the
   * elements sticking out. */
  const stack = doc.querySelector(".map-stage.map-bleed > .nav-bottom-stack")
    ?? doc.querySelector(".nav-bottom-stack");
  if (stack) {
    lines.push("— panel column budget (top→bottom) —");
    const walk = (el: Element, depth: number) => {
      const r = el.getBoundingClientRect();
      if (r.height < 2) return;
      const cls = (el.className?.toString() ?? el.tagName).split(" ")[0];
      lines.push(
        `${"  ".repeat(depth)}${cls}: h${Math.round(r.height)} top${Math.round(r.top)} bottom${Math.round(r.bottom)}`
      );
      if (depth < 2) Array.from(el.children).forEach((c) => walk(c, depth + 1));
    };
    Array.from(stack.children).forEach((c) => walk(c, 0));
  }
  return lines.join("\n");
}

export function LandscapeStudio() {
  const [deviceId, setDeviceId] = useState("iphone-std");
  const [portrait, setPortrait] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const [probe, setProbe] = useState("");
  const frameRef = useMemo(() => ({ current: null as HTMLIFrameElement | null }), []);

  /* Runs once before the first frame mount and again on every manual reload. */
  useMemo(preDismissCoachmarks, [frameKey]);

  const device = DEVICES.find((d) => d.id === deviceId) ?? DEVICES[1]!;
  const width = portrait ? device.height : device.width;
  const height = portrait ? device.width : device.height;

  /* The frame loads the real app with no studio param — a clean instance
   * whose media queries respond to the frame's exact dimensions. */
  const frameSrc = useMemo(
    () => `${window.location.origin}${window.location.pathname}`,
    []
  );

  return (
    <div className="landscape-studio">
      <div className="landscape-studio__bar">
        <strong>Landscape studio</strong>
        <label>
          Device{" "}
          <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
            {DEVICES.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setPortrait((p) => !p)}>
          {portrait ? "Rotate to landscape" : "Rotate to portrait"}
        </button>
        <button type="button" onClick={() => setFrameKey((k) => k + 1)}>
          Reload frame
        </button>
        <button type="button" onClick={() => setProbe(probeOverflow(frameRef.current))}>
          Measure overflow
        </button>
        {probe && (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(probe);
            }}
          >
            Copy report
          </button>
        )}
        <span className="landscape-studio__dims">
          {width}×{height} css px — click inside and use it like the phone: search, plan, Go, flip views
        </span>
      </div>
      <div className="landscape-studio__stage">
        <div
          className="landscape-studio__frame"
          style={{ width, height }}
        >
          <iframe
            key={frameKey}
            ref={(el) => {
              frameRef.current = el;
            }}
            title="StormPath device frame"
            src={frameSrc}
            allow="geolocation"
            style={{ width, height, border: 0 }}
          />
        </div>
        {probe && (
          <pre className="landscape-studio__probe">{probe}</pre>
        )}
      </div>
    </div>
  );
}
