"use client";

import { useEffect, useRef, useState } from "react";
import type { MascotHandle } from "./engine";
import { MascotArt } from "./mascot-art";
import type { MascotMood, MascotName } from "./types";

export type { MascotMood, MascotName } from "./types";

export type MascotProps = {
  character: MascotName;
  mood?: MascotMood;
  /** CSS pixel size of the square stage. */
  size?: number;
  /** Accessible description; omit for decorative use. */
  label?: string;
  className?: string;
};

type Stage = "fallback" | "live" | "still";

/**
 * A small 3D campus mascot. Three.js loads only when the mascot nears the
 * viewport, and all mascots share one offscreen WebGL renderer. Until then,
 * or without WebGL, a flat SVG of the same character fills the same box.
 * Reduced motion gets one still frame and no animation loop.
 */
export function Mascot({ character, mood = "idle", size = 96, label, className = "" }: MascotProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<MascotHandle | null>(null);
  const moodRef = useRef(mood);
  const [stage, setStage] = useState<Stage>("fallback");

  useEffect(() => {
    moodRef.current = mood;
    handle.current?.setMood(mood);
  }, [mood]);

  useEffect(() => {
    const node = box.current;
    const target = canvas.current;
    if (!node || !target || typeof IntersectionObserver === "undefined") return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pixels = Math.round(size * Math.min(2, window.devicePixelRatio || 1));
    target.width = pixels;
    target.height = pixels;
    let cancelled = false;
    let loading = false;
    let visible = false;

    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        handle.current?.setVisible(visible);
        if (!visible || loading || handle.current) return;
        loading = true;
        import("./engine")
          .then(({ attachMascot }) => {
            if (cancelled) return;
            handle.current = attachMascot(target, {
              character,
              mood: moodRef.current,
              pixels,
              still: reduced,
              onReady: () => !cancelled && setStage(reduced ? "still" : "live"),
              onLost: () => {
                handle.current = null;
                if (!cancelled) setStage("fallback");
              },
            });
            handle.current?.setVisible(visible);
          })
          .catch(() => {
            /* Keep the SVG if the chunk fails to load. */
          });
      },
      { rootMargin: "240px" },
    );
    observer.observe(node);
    return () => {
      cancelled = true;
      observer.disconnect();
      handle.current?.destroy();
      handle.current = null;
      setStage("fallback");
    };
  }, [character, size]);

  const live = stage !== "fallback";
  return (
    <div
      ref={box}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-mascot={character}
      data-mascot-stage={stage}
      data-mascot-mood={mood}
      className={`relative shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <MascotArt
        character={character}
        mood={mood}
        className={`absolute inset-0 size-full transition-opacity duration-200 ${live ? "opacity-0" : "opacity-100"}`}
      />
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={`absolute inset-0 size-full transition-opacity duration-200 ${live ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}
