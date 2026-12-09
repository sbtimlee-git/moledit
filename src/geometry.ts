/** 2D vector helpers. All angles are in radians, in screen coordinates (y points down). */

export interface Vec {
  x: number;
  y: number;
}

/** Standard bond length in model units (= px at zoom 1). */
export const BOND_LEN = 40;

export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
export const len = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const dot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
export const angleOf = (v: Vec): number => Math.atan2(v.y, v.x);
export const fromAngle = (a: number, l = BOND_LEN): Vec => ({ x: Math.cos(a) * l, y: Math.sin(a) * l });

export function normalize(v: Vec): Vec {
  const l = len(v);
  return l === 0 ? { x: 0, y: 0 } : { x: v.x / l, y: v.y / l };
}

/** Unit normal (rotated +90° in screen space). */
export const perp = (v: Vec): Vec => normalize({ x: -v.y, y: v.x });

/** Snap an angle to the nearest multiple of `stepDeg` degrees. */
export function snapAngle(a: number, stepDeg = 30): number {
  const step = (stepDeg * Math.PI) / 180;
  return Math.round(a / step) * step;
}

/** Normalize an angle into [0, 2π). */
export function wrapAngle(a: number): number {
  const t = a % (2 * Math.PI);
  return t < 0 ? t + 2 * Math.PI : t;
}

/** Shortest distance from point p to segment ab. */
export function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, add(a, scale(ab, t)));
}
