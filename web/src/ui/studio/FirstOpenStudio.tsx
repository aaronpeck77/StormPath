import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import {
  FIRST_LAUNCH_COACHMARK_STEPS,
  type CoachmarkAnchor,
} from "../coachmarks/firstLaunchSteps";
import {
  placeCoachmarkCard,
  COACHMARK_CARD_WIDTH,
  type CoachmarkPosition,
} from "../Coachmarks";

/**
 * First-open studio — a dev/review harness for the opening sequence, activated
 * with ?studio=firstopen in the URL. Never shown to real users.
 *
 * Why: the first-open experience is contextual coachmarks glued to live UI, which
 * makes it nearly impossible to review as a sequence — Bill only sees it once per
 * fresh install, mid-exploration. The studio lists every frame in order, renders
 * each one live-anchored in the real app behind it, and allows editing copy,
 * anchor side, and order inline. "Copy spec" produces JSON that gets baked back
 * into firstLaunchSteps.ts by whoever applies the changes — the studio itself
 * never writes to the real step definitions.
 */

type EditableStep = {
  id: string;
  targetSelector: string;
  preferredAnchor: CoachmarkAnchor;
  title: string;
  body: string;
};

const ANCHORS: CoachmarkAnchor[] = ["auto", "above", "below", "left", "right"];

function targetVisible(selector: string): boolean {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width >= 12 && r.height >= 12 && r.bottom >= 0 && r.top <= window.innerHeight;
}

export function FirstOpenStudio({ onClose }: { onClose: () => void }) {
  const [frames, setFrames] = useState<EditableStep[]>(() =>
    FIRST_LAUNCH_COACHMARK_STEPS.map((s) => ({ ...s }))
  );
  const [selectedId, setSelectedId] = useState<string>(frames[0]?.id ?? "");
  const [position, setPosition] = useState<CoachmarkPosition | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [liveTick, setLiveTick] = useState(0);

  const selected = frames.find((f) => f.id === selectedId) ?? null;
  const selectedIndex = frames.findIndex((f) => f.id === selectedId);

  /* Keep target-visibility dots honest as the app behind changes. */
  useEffect(() => {
    const t = window.setInterval(() => setLiveTick((n) => n + 1), 800);
    return () => window.clearInterval(t);
  }, []);

  /* Anchor the preview card exactly the way the real Coachmarks component does. */
  useLayoutEffect(() => {
    if (!selected) {
      setPosition(null);
      return;
    }
    const measure = () => {
      const el = document.querySelector<HTMLElement>(selected.targetSelector);
      const rect = el?.getBoundingClientRect() ?? null;
      setPosition(
        placeCoachmarkCard(rect && rect.width > 0 ? rect : null, selected.preferredAnchor)
      );
    };
    measure();
    const raf = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [selected, liveTick]);

  const updateSelected = (patch: Partial<EditableStep>) => {
    setFrames((prev) => prev.map((f) => (f.id === selectedId ? { ...f, ...patch } : f)));
  };

  const moveFrame = (from: number, to: number) => {
    if (to < 0 || to >= frames.length || from === to) return;
    setFrames((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const specJson = useMemo(() => JSON.stringify(frames, null, 2), [frames]);

  const copySpec = async () => {
    try {
      await navigator.clipboard.writeText(specJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked — the textarea below is selectable as a fallback */
    }
  };

  return (
    <>
      {/* Live preview of the selected frame — same DOM/classes as the real coachmark. */}
      {selected && position ? (
        <div
          className={`coachmarks${position.highlight ? "" : " coachmarks--no-target"}`}
          aria-hidden="true"
        >
          {position.highlight ? (
            <div
              className="coachmarks__highlight"
              style={{
                top: position.highlight.top,
                left: position.highlight.left,
                width: position.highlight.width,
                height: position.highlight.height,
              }}
            />
          ) : (
            <div className="coachmarks__backdrop" />
          )}
          <div
            className={`coachmarks__card-wrap${position.anchorBottom ? " coachmarks__card-wrap--anchor-bottom" : ""}`}
            style={{ top: position.top, left: position.left, width: COACHMARK_CARD_WIDTH }}
          >
            <div className={`coachmarks__card coachmarks__card--side-${position.side}`}>
              <div className="coachmarks__tip-label">Tip</div>
              <h2 className="coachmarks__title">{selected.title}</h2>
              <p className="coachmarks__body">{selected.body}</p>
              <div className="coachmarks__actions coachmarks__actions--single">
                <button type="button" className="coachmarks__btn coachmarks__btn--primary">
                  Got it
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <aside className="fostudio" aria-label="First-open studio">
        <div className="fostudio__head">
          <strong>First-open studio</strong>
          <button type="button" className="fostudio__close" onClick={onClose}>
            Done
          </button>
        </div>
        <p className="fostudio__hint">
          Click a frame to preview it in the app. Drag rows to reorder the sequence. Edit copy
          below — nothing saves until you copy the spec and hand it back.
        </p>

        <ol className="fostudio__list">
          {frames.map((f, i) => {
            const live = targetVisible(f.targetSelector);
            return (
              <li
                key={f.id}
                draggable
                onDragStart={() => setDragIndex(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex != null) moveFrame(dragIndex, i);
                  setDragIndex(null);
                }}
                className={`fostudio__row${f.id === selectedId ? " fostudio__row--sel" : ""}`}
                onClick={() => setSelectedId(f.id)}
              >
                <span className="fostudio__grip" aria-hidden="true">
                  ⠿
                </span>
                <span className="fostudio__num">{i + 1}</span>
                <span className="fostudio__rowtitle">{f.title}</span>
                <span
                  className={`fostudio__dot${live ? " fostudio__dot--live" : ""}`}
                  title={live ? "target on screen now" : "target not on screen — centered preview"}
                />
              </li>
            );
          })}
        </ol>

        {selected ? (
          <div className="fostudio__editor">
            <label className="fostudio__label">
              Title
              <input
                className="fostudio__input"
                value={selected.title}
                onChange={(e) => updateSelected({ title: e.target.value })}
              />
            </label>
            <label className="fostudio__label">
              Body
              <textarea
                className="fostudio__textarea"
                rows={4}
                value={selected.body}
                onChange={(e) => updateSelected({ body: e.target.value })}
              />
            </label>
            <div className="fostudio__rowflex">
              <label className="fostudio__label fostudio__label--half">
                Anchors
                <select
                  className="fostudio__input"
                  value={selected.preferredAnchor}
                  onChange={(e) =>
                    updateSelected({ preferredAnchor: e.target.value as CoachmarkAnchor })
                  }
                >
                  {ANCHORS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              <div className="fostudio__orderbtns">
                <button
                  type="button"
                  disabled={selectedIndex <= 0}
                  onClick={() => moveFrame(selectedIndex, selectedIndex - 1)}
                >
                  ↑ earlier
                </button>
                <button
                  type="button"
                  disabled={selectedIndex >= frames.length - 1}
                  onClick={() => moveFrame(selectedIndex, selectedIndex + 1)}
                >
                  ↓ later
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <button type="button" className="fostudio__copy" onClick={copySpec}>
          {copied ? "Copied ✓" : "Copy spec"}
        </button>
        <textarea className="fostudio__spec" readOnly value={specJson} rows={6} />
      </aside>
    </>
  );
}

/** Studio is active when the URL carries ?studio=firstopen — read once at load. */
export function firstOpenStudioActive(): boolean {
  try {
    return new URLSearchParams(window.location.search).get("studio") === "firstopen";
  } catch {
    return false;
  }
}
