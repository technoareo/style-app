import { useEffect, useRef, type CSSProperties } from "react";
import type { Garment } from "../domain/types";
import { GarmentThumb } from "./GarmentThumb";

/**
 * The Rack: the day's outfit as overlapping garment swatches that tilt toward
 * the finger or pointer. Depth is plain CSS 3D (perspective + translateZ); the
 * only script is a rAF-throttled pointer handler that sets two custom
 * properties. Tilt is skipped entirely under prefers-reduced-motion, and
 * every swatch stays a normal button, so keyboard and screen readers get the
 * same list without any of the motion.
 */
const MAX_Y = 7;
const MAX_X = 5;

function useTilt<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window.matchMedia !== "function") return;
    const quiet = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let next = { x: 0, y: 0 };
    const apply = () => {
      frame = 0;
      el.style.setProperty("--tilt-y", `${next.x * MAX_Y}deg`);
      el.style.setProperty("--tilt-x", `${-next.y * MAX_X}deg`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const move = (event: PointerEvent) => {
      if (quiet.matches) return;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return;
      next = {
        x: Math.max(-1, Math.min(1, ((event.clientX - box.left) / box.width - 0.5) * 2)),
        y: Math.max(-1, Math.min(1, ((event.clientY - box.top) / box.height - 0.5) * 2)),
      };
      el.dataset.tilting = "true";
      schedule();
    };
    const rest = () => {
      next = { x: 0, y: 0 };
      delete el.dataset.tilting;
      schedule();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", rest);
    el.addEventListener("pointercancel", rest);
    el.addEventListener("pointerup", rest);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", rest);
      el.removeEventListener("pointercancel", rest);
      el.removeEventListener("pointerup", rest);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return ref;
}

const fabricOf = (g: Garment) =>
  g.category.toLowerCase().replace(/[^a-z]+/g, "-") || "other";

export function LookRack({
  items,
  rehang,
  onOpen,
}: {
  items: Garment[];
  /** True only after the person asked for another combination. */
  rehang: boolean;
  onOpen: (g: Garment) => void;
}) {
  const ref = useTilt<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={`rack ${rehang ? "rack-rehang" : ""}`}
      style={{ "--n": items.length } as CSSProperties}
    >
      <ul className="rack-stack" aria-label="Today’s outfit">
        {items.map((g, index) => (
          <li
            key={g.id}
            className={`swatch fabric-${fabricOf(g)}`}
            style={{ "--i": index } as CSSProperties}
          >
            <button type="button" onClick={() => onOpen(g)}>
              <span className="swatch-label">
                <b>{g.name}</b>
                <span className="swatch-meta">
                  {g.category} · {g.color || "Color unconfirmed"}
                </span>
              </span>
              <span className="swatch-cloth">
                <GarmentThumb garment={g} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
