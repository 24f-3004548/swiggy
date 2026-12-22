"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";

export function CampusBuddies() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node || !window.WebGL2RenderingContext) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    void import("./lunch-scene").then(({ mountLunch }) => {
      if (!cancelled) dispose = mountLunch(node);
    }).catch(() => { /* Keep the photo collage if WebGL cannot initialize. */ });
    return () => { cancelled = true; dispose?.(); };
  }, []);

  return (
    <div aria-hidden="true" className="relative mx-auto aspect-[2/1] w-full max-w-[360px] sm:mx-0 sm:w-[40%]">
      <canvas ref={canvas} width="720" height="360" className="peer absolute inset-0 size-full" />
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center peer-data-[ready=true]:hidden">
        {["veg-steamed-momos", "masala-dosa"].map((dish,i) => (
          <Image key={dish} src={`/food/photos/${dish}-600.webp`} width={155} height={116} alt=""
            className={`w-[45%] rounded-lg border-4 border-white ${i ? "mt-6 -ml-5 rotate-12" : "-rotate-12"}`} />
        ))}
      </div>
    </div>
  );
}
