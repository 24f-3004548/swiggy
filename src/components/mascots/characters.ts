import * as T from "three";
import type { MascotMood, MascotName } from "./types";

/**
 * The five Quad mascots, built from shared geometry and materials so every
 * character reads as one family: soft rounded forms, one standard material
 * recipe, glossy ink eyes with a white catchlight and a small blush.
 *
 * Units: the ground is y = 0 and each character is roughly 1.5 tall.
 */

export type PoseState = {
  mood: MascotMood;
  /** Seconds since this instance mounted. */
  t: number;
  /** Seconds since the current mood started. */
  moodT: number;
  /** 0 open … 1 closed. */
  blink: number;
  /** True for the single still frame used with reduced motion. */
  still: boolean;
};

export type Rig = {
  name: MascotName;
  root: T.Group;
  pose: (state: PoseState) => void;
};

const INK = 0x1d1714;
const BLUSH = 0xff8f7e;

export class Kit {
  private geometries = new Map<string, T.BufferGeometry>();
  private materials = new Map<string, T.Material>();

  geometry<G extends T.BufferGeometry>(key: string, make: () => G): G {
    let geometry = this.geometries.get(key) as G | undefined;
    if (!geometry) {
      geometry = make();
      this.geometries.set(key, geometry);
    }
    return geometry;
  }

  /** The single material recipe every body part uses. */
  matte(color: number) {
    return this.material(`matte-${color}`, () => new T.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0 }));
  }

  material<M extends T.Material>(key: string, make: () => M): M {
    let material = this.materials.get(key) as M | undefined;
    if (!material) {
      material = make();
      this.materials.set(key, material);
    }
    return material;
  }

  sphere() {
    return this.geometry("sphere", () => new T.SphereGeometry(1, 40, 28));
  }

  dispose() {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => {
      const map = (m as T.MeshBasicMaterial).map;
      map?.dispose();
      m.dispose();
    });
    this.geometries.clear();
    this.materials.clear();
  }
}

function mesh(
  kit: Kit,
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: T.Material,
  position: [number, number, number],
  scale: [number, number, number] = [1, 1, 1],
) {
  const m = new T.Mesh(geometry, material);
  m.position.set(...position);
  m.scale.set(...scale);
  parent.add(m);
  return m;
}

function blob(kit: Kit, parent: T.Object3D, color: number, position: [number, number, number], scale: [number, number, number]) {
  return mesh(kit, parent, kit.sphere(), kit.matte(color), position, scale);
}

/* ---------------------------------------------------------------- face */

type Face = {
  eyes: T.Group[];
  /** Eye pupils (dark ovals) that look up when thinking. */
  looks: T.Group[];
  mouth: T.Object3D;
  open: T.Object3D;
};

/**
 * Eyes, catchlights, blush and a small smile. `front(x, y)` returns the z of
 * the body surface so the face hugs any body shape.
 */
function buildFace(kit: Kit, parent: T.Object3D, y: number, spread: number, front: (x: number, y: number) => number, scale = 1): Face {
  const eyeMat = kit.material("eye", () => new T.MeshStandardMaterial({ color: INK, roughness: 0.18, metalness: 0.05 }));
  const shineMat = kit.material("shine", () => new T.MeshBasicMaterial({ color: 0xffffff }));
  const blushMat = kit.material("blush", () => new T.MeshBasicMaterial({ color: BLUSH, transparent: true, opacity: 0.7, depthWrite: false }));
  const inkMat = kit.material("ink", () => new T.MeshStandardMaterial({ color: INK, roughness: 0.4 }));
  const smile = kit.geometry("smile", () => new T.TorusGeometry(0.075, 0.019, 10, 24, Math.PI));
  const openMouth = kit.geometry("open-mouth", () => new T.CircleGeometry(0.075, 24, Math.PI, Math.PI));
  const eyes: T.Group[] = [];
  const looks: T.Group[] = [];
  for (const side of [-1, 1]) {
    const x = side * spread * scale;
    const eye = new T.Group();
    eye.position.set(x, y, front(x, y) - 0.01);
    eye.rotation.y = Math.atan2(x, Math.max(0.2, front(x, y))) * 0.6;
    parent.add(eye);
    const look = new T.Group();
    eye.add(look);
    mesh(kit, look, kit.sphere(), eyeMat, [0, 0, 0], [0.08 * scale, 0.104 * scale, 0.05 * scale]);
    mesh(kit, look, kit.sphere(), shineMat, [-0.024 * scale, 0.036 * scale, 0.042 * scale], [0.027 * scale, 0.029 * scale, 0.012]);
    mesh(kit, look, kit.sphere(), shineMat, [0.02 * scale, -0.03 * scale, 0.044 * scale], [0.01 * scale, 0.01 * scale, 0.006]);
    eyes.push(eye);
    looks.push(look);
    const bx = side * (spread + 0.15) * scale;
    const by = y - 0.11 * scale;
    const blush = mesh(kit, parent, kit.sphere(), blushMat, [bx, by, front(bx, by) + 0.004], [0.075 * scale, 0.042 * scale, 0.012]);
    blush.rotation.y = Math.atan2(bx, Math.max(0.2, front(bx, by))) * 0.8;
    blush.renderOrder = 2;
  }
  const my = y - 0.085 * scale;
  const mouth = mesh(kit, parent, smile, inkMat, [0, my, front(0, my) + 0.004], [scale, scale * 0.85, 1]);
  mouth.rotation.z = Math.PI;
  const open = mesh(kit, parent, openMouth, inkMat, [0, my + 0.012, front(0, my) + 0.012], [scale * 0.95, scale * 0.95, 1]);
  open.visible = false;
  return { eyes, looks, mouth, open };
}

/* ---------------------------------------------------------------- arms */

function buildArm(kit: Kit, parent: T.Object3D, color: number, side: -1 | 1, x: number, y: number, z: number, length = 0.3) {
  const arm = new T.Group();
  arm.position.set(side * x, y, z);
  parent.add(arm);
  blob(kit, arm, color, [0, -length * 0.5, 0], [0.095, length * 0.56, 0.095]);
  return arm;
}

/* -------------------------------------------------------------- shadow */

/**
 * Shadow tint and strength per theme. On light pages a warm brown shadow at
 * medium strength; on the #101113 dark page a pure black, tighter and fainter
 * shadow, so it reads as contact rather than a grey smudge.
 */
const SHADOW = {
  light: { color: 0x140e0a, opacity: 0.55 },
  dark: { color: 0x000000, opacity: 0.7 },
} as const;

function shadowMaterial(kit: Kit) {
  return kit.material("shadow", () => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    // White alpha mask; the material colour supplies the tint.
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,0.55)");
    r.addColorStop(0.55, "rgba(255,255,255,0.22)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    const map = new T.CanvasTexture(c);
    map.colorSpace = T.SRGBColorSpace;
    return new T.MeshBasicMaterial({ map, color: SHADOW.light.color, transparent: true, depthWrite: false, opacity: SHADOW.light.opacity });
  });
}

/** Retints the shared contact shadow for the resolved page theme. */
export function setShadowTheme(kit: Kit, dark: boolean) {
  const m = shadowMaterial(kit);
  const tone = dark ? SHADOW.dark : SHADOW.light;
  m.color.setHex(tone.color);
  m.opacity = tone.opacity;
}

export function contactShadow(kit: Kit) {
  const texture = shadowMaterial(kit);
  const plane = new T.Mesh(kit.geometry("shadow-plane", () => new T.PlaneGeometry(1, 1)), texture);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.001;
  plane.renderOrder = 1;
  return plane;
}

/* ----------------------------------------------------- shared animation */

type Parts = {
  name: MascotName;
  root: T.Group;
  /** Squashes and hops. Its origin is on the ground. */
  body: T.Group;
  face: Face;
  arms: [T.Group, T.Group];
  armRest: number;
  shadow: T.Mesh;
  shadowSize: number;
  extra?: (s: PoseState) => void;
  /** Waves something other than the arm in addition, e.g. Tango's leaf. */
};

const ease = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Hop curve for celebrate: anticipation, jump, landing squash, settle. */
export const CELEBRATE_SECONDS = 1.1;
function hop(t: number) {
  if (t < 0.14) {
    const k = ease(t / 0.14);
    return { y: 0, squash: -0.12 * k };
  }
  if (t < 0.6) {
    const k = (t - 0.14) / 0.46;
    return { y: 0.32 * Math.sin(Math.PI * k), squash: 0.1 * Math.sin(Math.PI * k) * (1 - k) };
  }
  if (t < 0.78) {
    const k = (t - 0.6) / 0.18;
    return { y: 0, squash: -0.14 * Math.sin(Math.PI * k) };
  }
  if (t < CELEBRATE_SECONDS) {
    const k = (t - 0.78) / (CELEBRATE_SECONDS - 0.78);
    return { y: 0, squash: 0.04 * Math.sin(Math.PI * k) * (1 - k) };
  }
  return { y: 0, squash: 0 };
}

/**
 * Idle look-around: every ~7 s the eyes drift to one side, hold for about a
 * second and return. Directions cycle so it never feels like a loop.
 */
const GLANCE_PERIOD = 7.3;
const GLANCES: [number, number][] = [
  [1, 0.3],
  [-1, 0.1],
  [0.7, -0.4],
  [-0.8, 0.35],
];
function lookAround(t: number) {
  const n = Math.floor(t / GLANCE_PERIOD);
  const cycle = t - n * GLANCE_PERIOD;
  const [x, y] = GLANCES[((n % GLANCES.length) + GLANCES.length) % GLANCES.length];
  const start = 4.6;
  const length = 1.5;
  if (cycle < start || cycle > start + length) return { x, y, k: 0 };
  const u = (cycle - start) / length;
  const k = u < 0.22 ? ease(u / 0.22) : u > 0.78 ? ease((1 - u) / 0.22) : 1;
  return { x, y, k };
}

function animate(p: Parts) {
  return (s: PoseState) => {
    const { mood, t, moodT, still } = s;
    const sleepy = mood === "sleepy";
    const speed = sleepy ? 1.15 : 2.3;
    const breath = still ? 0 : Math.sin(t * speed);
    let lift = (sleepy ? 0.018 : 0.03) * (breath * 0.5 + 0.5);
    let squash = (sleepy ? 0.018 : 0.022) * breath;
    let tilt = 0;
    let pitch = 0;
    let armL = p.armRest;
    let armR = p.armRest;
    let celebrating = false;

    if (mood === "celebrate") {
      const h = still ? { y: 0.12, squash: 0.05 } : hop(moodT);
      celebrating = still || moodT < CELEBRATE_SECONDS;
      lift += h.y;
      squash += h.squash;
      if (celebrating) {
        const k = still ? 1 : clamp01(Math.sin(Math.PI * clamp01(moodT / CELEBRATE_SECONDS)) * 1.6);
        armL = armR = p.armRest + (2.5 - p.armRest) * k;
      }
    } else if (mood === "wave") {
      // Three waves, a short rest, repeat.
      const cycle = still ? 0.5 : moodT % 3.2;
      const up = still ? 1 : cycle < 0.25 ? ease(cycle / 0.25) : cycle < 2.0 ? 1 : cycle < 2.3 ? 1 - ease((cycle - 2.0) / 0.3) : 0;
      const swing = still ? 0 : cycle < 2.0 ? Math.sin(Math.max(0, cycle - 0.25) * Math.PI * 3.4) * 0.38 : 0;
      armR = p.armRest + (2.6 - p.armRest) * up + swing * up;
      tilt = -0.05 * up;
    } else if (mood === "think") {
      const k = still ? 1 : ease(clamp01(moodT / 0.5));
      tilt = 0.13 * k + (still ? 0 : Math.sin(t * 0.9) * 0.015);
      pitch = -0.08 * k;
    } else if (sleepy) {
      tilt = 0.07 + (still ? 0 : Math.sin(t * 0.55) * 0.03);
      pitch = 0.05;
    }

    p.body.position.y = lift;
    p.body.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.6);
    p.body.rotation.z = tilt;
    p.body.rotation.x = pitch;
    p.arms[0].rotation.z = -armL;
    p.arms[1].rotation.z = armR;

    const shadowK = 1 - Math.min(0.45, lift * 1.1);
    p.shadow.scale.set(p.shadowSize * shadowK, p.shadowSize * 0.55 * shadowK, 1);

    // Eyes: blink, sleepy lids, thinking glance, and an occasional look-around.
    const lid = sleepy ? 0.38 : 1;
    const open = Math.max(0.08, lid * (1 - s.blink));
    for (const eye of p.face.eyes) eye.scale.set(1, open, 1);
    const think = mood === "think" ? 1 : 0;
    const around = mood === "idle" && !still ? lookAround(t) : { x: 0, y: 0, k: 0 };
    for (const look of p.face.looks) {
      look.position.y = 0.022 * think + 0.012 * around.y * around.k;
      look.position.x = 0.01 * think + 0.02 * around.x * around.k;
    }
    // The head follows the eyes a little, so the glance reads at small sizes.
    p.body.rotation.y = 0.12 * around.x * around.k;
    const happy = celebrating || (mood === "wave" && !sleepy);
    p.face.open.visible = celebrating;
    p.face.mouth.visible = !celebrating;
    p.face.mouth.scale.x = happy ? 1.15 : sleepy ? 0.7 : 1;

    p.extra?.(s);
  };
}

/* ------------------------------------------------------------ builders */

function frame(kit: Kit, name: MascotName, shadowSize: number) {
  const root = new T.Group();
  root.name = name;
  const body = new T.Group();
  root.add(body);
  const shadow = contactShadow(kit);
  root.add(shadow);
  return { root, body, shadow, shadowSize };
}

function lathe(points: [number, number][], segments = 56) {
  return new T.LatheGeometry(
    points.map(([r, y]) => new T.Vector2(r, y)),
    segments,
  );
}

/** Radius of a lathe profile at height y, by linear interpolation. */
function profileRadius(points: [number, number][], y: number) {
  for (let i = 1; i < points.length; i++) {
    const [r0, y0] = points[i - 1];
    const [r1, y1] = points[i];
    if ((y >= y0 && y <= y1) || (y <= y0 && y >= y1)) {
      const k = y1 === y0 ? 0 : (y - y0) / (y1 - y0);
      return r0 + (r1 - r0) * k;
    }
  }
  return 0;
}

const roundFront = (radius: (y: number) => number) => (x: number, y: number) => Math.sqrt(Math.max(0.0001, radius(y) ** 2 - x * x));

/** Momo: a steamed dumpling with pleats gathered at the top. */
function buildMomo(kit: Kit): Rig {
  const f = frame(kit, "momo", 1.9);
  const dough = 0xf6e6cb;
  const fold = 0xecd6b2;
  const profile: [number, number][] = [
    [0, 0],
    [0.5, 0.0],
    [0.72, 0.05],
    [0.84, 0.17],
    [0.86, 0.33],
    [0.8, 0.53],
    [0.66, 0.74],
    [0.45, 0.93],
    [0.22, 1.08],
    [0.08, 1.16],
    [0, 1.18],
  ];
  mesh(kit, f.body, kit.geometry("momo-body", () => lathe(profile)), kit.matte(dough), [0, 0, 0]);
  const count = 9;
  for (let i = 0; i < count; i++) {
    const pleat = new T.Group();
    pleat.rotation.y = (i / count) * Math.PI * 2 + 0.35;
    f.body.add(pleat);
    const m = blob(kit, pleat, i % 2 ? dough : fold, [0, 0.9, 0.38], [0.075, 0.3, 0.085]);
    m.rotation.x = -0.88;
    m.rotation.z = 0.16;
  }
  blob(kit, f.body, dough, [0, 1.17, 0], [0.13, 0.11, 0.13]);
  const face = buildFace(kit, f.body, 0.4, 0.24, roundFront((y) => profileRadius(profile, y)));
  const arms: [T.Group, T.Group] = [
    buildArm(kit, f.body, dough, -1, 0.82, 0.4, 0.04),
    buildArm(kit, f.body, dough, 1, 0.82, 0.4, 0.04),
  ];
  return { name: "momo", root: f.root, pose: animate({ ...f, name: "momo", face, arms, armRest: 0.45 }) };
}

/** Tango: a cheerful orange with a stem and a leaf that waves along. */
function buildTango(kit: Kit): Rig {
  const f = frame(kit, "tango", 1.75);
  const peel = 0xfb8a2a;
  const cy = 0.72;
  const rx = 0.76;
  const ry = 0.7;
  mesh(kit, f.body, kit.sphere(), kit.matte(peel), [0, cy, 0], [rx, ry, rx]);
  // Tiny peel dimples.
  const dimple = kit.matte(0xf07a1c);
  for (const [x, y] of [[-0.46, 1.06], [0.5, 1.0], [0.6, 0.62], [-0.6, 0.7], [0.32, 1.22]] as const) {
    const z = Math.sqrt(Math.max(0, rx * rx * (1 - ((y - cy) / ry) ** 2) - x * x));
    mesh(kit, f.body, kit.sphere(), dimple, [x, y, z - 0.006], [0.022, 0.022, 0.012]);
  }
  mesh(
    kit,
    f.body,
    kit.geometry("stem", () => new T.CylinderGeometry(0.04, 0.055, 0.16, 12)),
    kit.matte(0x6b4a2b),
    [0, cy + ry + 0.04, 0],
  );
  const leafGroup = new T.Group();
  leafGroup.position.set(0.03, cy + ry + 0.08, 0);
  f.body.add(leafGroup);
  const leaf = blob(kit, leafGroup, 0x58a64a, [0.2, 0.06, 0], [0.24, 0.05, 0.12]);
  leaf.rotation.z = 0.32;
  const vein = blob(kit, leafGroup, 0x7cc265, [0.2, 0.085, 0.0], [0.17, 0.012, 0.02]);
  vein.rotation.z = 0.32;
  const front = (x: number, y: number) => Math.sqrt(Math.max(0.0001, rx * rx * (1 - ((y - cy) / ry) ** 2) - x * x));
  const face = buildFace(kit, f.body, 0.68, 0.24, front);
  const arms: [T.Group, T.Group] = [
    buildArm(kit, f.body, peel, -1, 0.72, 0.64, 0.04),
    buildArm(kit, f.body, peel, 1, 0.72, 0.64, 0.04),
  ];
  const base = animate({ ...f, name: "tango", face, arms, armRest: 0.45 });
  return {
    name: "tango",
    root: f.root,
    pose: (s) => {
      base(s);
      const wave = s.mood === "wave" || (s.mood === "celebrate" && s.moodT < CELEBRATE_SECONDS);
      leafGroup.rotation.z = s.still ? (wave ? 0.25 : 0) : wave ? Math.sin(s.t * 9) * 0.35 : Math.sin(s.t * 1.6) * 0.06;
    },
  };
}

/** Chai: a fluted cutting-chai glass with a little steam. */
function buildChai(kit: Kit): Rig {
  const f = frame(kit, "chai", 1.45);
  const top = 0.56;
  const bottom = 0.43;
  const height = 1.22;
  const base = 0.1;
  const flutes = 14;
  const flute = (radius: number, height: number, open: boolean) => {
    const g = new T.CylinderGeometry(radius, radius * (bottom / top), height, flutes * 4, 1, open);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const r = Math.hypot(x, z);
      if (r < 0.01) continue;
      const a = Math.atan2(z, x);
      const k = 1 + 0.035 * Math.cos(a * flutes);
      p.setXYZ(i, x * k, p.getY(i), z * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const glassMat = kit.material(
    "glass",
    () =>
      new T.MeshStandardMaterial({
        color: 0xf4fbff,
        roughness: 0.08,
        metalness: 0,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        side: T.DoubleSide,
      }),
  );
  const tea = 0xc98446;
  const liquidH = 0.98;
  const liquidTop = base + liquidH;
  const rAt = (y: number) => bottom + ((top - bottom) * (y - base)) / height;
  mesh(kit, f.body, kit.geometry("chai-tea", () => flute(rAt(liquidTop) - 0.035, liquidH, false)), kit.matte(tea), [0, base + liquidH / 2, 0]).scale.set(
    1,
    1,
    1,
  );
  // The liquid cylinder is generated with top radius rAt(liquidTop) and the same taper.
  mesh(
    kit,
    f.body,
    kit.geometry("chai-foam", () => new T.CircleGeometry(1, 40)),
    kit.matte(0xe7b47f),
    [0, liquidTop + 0.002, 0],
    [rAt(liquidTop) - 0.04, rAt(liquidTop) - 0.04, 1],
  ).rotation.x = -Math.PI / 2;
  const glass = mesh(kit, f.body, kit.geometry("chai-glass", () => flute(top, height, true)), glassMat, [0, base + height / 2, 0]);
  glass.renderOrder = 3;
  mesh(
    kit,
    f.body,
    kit.geometry("chai-base", () => new T.CylinderGeometry(bottom * 1.02, bottom * 1.02, base, 40)),
    kit.material("glass-base", () => new T.MeshStandardMaterial({ color: 0xe9f2f4, roughness: 0.15, transparent: true, opacity: 0.7 })),
    [0, base / 2, 0],
  );
  const rim = mesh(
    kit,
    f.body,
    kit.geometry("chai-rim", () => new T.TorusGeometry(top * 1.02, 0.022, 8, 48)),
    kit.material("glass-rim", () => new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, transparent: true, opacity: 0.75 })),
    [0, base + height, 0],
  );
  rim.rotation.x = Math.PI / 2;

  // Steam: three soft wisps that rise and fade.
  const steamMat = kit.material("steam", () => new T.MeshBasicMaterial({ color: 0xd9d1ca, transparent: true, opacity: 0.6, depthWrite: false }));
  const wisp = kit.geometry("wisp", () => {
    const pts = Array.from({ length: 8 }, (_, i) => new T.Vector3(Math.sin(i * 0.9) * 0.06, i * 0.06, 0));
    return new T.TubeGeometry(new T.CatmullRomCurve3(pts), 24, 0.026, 8, false);
  });
  const wisps = [-0.2, 0.02, 0.22].map((x, i) => {
    const w = new T.Mesh(wisp, kit.material(`steam-${i}`, () => steamMat.clone()));
    w.position.set(x, base + height + 0.08, -0.05 + i * 0.02);
    f.body.add(w);
    return w;
  });

  const front = (x: number, y: number) => Math.sqrt(Math.max(0.0001, (rAt(y) * 1.035) ** 2 - x * x)) + 0.01;
  const face = buildFace(kit, f.body, 0.66, 0.2, front);
  const arms: [T.Group, T.Group] = [
    buildArm(kit, f.body, tea, -1, 0.5, 0.62, 0.02, 0.26),
    buildArm(kit, f.body, tea, 1, 0.5, 0.62, 0.02, 0.26),
  ];
  const basePose = animate({ ...f, name: "chai", face, arms, armRest: 0.35 });
  return {
    name: "chai",
    root: f.root,
    pose: (s) => {
      basePose(s);
      wisps.forEach((w, i) => {
        const phase = s.still ? 0.35 + i * 0.22 : ((s.t * 0.45 + i / 3) % 1);
        w.position.y = base + height + 0.06 + phase * 0.22;
        w.scale.set(1 + phase * 0.4, 1, 1);
        (w.material as T.MeshBasicMaterial).opacity = (s.mood === "sleepy" ? 0.3 : 0.55) * Math.sin(Math.PI * phase);
      });
    },
  };
}

/** Bun: a soft pav with a glossy top and a pat of butter. */
function buildBun(kit: Kit): Rig {
  const f = frame(kit, "bun", 1.9);
  const crumb = 0xf6dcaa;
  const crust = 0xdc9244;
  const profile: [number, number][] = [
    [0, 0],
    [0.62, 0],
    [0.8, 0.06],
    [0.88, 0.2],
    [0.89, 0.36],
    [0.86, 0.48],
    [0, 0.48],
  ];
  mesh(kit, f.body, kit.geometry("bun-base", () => lathe(profile)), kit.matte(crumb), [0, 0, 0]);
  mesh(
    kit,
    f.body,
    kit.geometry("bun-top", () => new T.SphereGeometry(1, 48, 28, 0, Math.PI * 2, 0, Math.PI / 2)),
    kit.matte(crust),
    [0, 0.44, 0],
    [0.9, 0.62, 0.9],
  );
  // Butter pat.
  const butter = new T.Group();
  butter.position.set(0.06, 1.05, 0.02);
  butter.rotation.set(0.1, 0.6, -0.08);
  f.body.add(butter);
  mesh(
    kit,
    butter,
    kit.geometry("butter", () => new T.BoxGeometry(0.3, 0.08, 0.26, 2, 1, 2)),
    kit.matte(0xffe48c),
    [0, 0, 0],
  );
  // Glaze highlight.
  blob(kit, f.body, 0xeaa85c, [-0.36, 0.86, 0.38], [0.16, 0.06, 0.08]).rotation.set(-0.5, 0.6, 0.5);
  const front = (x: number, y: number) =>
    y > 0.46
      ? Math.sqrt(Math.max(0.0001, 0.81 * (1 - ((y - 0.44) / 0.62) ** 2) - x * x))
      : Math.sqrt(Math.max(0.0001, profileRadius(profile.slice(0, 6), y) ** 2 - x * x));
  const face = buildFace(kit, f.body, 0.56, 0.24, front);
  const arms: [T.Group, T.Group] = [
    buildArm(kit, f.body, crumb, -1, 0.86, 0.38, 0.02),
    buildArm(kit, f.body, crumb, 1, 0.86, 0.38, 0.02),
  ];
  return { name: "bun", root: f.root, pose: animate({ ...f, name: "bun", face, arms, armRest: 0.4 }) };
}

/** Baggy: the orange takeaway handbag from the Quad logo. */
function buildBaggy(kit: Kit): Rig {
  const f = frame(kit, "baggy", 1.9);
  const orange = 0xfc8019;
  const top = 0.56;
  const bottom = 0.7;
  const h = 1.1;
  const depth = 0.34;
  const bevel = 0.13;
  const geometry = kit.geometry("bag", () => {
    const s = new T.Shape();
    const r = 0.12;
    s.moveTo(-bottom + r, 0);
    s.lineTo(bottom - r, 0);
    s.quadraticCurveTo(bottom, 0, bottom - 0.01, r);
    s.lineTo(top + 0.01, h - r);
    s.quadraticCurveTo(top, h, top - r, h);
    s.lineTo(-top + r, h);
    s.quadraticCurveTo(-top, h, -top - 0.01, h - r);
    s.lineTo(-bottom + 0.01, r);
    s.quadraticCurveTo(-bottom, 0, -bottom + r, 0);
    const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 6, curveSegments: 10 });
    g.translate(0, bevel * 0.9, -depth / 2);
    g.computeVertexNormals();
    return g;
  });
  mesh(kit, f.body, geometry, kit.matte(orange), [0, 0, 0]);
  const handle = mesh(
    kit,
    f.body,
    kit.geometry("bag-handle", () => new T.TorusGeometry(0.32, 0.065, 14, 40, Math.PI)),
    kit.matte(0xffa257),
    [0, h + bevel * 0.9 + 0.02, 0],
  );
  handle.scale.set(1, 1.08, 1);
  // Fold line across the top.
  mesh(
    kit,
    f.body,
    kit.geometry("bag-fold", () => new T.BoxGeometry(1, 0.035, 0.02)),
    kit.matte(0xe06d10),
    [0, h - 0.06, depth / 2 + bevel + 0.004],
    [top * 2 + 0.12, 1, 1],
  );
  const front = () => depth / 2 + bevel + 0.012;
  const face = buildFace(kit, f.body, 0.62, 0.25, front, 1.05);
  const arms: [T.Group, T.Group] = [
    buildArm(kit, f.body, orange, -1, 0.8, 0.6, 0.0),
    buildArm(kit, f.body, orange, 1, 0.8, 0.6, 0.0),
  ];
  return { name: "baggy", root: f.root, pose: animate({ ...f, name: "baggy", face, arms, armRest: 0.3 }) };
}

export const BUILDERS: Record<MascotName, (kit: Kit) => Rig> = {
  momo: buildMomo,
  tango: buildTango,
  chai: buildChai,
  bun: buildBun,
  baggy: buildBaggy,
};
