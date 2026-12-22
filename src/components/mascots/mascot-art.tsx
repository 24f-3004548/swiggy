import type { ReactNode } from "react";
import type { MascotMood, MascotName } from "./types";

/**
 * Flat SVG versions of the five mascots. They are the server render, the
 * reduced-data fallback and the no-WebGL fallback, framed like the 3D stage
 * (ground at y = 86 on a 100 × 100 box) so swapping in the canvas never shifts.
 */

const INK = "#1d1714";
const BLUSH = "#ff8f7e";

function Face({ x = 50, y, spread = 10, mood }: { x?: number; y: number; spread?: number; mood: MascotMood }) {
  const up = mood === "think" ? -1.6 : 0;
  const celebrate = mood === "celebrate";
  return (
    <g>
      {[-1, 1].map((side) => {
        const ex = x + side * spread;
        return (
          <g key={side}>
            {mood === "sleepy" ? (
              <path d={`M${ex - 3.2} ${y} q3.2 2.6 6.4 0`} stroke={INK} strokeWidth="1.9" fill="none" strokeLinecap="round" />
            ) : (
              <>
                <ellipse cx={ex + (mood === "think" ? 0.5 : 0)} cy={y + up} rx="3" ry="3.9" fill={INK} />
                <circle cx={ex - 0.9 + (mood === "think" ? 0.5 : 0)} cy={y - 1.4 + up} r="1.05" fill="#fff" />
              </>
            )}
            <ellipse cx={x + side * (spread + 6)} cy={y + 4.4} rx="3.1" ry="1.8" fill={BLUSH} opacity="0.6" />
          </g>
        );
      })}
      {celebrate ? (
        <path d={`M${x - 3} ${y + 3} h6 a3 3 0 0 1 -6 0z`} fill={INK} />
      ) : (
        <path d={`M${x - 3} ${y + 3.2} q3 ${mood === "sleepy" ? 1.6 : 2.8} 6 0`} stroke={INK} strokeWidth="1.5" fill="none" strokeLinecap="round" />
      )}
    </g>
  );
}

/** Left and right arms. Raised per mood, like the 3D rig. */
function Arms({ x = 50, y, reach, color, mood }: { x?: number; y: number; reach: number; color: string; mood: MascotMood }) {
  const right = mood === "wave" || mood === "celebrate" ? -140 : -25;
  const left = mood === "celebrate" ? 140 : 25;
  return (
    <g fill={color}>
      <ellipse cx={0} cy={5} rx="3.4" ry="6" transform={`translate(${x - reach} ${y}) rotate(${left})`} />
      <ellipse cx={0} cy={5} rx="3.4" ry="6" transform={`translate(${x + reach} ${y}) rotate(${right})`} />
    </g>
  );
}

function Shadow({ w }: { w: number }) {
  // Warm brown on light pages; pure black and a little stronger on dark ones, so it reads as contact, not a smudge.
  return <ellipse cx="50" cy="86.5" rx={w} ry={w * 0.16} className="fill-[#140e0a] opacity-[0.16] dark:fill-black dark:opacity-40" />;
}

const ART: Record<MascotName, (mood: MascotMood) => ReactNode> = {
  momo: (mood) => (
    <g transform="translate(50 86) scale(1.14) translate(-50 -86)">
      <Shadow w={30} />
      <Arms y={70} reach={33} color="#f6e6cb" mood={mood} />
      <path d="M17 84 C12 70 22 57 35 49 C42 45 46 41 50 39 C54 41 58 45 65 49 C78 57 88 70 83 84 Q50 90 17 84Z" fill="#f6e6cb" />
      <path
        d="M50 41 C43 45 37 49 32 55 M50 41 C46 46 43 50 41 55 M50 41 V54 M50 41 C54 46 57 50 59 55 M50 41 C57 45 63 49 68 55"
        stroke="#dcc39b"
        strokeWidth="1.6"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="50" cy="39.5" r="4.4" fill="#f6e6cb" />
      <Face y={68} mood={mood} />
    </g>
  ),
  tango: (mood) => (
    <>
      <Shadow w={30} />
      <Arms y={62} reach={29} color="#fb8a2a" mood={mood} />
      <ellipse cx="50" cy="57" rx="30" ry="28" fill="#fb8a2a" />
      <rect x="48.4" y="26" width="3.2" height="6" rx="1.4" fill="#6b4a2b" />
      <path d="M51 29 C56 22 66 22 70 27 C64 31 56 31 51 29Z" fill="#58a64a" />
      <path d="M53 28.5 C58 27 63 26.6 67 27" stroke="#7cc265" strokeWidth="1" fill="none" strokeLinecap="round" />
      <circle cx="33" cy="44" r="0.9" fill="#f07a1c" />
      <circle cx="69" cy="48" r="0.9" fill="#f07a1c" />
      <circle cx="72" cy="63" r="0.9" fill="#f07a1c" />
      <Face y={58} mood={mood} />
    </>
  ),
  chai: (mood) => (
    <>
      <Shadow w={20} />
      {mood === "sleepy" ? null : (
        <g stroke="#cfc8c2" strokeOpacity="0.8" strokeWidth="2" fill="none" strokeLinecap="round">
          <path d="M42 26 q-2.5 -4 0 -8" />
          <path d="M50 24 q2.5 -4 0 -8" />
          <path d="M58 26 q-2.5 -4 0 -8" />
        </g>
      )}
      <Arms y={63} reach={21} color="#c98446" mood={mood} />
      <path d="M28.6 33 H71.4 L67 86 H33 Z" fill="#eef6f8" />
      <path d="M30.6 43 H69.4 L66 82 H34 Z" fill="#c98446" />
      <path d="M30.6 43 H69.4 L69.2 45.4 H30.8 Z" fill="#e7b47f" />
      <path d="M36 36 L37.6 82 M43 36 L44 82 M57 36 L56 82 M64 36 L62.4 82" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.3" />
      <rect x="32" y="81.5" width="36" height="4.5" rx="1" fill="#e2ecee" />
      <rect x="28" y="32" width="44" height="2.4" rx="1.2" fill="#ffffff" />
      <Face y={61} spread={8.4} mood={mood} />
    </>
  ),
  bun: (mood) => (
    <>
      <Shadow w={34} />
      <Arms y={70} reach={34} color="#f6dcaa" mood={mood} />
      <path d="M15 69 Q14.4 84 25 85.6 H75 Q85.6 84 85 69 Z" fill="#f6dcaa" />
      <path d="M14 69.5 C14 52 30 44 50 44 C70 44 86 52 86 69.5 Q50 74 14 69.5Z" fill="#dc9244" />
      <path d="M27 54 Q31 50.4 36 49" stroke="#eaa85c" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <path d="M44 41 L57 38.6 L60 43.6 L47 46 Z" fill="#ffe48c" />
      <Face y={63} mood={mood} />
    </>
  ),
  baggy: (mood) => (
    <>
      <Shadow w={32} />
      <path d="M38 37 V33 a12 12 0 0 1 24 0 V37" stroke="#ffa257" strokeWidth="5" fill="none" strokeLinecap="round" />
      <Arms y={64} reach={32} color="#fc8019" mood={mood} />
      <path d="M28 33 H72 Q77 33 77.6 38 L82.6 80.6 Q83.4 86 78 86 H22 Q16.6 86 17.4 80.6 L22.4 38 Q23 33 28 33Z" fill="#fc8019" />
      <rect x="25" y="38.6" width="50" height="1.6" rx="0.8" fill="#e06d10" />
      <Face y={61} spread={10.5} mood={mood} />
    </>
  ),
};

export function MascotArt({ character, mood = "idle", className }: { character: MascotName; mood?: MascotMood; className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true" focusable="false">
      {ART[character](mood)}
    </svg>
  );
}
