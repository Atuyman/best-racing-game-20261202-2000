// Ember Apex Circuit — cars: arcade physics, AI drivers, lap + position logic.
// Original code written for the best-racing-game-20261202-2000 entry.
import { clamp, wrapAngle, TAU } from './util.js';
import { spline, TRACK_HALF_WIDTH, TRACK_LENGTH, TOTAL_LAPS, nearestSample, lateralOffset } from './track.js';

export const CAR_COLORS = [
  { name: 'Ember', body: '#e8491d', dark: '#a92f10', accent: '#ffd23e' },
  { name: 'Azure', body: '#2277ee', dark: '#134a9e', accent: '#ffffff' },
  { name: 'Jade', body: '#1fae5f', dark: '#0f7a3e', accent: '#d8ffd8' },
  { name: 'Violet', body: '#8b46e8', dark: '#5c26a8', accent: '#ffe14d' },
];

const MAX_SPEED = 620;        // world units / s (~230 km/h display)
const ACCEL = 420;
const BRAKE = 700;
const REVERSE_MAX = 160;
const OFFTRACK_MAX = 250;

export function makeCar(index, isPlayer) {
  const c = CAR_COLORS[index % CAR_COLORS.length];
  return {
    index, isPlayer, color: c,
    x: 0, y: 0, angle: 0,
    speed: 0, steer: 0,
    // Race progress: distance along the spline, monotonic.
    sample: 0, lap: 1, totalDist: 0, lastDist: 0,
    checkpoints: 0, finished: false, finishTime: 0,
    lapStart: 0, lapTimes: [], bestLap: 0,
    offTrack: false, skidding: false,
    spin: 0, // spin-out timer after a hard hit
    aiSkill: 0.86 + index * 0.045,
    aiTarget: 0,
    trail: [], // skid-mark segments {x1,y1,x2,y2,life}
  };
}

// Place cars on the starting grid behind the line (sample 0), two abreast.
export function placeOnGrid(cars) {
  cars.forEach((car, i) => {
    const row = Math.floor(i / 2);
    const col = i % 2; // 0 = left, 1 = right
    const back = 34 + row * 46;
    const idx = (spline.length - Math.round(back / (TRACK_LENGTH / spline.length))) % spline.length;
    const s = spline[idx];
    const lat = col === 0 ? -26 : 26;
    const nx = -Math.sin(s.angle), ny = Math.cos(s.angle);
    car.x = s.x + nx * lat;
    car.y = s.y + ny * lat;
    car.angle = s.angle;
    car.speed = 0;
    car.sample = idx;
    car.lap = 1;
    car.totalDist = -back;
    car.lastDist = -back;
    car.checkpoints = 0;
    car.finished = false;
    car.finishTime = 0;
    car.lapTimes = [];
    car.bestLap = 0;
    car.trail = [];
  });
}

// One physics step for a car. input: {throttle 0..1, brake 0..1, steer -1..1}
export function stepCar(car, input, dt) {
  if (car.finished) input = { throttle: 0.3, brake: 0, steer: 0 };
  if (car.spin > 0) {
    car.spin -= dt;
    input = { throttle: 0, brake: 0.4, steer: 0 };
    car.angle += 5.2 * dt;
  }
  const near = nearestSample(car.x, car.y, car.sample);
  car.sample = near.index;
  const s = spline[near.index];
  const off = near.d > TRACK_HALF_WIDTH - 6;
  car.offTrack = off;

  // Longitudinal.
  let accel = input.throttle * ACCEL - input.brake * BRAKE;
  if (input.throttle === 0 && input.brake === 0) accel = -90 * Math.sign(car.speed);
  const maxSpd = off ? OFFTRACK_MAX : MAX_SPEED;
  car.speed += accel * dt;
  // Drag + rolling resistance.
  car.speed -= car.speed * (off ? 0.9 : 0.35) * dt;
  if (car.speed > maxSpd) car.speed = Math.max(maxSpd, car.speed - 500 * dt);
  if (car.speed < -REVERSE_MAX) car.speed = -REVERSE_MAX;
  if (Math.abs(car.speed) < 4 && input.throttle === 0) car.speed = 0;

  // Steering: less authority at very low speed, grip loss when skidding.
  const spdN = clamp(Math.abs(car.speed) / MAX_SPEED, 0, 1);
  const steerAuthority = (1.9 - spdN * 1.05) * clamp(Math.abs(car.speed) / 60, 0, 1);
  const wantSkid = Math.abs(input.steer) > 0.55 && spdN > 0.55 && !off;
  car.skidding = wantSkid;
  const grip = wantSkid ? 0.82 : 1;
  car.angle += input.steer * steerAuthority * grip * dt * Math.sign(car.speed || 1);

  // Integrate.
  const nx = car.x + Math.cos(car.angle) * car.speed * dt;
  const ny = car.y + Math.sin(car.angle) * car.speed * dt;
  const prevX = car.x, prevY = car.y;
  car.x = nx; car.y = ny;

  // Track edge: push back inside, scrub speed.
  const after = nearestSample(car.x, car.y, car.sample);
  car.sample = after.index;
  if (after.d > TRACK_HALF_WIDTH - 10) {
    const s2 = spline[after.index];
    const lat = lateralOffset(car.x, car.y, after.index);
    const push = after.d - (TRACK_HALF_WIDTH - 10);
    const dir = lat >= 0 ? 1 : -1;
    const ex = -Math.sin(s2.angle) * dir, ey = Math.cos(s2.angle) * dir;
    car.x -= ex * push; car.y -= ey * push;
    car.speed *= 0.86;
    if (Math.abs(car.speed) > 300 && car.spin <= 0) car.spin = 0; // bump, no spin
  }

  // Skid marks.
  if (car.skidding && Math.abs(car.speed) > 120) {
    car.trail.push({ x1: prevX, y1: prevY, x2: car.x, y2: car.y, life: 1 });
    if (car.trail.length > 220) car.trail.shift();
  }
  for (const t of car.trail) t.life -= dt * 0.12;
  car.trail = car.trail.filter((t) => t.life > 0);

  // Lap / checkpoint progress: distance along spline, monotonic with wrap.
  const curDist = s.dist + (near.index === 0 ? 0 : 0);
  // Use sample arc distance relative to last sample.
  let delta = spline[car.sample].dist - spline[car.lastSample ?? car.sample].dist;
  if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
  if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
  car.lastSample = car.sample;
  car.totalDist += delta;
  void curDist;
}

// Pairwise car collisions: push apart, exchange a little speed.
export function collideCars(cars) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 44;
      if (d < min && d > 0.01) {
        const push = (min - d) / 2;
        const ux = dx / d, uy = dy / d;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        const avg = (a.speed + b.speed) / 2;
        a.speed = avg * 0.94; b.speed = avg * 0.94;
        if (Math.abs(a.speed - b.speed) > 200) {
          const slower = a.speed < b.speed ? a : b;
          if (slower.spin <= 0 && Math.abs(slower.speed) > 240) slower.spin = 0.45;
        }
      }
    }
  }
}

// AI: steer toward a look-ahead point on the spline, ease off for corners.
export function aiInput(car, dt) {
  const n = spline.length;
  const look = Math.round(14 + Math.abs(car.speed) * 0.045);
  const targetIdx = (car.sample + look) % n;
  const t = spline[targetIdx];
  const dx = t.x - car.x, dy = t.y - car.y;
  const want = Math.atan2(dy, dx);
  const diff = wrapAngle(want - car.angle);
  let steer = clamp(diff * 2.4, -1, 1);
  // Corner speed: slow when the road ahead bends hard.
  let bend = 0;
  for (let k = 0; k < 26; k += 4) bend += spline[(car.sample + k) % n].curvature;
  const cornerFactor = clamp(1 - bend * 1.15, 0.42, 1);
  const targetSpeed = MAX_SPEED * cornerFactor * car.aiSkill;
  const throttle = car.speed < targetSpeed ? 1 : 0;
  const brake = car.speed > targetSpeed * 1.12 ? 0.8 : 0;
  // Nudge back to centreline when drifting wide.
  const lat = lateralOffset(car.x, car.y, car.sample);
  if (Math.abs(lat) > TRACK_HALF_WIDTH * 0.55) {
    steer = clamp(steer - Math.sign(lat) * 0.35, -1, 1);
  }
  void dt;
  return { throttle, brake, steer };
}

// Rank cars by total progress (finished first, by finish time).
export function rankCars(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalDist - a.totalDist;
  });
}

// Check lap completion for one car. Returns 'lap' | 'finish' | null.
// now = race clock seconds.
export function checkLap(car, now) {
  const crossed = car.totalDist >= TRACK_LENGTH * car.lap;
  if (!crossed) return null;
  const lapTime = now - car.lapStart;
  car.lapTimes.push(lapTime);
  if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
  car.lap += 1;
  car.lapStart = now;
  if (car.lap > TOTAL_LAPS) {
    car.finished = true;
    car.finishTime = now;
    return 'finish';
  }
  return 'lap';
}

export function kmh(speed) {
  return Math.round(Math.abs(speed) / MAX_SPEED * 232);
}

export { TAU };
