import * as T from "three";
import { BUILDERS, CELEBRATE_SECONDS, Kit, setShadowTheme, type Rig } from "./characters";
import type { MascotMood, MascotName } from "./types";

/**
 * One offscreen WebGL renderer shared by every mascot on the page. Each frame
 * it renders each visible mascot into the corner of its drawing buffer and
 * copies that region into the mascot's own 2D canvas. There is never more
 * than one WebGL context, and everything is disposed with the last mascot.
 */

export type MascotHandle = {
  setMood: (mood: MascotMood) => void;
  setVisible: (visible: boolean) => void;
  destroy: () => void;
};

type Options = {
  character: MascotName;
  mood: MascotMood;
  /** Device pixels per side (CSS size × capped DPR). */
  pixels: number;
  /** Reduced motion: render a single still frame, never animate. */
  still: boolean;
  onReady: () => void;
  onLost: () => void;
};

type Instance = Options & {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  visible: boolean;
  born: number;
  moodStart: number;
  nextBlink: number;
  dirty: boolean;
  ready: boolean;
};

type World = {
  renderer: T.WebGLRenderer;
  scene: T.Scene;
  camera: T.PerspectiveCamera;
  kit: Kit;
  rigs: Map<MascotName, Rig>;
  side: number;
  rim: T.DirectionalLight;
  dark: boolean;
  /** Stops watching the page theme. */
  unwatch: () => void;
};

/**
 * The resolved page theme, read the same way the CSS does: an explicit
 * data-theme on <html>, otherwise the system preference.
 */
function prefersDark() {
  const choice = document.documentElement.dataset.theme;
  if (choice === "dark") return true;
  if (choice === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme(w: World, dark: boolean) {
  w.dark = dark;
  setShadowTheme(w.kit, dark);
  // A touch more rim light on dark pages separates the silhouette from the background.
  w.rim.intensity = dark ? 1.15 : 0.7;
}

function watchTheme(onChange: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  media.addEventListener("change", onChange);
  return () => {
    observer.disconnect();
    media.removeEventListener("change", onChange);
  };
}

const FRAME_MS = 1000 / 30;
let world: World | null = null;
let unavailable = false;
const instances = new Set<Instance>();
let raf = 0;
let lastFrame = 0;

const blinkGap = () => 3000 + Math.random() * 3000;

function createWorld(): World | null {
  if (unavailable) return null;
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!context) throw new Error("WebGL2 unavailable");
    const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = T.SRGBColorSpace;
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      // Our own teardown also loses the context on purpose; only a real loss disables WebGL.
      if (!world || world.renderer.domElement !== canvas) return;
      unavailable = true;
      const lost = [...instances];
      teardown();
      lost.forEach((i) => i.onLost());
    });

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(25, 1, 0.1, 40);
    camera.position.set(0, 1.3, 5.5);
    camera.lookAt(0, 0.8, 0);
    const key = new T.DirectionalLight(0xfff4e8, 2.1);
    key.position.set(-3, 5, 4.5);
    const rim = new T.DirectionalLight(0xffe2c4, 0.7);
    rim.position.set(3.5, 2, -2);
    scene.add(key, rim, new T.HemisphereLight(0xffffff, 0xf0d2bc, 1.75));

    const w: World = { renderer, scene, camera, kit: new Kit(), rigs: new Map(), side: 0, rim, dark: false, unwatch: () => {} };
    applyTheme(w, prefersDark());
    w.unwatch = watchTheme(() => {
      if (world !== w) return;
      const dark = prefersDark();
      if (dark === w.dark) return;
      applyTheme(w, dark);
      for (const inst of instances) inst.dirty = true;
      schedule();
    });
    return w;
  } catch {
    unavailable = true;
    return null;
  }
}

function rig(w: World, name: MascotName) {
  let r = w.rigs.get(name);
  if (!r) {
    r = BUILDERS[name](w.kit);
    w.rigs.set(name, r);
    w.scene.add(r.root);
  }
  return r;
}

function draw(w: World, inst: Instance, now: number) {
  const px = inst.pixels;
  if (px > w.side) {
    w.side = Math.min(1024, Math.ceil(px / 64) * 64);
    w.renderer.setSize(w.side, w.side, false);
  }
  const target = rig(w, inst.character);
  for (const r of w.rigs.values()) r.root.visible = r === target;

  let mood = inst.mood;
  const moodT = (now - inst.moodStart) / 1000;
  if (mood === "celebrate" && moodT > CELEBRATE_SECONDS + 0.2 && !inst.still) mood = "idle";
  let blink = 0;
  if (!inst.still && mood !== "sleepy" && now > inst.nextBlink) {
    const k = (now - inst.nextBlink) / 150;
    if (k >= 1) inst.nextBlink = now + blinkGap();
    else blink = Math.sin(Math.PI * k);
  }
  target.pose({ mood, t: inst.still ? 0 : (now - inst.born) / 1000, moodT, blink, still: inst.still });

  w.renderer.setViewport(0, 0, px, px);
  w.renderer.setScissor(0, 0, px, px);
  w.renderer.setScissorTest(true);
  w.renderer.clear();
  w.renderer.render(w.scene, w.camera);
  inst.ctx.clearRect(0, 0, px, px);
  // The GL origin is bottom-left; the rendered square sits at the bottom of the buffer.
  inst.ctx.drawImage(w.renderer.domElement, 0, w.side - px, px, px, 0, 0, px, px);
  inst.dirty = false;
  if (!inst.ready) {
    inst.ready = true;
    inst.onReady();
  }
}

function tick(now: number) {
  raf = 0;
  if (!world || document.hidden) return;
  const due = now - lastFrame >= FRAME_MS;
  let animating = false;
  for (const inst of instances) {
    if (!inst.visible) continue;
    if (inst.still) {
      if (inst.dirty) draw(world, inst, now);
      continue;
    }
    animating = true;
    if (due || inst.dirty) draw(world, inst, now);
  }
  if (due) lastFrame = now;
  if (animating) raf = requestAnimationFrame(tick);
}

function schedule() {
  if (!raf && world && !document.hidden) raf = requestAnimationFrame(tick);
}

function onVisibility() {
  if (document.hidden) {
    cancelAnimationFrame(raf);
    raf = 0;
  } else {
    for (const inst of instances) if (!inst.still) inst.dirty = true;
    schedule();
  }
}

function teardown() {
  cancelAnimationFrame(raf);
  raf = 0;
  document.removeEventListener("visibilitychange", onVisibility);
  if (world) {
    const { kit, renderer, unwatch } = world;
    world = null;
    unwatch();
    kit.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  instances.clear();
}

/** Returns null when WebGL is unavailable; the caller keeps its SVG fallback. */
export function attachMascot(canvas: HTMLCanvasElement, options: Options): MascotHandle | null {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (!world) {
    world = createWorld();
    if (!world) return null;
    document.addEventListener("visibilitychange", onVisibility);
  }
  const now = performance.now();
  const inst: Instance = {
    ...options,
    canvas,
    ctx,
    visible: false,
    born: now - Math.random() * 4000,
    moodStart: now,
    nextBlink: now + blinkGap(),
    dirty: true,
    ready: false,
  };
  instances.add(inst);
  return {
    setMood(mood) {
      if (mood === inst.mood) return;
      inst.mood = mood;
      inst.moodStart = performance.now();
      inst.dirty = true;
      schedule();
    },
    setVisible(visible) {
      inst.visible = visible;
      if (visible) {
        inst.dirty = true;
        schedule();
      }
    },
    destroy() {
      instances.delete(inst);
      if (instances.size === 0) teardown();
    },
  };
}

/** For tests and diagnostics only. */
export function mascotStats() {
  return { instances: instances.size, contexts: world ? 1 : 0 };
}
