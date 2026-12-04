export const TUNING = {
  turnsToGrow: 4, // full circles to grow the whole tree
  circleWindow: 0.9, // seconds of pointer history used to find the circle
  circleMinRadius: 0.12, // normalized pointer units
  circleMinSweep: 1.5, // radians swept inside the window before it counts as circling
};

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));

/** Finds circular motion in a stream of 2D points (any unit). */
export class CircleDetector {
  constructor(T = TUNING) {
    this.T = T;
    this.pts = [];
  }
  reset() { this.pts.length = 0; }
  /** returns signed angle (rad) turned since the last point, 0 when not circling. Positive = clockwise on screen. */
  push(x, y, t) {
    const { pts, T } = this;
    pts.push({ x, y, t });
    while (pts.length && t - pts[0].t > T.circleWindow) pts.shift();
    if (pts.length < 6) return 0;
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= pts.length; cy /= pts.length;
    let rm = 0;
    for (const p of pts) rm += Math.hypot(p.x - cx, p.y - cy);
    rm /= pts.length;
    let sum = 0, last = 0, prev = Math.atan2(pts[0].y - cy, pts[0].x - cx);
    for (let i = 1; i < pts.length; i++) {
      const a = Math.atan2(pts[i].y - cy, pts[i].x - cx);
      let d = a - prev;
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      sum += d; last = d; prev = a;
    }
    const ok = rm > T.circleMinRadius && Math.abs(sum) > T.circleMinSweep && Math.sign(last) === Math.sign(sum);
    return ok ? clamp(last, -0.9, 0.9) : 0;
  }
}
