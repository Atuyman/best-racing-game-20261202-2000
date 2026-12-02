// Ember Apex Circuit — the circuit: control points, spline, decorations,
// off-track test and the pre-rendered track layer.
// Original code written for the best-racing-game-20261202-2000 entry.
import { mulberry32, sampleSpline, distToSegment, clamp } from './util.js';

export const TRACK_HALF_WIDTH = 58;
export const TOTAL_LAPS = 3;

// Control points of the "Ember Ring" circuit (world units, y down).
// A flowing loop: long start straight, hairpin, esses, fast sweepers.
const CONTROL = [
  { x: 300, y: 900 },   // start/finish straight (bottom)
  { x: 900, y: 940 },
  { x: 1450, y: 880 },
  { x: 1850, y: 780 },  // turn 1 sweeper
  { x: 2050, y: 520 },
  { x: 1980, y: 260 },  // hairpin top-right
  { x: 1700, y: 130 },
  { x: 1350, y: 200 },  // esses
  { x: 1150, y: 420 },
  { x: 900, y: 330 },
  { x: 620, y: 180 },   // top-left kink
  { x: 300, y: 260 },
  { x: 140, y: 520 },   // left sweeper
  { x: 170, y: 760 },
];

export const spline = sampleSpline(CONTROL, 40); // 560 samples
export const TRACK_LENGTH = spline.totalLength;

// World bounds (with margin for grass/decorations).
export const WORLD = { minX: -120, minY: -80, w: 2400, h: 1220 };

const rng = mulberry32(20261202);

// Decorations placed away from the asphalt.
export const trees = [];
export const tireStacks = [];
export const grandstands = [
  { x: 620, y: 1010, w: 560, h: 42, label: 'EMBER GRANDSTAND' },
  { x: 1560, y: 60, w: 420, h: 38, label: 'PIT GRANDSTAND' },
];
(function placeDecor() {
  let guard = 0;
  while (trees.length < 90 && guard++ < 4000) {
    const x = WORLD.minX + rng() * WORLD.w;
    const y = WORLD.minY + rng() * WORLD.h;
    const near = nearestSample(x, y);
    if (near.d < TRACK_HALF_WIDTH + 46) continue;
    let ok = true;
    for (const g of grandstands) {
      if (x > g.x - 30 && x < g.x + g.w + 30 && y > g.y - 30 && y < g.y + g.h + 30) { ok = false; break; }
    }
    if (ok) trees.push({ x, y, r: 13 + rng() * 12, shade: rng() });
  }
  guard = 0;
  while (tireStacks.length < 26 && guard++ < 4000) {
    const x = WORLD.minX + rng() * WORLD.w;
    const y = WORLD.minY + rng() * WORLD.h;
    const near = nearestSample(x, y);
    if (near.d < TRACK_HALF_WIDTH + 14 || near.d > TRACK_HALF_WIDTH + 90) continue;
    tireStacks.push({ x, y, r: 12 + rng() * 5 });
  }
})();

// Nearest spline sample to a point. Coarse scan then local refine.
export function nearestSample(x, y, hint = -1) {
  const n = spline.length;
  let best = -1, bestD = Infinity;
  if (hint >= 0) {
    // Search a window around the hint (cars move little per frame).
    for (let k = -40; k <= 40; k++) {
      const i = (hint + k + n) % n;
      const dx = spline[i].x - x, dy = spline[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best >= 0) return { index: best, d: Math.sqrt(bestD) };
  }
  const step = 4;
  for (let i = 0; i < n; i += step) {
    const dx = spline[i].x - x, dy = spline[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  // Refine around the coarse winner.
  for (let k = -step; k <= step; k++) {
    const i = (best + k + n) % n;
    const dx = spline[i].x - x, dy = spline[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  return { index: best, d: Math.sqrt(bestD) };
}

// Signed lateral offset from the centreline (positive = left of travel dir).
export function lateralOffset(x, y, sampleIndex) {
  const s = spline[sampleIndex];
  const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
  return (x - s.x) * nx + (y - s.y) * ny;
}

// Is the point on asphalt?
export function onTrack(x, y, hint = -1) {
  return nearestSample(x, y, hint).d <= TRACK_HALF_WIDTH;
}

// ---- Pre-rendered static track layer (grass, asphalt, curbs, lines) ----
export function renderTrackLayer() {
  // Wide padding so the layer covers every camera view, even at the edges.
  const pad = 700;
  const cv = document.createElement('canvas');
  cv.width = WORLD.w + pad * 2;
  cv.height = WORLD.h + pad * 2;
  const g = cv.getContext('2d');
  const ox = -WORLD.minX + pad, oy = -WORLD.minY + pad;
  g.translate(ox, oy);

  // Grass base with mow stripes + speckle.
  g.fillStyle = '#3f8f3a';
  g.fillRect(WORLD.minX - pad, WORLD.minY - pad, WORLD.w + pad * 2, WORLD.h + pad * 2);
  const stripeRng = mulberry32(7);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
    g.fillRect(WORLD.minX - pad, WORLD.minY - pad + i * 52, WORLD.w + pad * 2, 52);
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = stripeRng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    const x = WORLD.minX + stripeRng() * WORLD.w;
    const y = WORLD.minY + stripeRng() * WORLD.h;
    g.fillRect(x, y, 3 + stripeRng() * 5, 2 + stripeRng() * 3);
  }

  const path = () => {
    g.beginPath();
    g.moveTo(spline[0].x, spline[0].y);
    for (let i = 1; i < spline.length; i++) g.lineTo(spline[i].x, spline[i].y);
    g.closePath();
  };

  // Runoff apron (light gravel edge).
  g.lineJoin = 'round'; g.lineCap = 'round';
  path(); g.strokeStyle = '#c9b18a'; g.lineWidth = TRACK_HALF_WIDTH * 2 + 26; g.stroke();
  // Asphalt.
  path(); g.strokeStyle = '#3a3d44'; g.lineWidth = TRACK_HALF_WIDTH * 2; g.stroke();
  // Asphalt speckle.
  const aspRng = mulberry32(21);
  g.save(); path(); g.clip();
  for (let i = 0; i < 2600; i++) {
    const s = spline[Math.floor(aspRng() * spline.length)];
    const lat = (aspRng() - 0.5) * (TRACK_HALF_WIDTH * 2 - 8);
    const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
    g.fillStyle = aspRng() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    g.fillRect(s.x + nx * lat, s.y + ny * lat, 2 + aspRng() * 3, 2 + aspRng() * 3);
  }
  // Centre dashed line.
  g.setLineDash([26, 30]);
  path(); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 4; g.stroke();
  g.setLineDash([]);
  g.restore();

  // Red/white curbs along both edges.
  drawCurbs(g, 1);
  drawCurbs(g, -1);

  // Edge white lines.
  path(); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 3;
  g.save(); g.translate(0, 0); g.restore();
  drawEdgeLine(g, TRACK_HALF_WIDTH - 4);
  drawEdgeLine(g, -(TRACK_HALF_WIDTH - 4));

  // Start/finish checkered line across the track at sample 0.
  drawStartLine(g);

  // Grandstands.
  for (const gs of grandstands) {
    g.fillStyle = '#20242e';
    g.fillRect(gs.x, gs.y, gs.w, gs.h);
    g.fillStyle = '#e8b13c';
    g.fillRect(gs.x, gs.y, gs.w, 8);
    g.fillStyle = '#f5f5f5';
    g.font = 'bold 15px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(gs.label, gs.x + gs.w / 2, gs.y + gs.h / 2 + 4);
    // Roof posts.
    g.fillStyle = '#15181f';
    for (let x = gs.x + 12; x < gs.x + gs.w; x += 90) g.fillRect(x, gs.y + gs.h, 6, 12);
  }

  // Tire stacks (red/white).
  for (const t of tireStacks) {
    g.fillStyle = '#1d1f26';
    g.beginPath(); g.arc(t.x, t.y, t.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d8433a';
    g.beginPath(); g.arc(t.x, t.y, t.r * 0.55, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1d1f26';
    g.beginPath(); g.arc(t.x, t.y, t.r * 0.22, 0, Math.PI * 2); g.fill();
  }

  // Trees (canopy + shadow).
  for (const t of trees) {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath(); g.ellipse(t.x + 5, t.y + 6, t.r, t.r * 0.8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = t.shade > 0.5 ? '#2c6e2a' : '#357f31';
    g.beginPath(); g.arc(t.x, t.y, t.r, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.beginPath(); g.arc(t.x - t.r * 0.3, t.y - t.r * 0.35, t.r * 0.55, 0, Math.PI * 2); g.fill();
  }

  return { canvas: cv, ox, oy };
}

function drawCurbs(g, side) {
  const n = spline.length;
  const step = 3; // one curb block per 3 samples
  for (let i = 0; i < n; i += step) {
    const s = spline[i];
    const nx = -Math.sin(s.angle) * side, ny = Math.cos(s.angle) * side;
    const cx = s.x + nx * (TRACK_HALF_WIDTH + 4);
    const cy = s.y + ny * (TRACK_HALF_WIDTH + 4);
    const block = Math.floor(i / step) % 2 === 0;
    g.fillStyle = block ? '#d8433a' : '#f2f2f2';
    g.save();
    g.translate(cx, cy);
    g.rotate(s.angle);
    g.fillRect(-14, -8, 28, 16);
    g.restore();
  }
}

function drawEdgeLine(g, lateral) {
  g.beginPath();
  for (let i = 0; i <= spline.length; i++) {
    const s = spline[i % spline.length];
    const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
    const x = s.x + nx * lateral, y = s.y + ny * lateral;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.stroke();
}

function drawStartLine(g) {
  const s = spline[0];
  const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
  const cols = 8, rows = 4;
  const w = (TRACK_HALF_WIDTH * 2) / cols;
  const h = 26 / rows;
  g.save();
  g.translate(s.x, s.y);
  g.rotate(s.angle);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? '#111' : '#fff';
      g.fillRect(-TRACK_HALF_WIDTH + c * w, -13 + r * h, w, h);
    }
  }
  // "EMBER RING" painted on the straight just after the line.
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.font = 'bold 34px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('EMBER RING', 150, 0);
  g.restore();
}
