export interface Vec {
  x: number;
  y: number;
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const angleTo = (from: Vec, to: Vec) => Math.atan2(to.y - from.y, to.x - from.x);

/** The shortest turn from one angle to another, between -PI and PI. */
export const turnBetween = (from: number, to: number) =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const moveAlong = (p: Vec, angle: number, length: number): Vec => ({
  x: p.x + Math.cos(angle) * length,
  y: p.y + Math.sin(angle) * length,
});
