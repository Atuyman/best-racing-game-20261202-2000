// Ember Apex Circuit — shared math: seeded RNG, vectors, Catmull-Rom spline.
// Original code written for the best-racing-game-20261202-2000 entry.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;

// Wrap an angle to [-PI, PI].
export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

// Closed Catmull-Rom spline through points [{x,y}...]. Returns sampled
// polyline [{x, y, angle, curvature}] with `samplesPerSeg` per segment.
export function sampleSpline(points, samplesPerSeg) {
  const n = points.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y = 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  // Tangent angle + curvature estimate per sample.
  const m = out.length;
  for (let i = 0; i < m; i++) {
    const a = out[(i - 1 + m) % m], b = out[(i + 1) % m];
    out[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
    const a2 = Math.atan2(out[(i + 1) % m].y - out[i].y, out[(i + 1) % m].x - out[i].x);
    const a1 = Math.atan2(out[i].y - out[(i - 1 + m) % m].y, out[i].x - out[(i - 1 + m) % m].x);
    out[i].curvature = Math.abs(wrapAngle(a2 - a1));
  }
  // Cumulative arc length.
  let total = 0;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    const dx = out[j].x - out[i].x, dy = out[j].y - out[i].y;
    out[i].dist = total;
    total += Math.hypot(dx, dy);
  }
  out.totalLength = total;
  return out;
}

// Distance from point to segment ab, returns {d, t} (t in [0,1]).
export function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t, cy = ay + dy * t;
  return { d: Math.hypot(px - cx, py - cy), t, cx, cy };
}
