export interface Vec {
  x: number;
  y: number;
}

export interface Rect {
  pos: Vec;
  /** Direction the thin side faces, in radians. */
  angle: number;
  thickness: number;
  width: number;
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
export const angleTo = (from: Vec, to: Vec) => Math.atan2(to.y - from.y, to.x - from.x);
export const angleDifference = (a: number, b: number) =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export const moveAlong = (p: Vec, angle: number, length: number): Vec => ({
  x: p.x + Math.cos(angle) * length,
  y: p.y + Math.sin(angle) * length,
});

/** A point in the rectangle's own axes: x across its thickness, y along its width. */
function toLocal(p: Vec, r: Rect): Vec {
  const dx = p.x - r.pos.x;
  const dy = p.y - r.pos.y;
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

/** Distance from a point to the rectangle; 0 when inside. */
export function distanceToRect(p: Vec, r: Rect): number {
  const l = toLocal(p, r);
  return Math.hypot(
    Math.max(0, Math.abs(l.x) - r.thickness / 2),
    Math.max(0, Math.abs(l.y) - r.width / 2),
  );
}

/** Where a circle must move to stop overlapping the rectangle. */
export function pushOutOfRect(p: Vec, radius: number, r: Rect): Vec {
  const l = toLocal(p, r);
  const hx = r.thickness / 2;
  const hy = r.width / 2;
  const nearest = { x: clamp(l.x, -hx, hx), y: clamp(l.y, -hy, hy) };
  const gap = distance(l, nearest);
  if (gap >= radius) return p;

  let out: Vec;
  if (gap > 0) {
    const k = radius / gap;
    out = { x: nearest.x + (l.x - nearest.x) * k, y: nearest.y + (l.y - nearest.y) * k };
  } else if (hx - Math.abs(l.x) <= hy - Math.abs(l.y)) {
    out = { x: (l.x > 0 ? 1 : -1) * (hx + radius), y: l.y };
  } else {
    out = { x: l.x, y: (l.y > 0 ? 1 : -1) * (hy + radius) };
  }
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  return { x: r.pos.x + out.x * c - out.y * s, y: r.pos.y + out.x * s + out.y * c };
}

export function rectCorners(r: Rect): Vec[] {
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const hx = r.thickness / 2;
  const hy = r.width / 2;
  return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => ({
    x: r.pos.x + x * c - y * s,
    y: r.pos.y + x * s + y * c,
  }));
}
