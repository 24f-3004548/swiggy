"use client";

import { useEffect, useState } from "react";

/**
 * Height of the on-screen keyboard (or other UI covering the layout
 * viewport's bottom), from the Visual Viewport API. Zero where unsupported.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const covered = window.innerHeight - vv.height - vv.offsetTop;
        // Ignore small differences from browser toolbars collapsing.
        setInset(covered > 80 ? Math.round(covered) : 0);
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(frame);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return inset;
}
