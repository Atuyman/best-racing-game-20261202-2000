// Ember Apex Circuit — a complete top-down circuit racer.
// 3 laps, 4 cars (you + 3 AI), checkpoints, live timing, minimap, synth sound.
// Keyboard (arrows / WASD) + mouse. No network, no assets: all art is drawn.
// Original code written for the best-racing-game-20261202-2000 entry.
import { clamp, lerp, mulberry32, TAU } from './util.js';
import {
  spline, TRACK_LENGTH, TOTAL_LAPS, WORLD, nearestSample,
  renderTrackLayer,
} from './track.js';
import {
  makeCar, placeOnGrid, stepCar, collideCars, aiInput, rankCars,
  checkLap, kmh, CAR_COLORS,
} from './race.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;
canvas.width = W; canvas.height = H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // start | race | overtake | finish (screenshot mode)
const SEED = Number(params.get('seed') || '1');
const shotRng = mulberry32(SEED * 7919 + 13);

const trackLayer = renderTrackLayer();
const sound = new SoundBank();

const cars = [makeCar(0, true), makeCar(1, false), makeCar(2, false), makeCar(3, false)];
placeOnGrid(cars);
const player = cars[0];

let state = 'title'; // title | countdown | racing | paused | finished
let raceTime = 0;
let countdownT = 0;
let lastCount = 99;
let finishOrder = [];
let messages = []; // {text, sub, t, life}
let particles = []; // dust {x,y,vx,vy,life,size}
let cam = { x: 900, y: 560, zoom: 0.55 };
let camTarget = { x: 900, y: 560, zoom: 0.55 };
let buttons = []; // {x,y,w,h,label,action} rebuilt each frame
let keys = {};

function fmtTime(s) {
  if (!s || !isFinite(s)) return '--:--.-';
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}

function toast(text, sub = '', life = 2.2) {
  messages.push({ text, sub, t: 0, life });
}

function resetRace() {
  placeOnGrid(cars);
  for (const c of cars) {
    c.lapStart = 0;
    c.lastSample = c.sample;
  }
  raceTime = 0;
  finishOrder = [];
  messages = [];
  particles = [];
}

function startCountdown() {
  resetRace();
  state = 'countdown';
  countdownT = 3.6;
  lastCount = 99;
  sound.ensure();
}

function startRace() {
  state = 'racing';
}

function finishRace() {
  state = 'finished';
  finishOrder = rankCars(cars);
  toast('RACE COMPLETE', '', 3);
  sound.beep(880, 0.5, 0.14);
}

// ---- Input ----
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'brake',
};
window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'Enter' && (state === 'title' || state === 'finished')) startCountdown();
  if ((e.code === 'KeyP' || e.code === 'Escape')) {
    if (state === 'racing') state = 'paused';
    else if (state === 'paused') state = 'racing';
  }
  if (e.code === 'KeyR' && (state === 'racing' || state === 'paused' || state === 'finished')) startCountdown();
  if (e.code === 'KeyM') sound.toggleMute();
});
window.addEventListener('keyup', (e) => {
  if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false;
});
canvas.addEventListener('mousedown', (e) => {
  sound.ensure();
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * (W / r.width);
  const my = (e.clientY - r.top) * (H / r.height);
  for (const b of buttons) {
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
      b.action();
      return;
    }
  }
});

function playerInput() {
  return {
    throttle: keys.up ? 1 : 0,
    brake: (keys.down || keys.brake) ? 1 : 0,
    steer: (keys.left ? -1 : 0) + (keys.right ? 1 : 0),
  };
}

// ---- Update ----
function update(dt) {
  if (state === 'countdown') {
    countdownT -= dt;
    const n = Math.ceil(countdownT - 0.6);
    if (n !== lastCount && n >= 1 && n <= 3) { lastCount = n; sound.count(); }
    if (countdownT <= 0.6 && lastCount !== 0) { lastCount = 0; sound.go(); }
    if (countdownT <= 0) startRace();
    return;
  }
  if (state !== 'racing') return;
  raceTime += dt;

  // Player.
  stepCar(player, playerInput(), dt);
  // AI.
  for (let i = 1; i < cars.length; i++) stepCar(cars[i], aiInput(cars[i], dt), dt);
  collideCars(cars);

  for (const c of cars) {
    const res = checkLap(c, raceTime);
    if (res === 'lap' && c.isPlayer) {
      toast(c.lap === TOTAL_LAPS ? 'FINAL LAP' : `LAP ${c.lap}`,
        c.lapTimes.length ? `Lap ${fmtTime(c.lapTimes[c.lapTimes.length - 1])}` : '');
    }
    if (res === 'finish' && c.isPlayer) toast('FINISH!', `Total ${fmtTime(c.finishTime)}`, 3);
  }
  if (cars.every((c) => c.finished)) finishRace();

  // Dust when off track.
  if (player.offTrack && Math.abs(player.speed) > 60 && shotRng() < 0.6) {
    particles.push({
      x: player.x - Math.cos(player.angle) * 18 + (shotRng() - 0.5) * 20,
      y: player.y - Math.sin(player.angle) * 18 + (shotRng() - 0.5) * 20,
      vx: (shotRng() - 0.5) * 30, vy: (shotRng() - 0.5) * 30,
      life: 0.7, size: 5 + shotRng() * 7,
    });
  }
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  particles = particles.filter((p) => p.life > 0);
  for (const m of messages) m.t += dt;
  messages = messages.filter((m) => m.t < m.life);

  sound.update(Math.abs(player.speed) / 620, player.skidding, true);
}

// ---- Camera ----
function updateCamera(dt) {
  if (state === 'title' || SHOT === 'start' || SHOT === 'finish') {
    camTarget = { x: 1050, y: 520, zoom: 0.5 };
  } else {
    const ahead = 130;
    camTarget = {
      x: player.x + Math.cos(player.angle) * ahead,
      y: player.y + Math.sin(player.angle) * ahead,
      zoom: 0.78,
    };
  }
  const k = SHOT ? 1 : 1 - Math.pow(0.0015, dt);
  cam.x = lerp(cam.x, camTarget.x, k);
  cam.y = lerp(cam.y, camTarget.y, k);
  cam.zoom = lerp(cam.zoom, camTarget.zoom, k);
}

// ---- Drawing ----
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCar(c) {
  ctx.save();
  ctx.translate(c.x, c.y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(2, 4, 26, 15, c.angle, 0, TAU);
  ctx.fill();
  ctx.rotate(c.angle);
  // Wheels.
  ctx.fillStyle = '#14161a';
  for (const [wx, wy] of [[-14, -13], [12, -13], [-14, 13], [12, 13]]) {
    ctx.fillRect(wx - 6, wy - 4, 12, 8);
  }
  // Body.
  const grad = ctx.createLinearGradient(0, -13, 0, 13);
  grad.addColorStop(0, c.color.body);
  grad.addColorStop(1, c.color.dark);
  ctx.fillStyle = grad;
  roundRect(-23, -12, 46, 24, 7);
  ctx.fill();
  // Nose stripe + cockpit.
  ctx.fillStyle = c.color.accent;
  ctx.fillRect(14, -2.5, 9, 5);
  ctx.fillStyle = '#101318';
  roundRect(-4, -8, 14, 16, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,220,255,0.85)';
  roundRect(0, -6, 8, 12, 3);
  ctx.fill();
  // Number.
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(c.index + 1), -14, 0.5);
  // Player marker.
  if (c.isPlayer) {
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.moveTo(0, -24); ctx.lineTo(-7, -34); ctx.lineTo(7, -34);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.restore();
}

function drawMinimap() {
  const mw = 230, mh = 116, mx = 16, my = H - mh - 16;
  ctx.save();
  ctx.fillStyle = 'rgba(10,14,20,0.72)';
  roundRect(mx, my, mw, mh, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1; ctx.stroke();
  const sx = (mw - 20) / WORLD.w;
  const sy = (mh - 20) / WORLD.h;
  const s = Math.min(sx, sy);
  const ox = mx + 10 + (mw - 20 - WORLD.w * s) / 2;
  const oy = my + 10 + (mh - 20 - WORLD.h * s) / 2;
  const px = (x) => ox + (x - WORLD.minX) * s;
  const py = (y) => oy + (y - WORLD.minY) * s;
  ctx.beginPath();
  for (let i = 0; i <= spline.length; i++) {
    const p = spline[i % spline.length];
    if (i === 0) ctx.moveTo(px(p.x), py(p.y)); else ctx.lineTo(px(p.x), py(p.y));
  }
  ctx.strokeStyle = '#8a8f9a'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.strokeStyle = '#3a3d44'; ctx.lineWidth = 3; ctx.stroke();
  // Start line tick.
  const s0 = spline[0];
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px(s0.x) - 4, py(s0.y)); ctx.lineTo(px(s0.x) + 4, py(s0.y)); ctx.stroke();
  for (const c of cars) {
    ctx.fillStyle = c.color.body;
    ctx.beginPath();
    ctx.arc(px(c.x), py(c.y), c.isPlayer ? 5 : 4, 0, TAU);
    ctx.fill();
    if (c.isPlayer) { ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 2; ctx.stroke(); }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('EMBER RING', mx + 10, my + 6);
  ctx.restore();
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(10,14,20,0.72)';
  roundRect(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1; ctx.stroke();
}

function drawHUD() {
  const ranked = rankCars(cars);
  const pos = ranked.indexOf(player) + 1;
  ctx.textBaseline = 'alphabetic';

  // Lap panel (top-left).
  panel(16, 14, 210, 74);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 30, 46);
  ctx.fillStyle = '#fff';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(`Best ${fmtTime(player.bestLap)}`, 30, 72);

  // Clock (top-center).
  panel(W / 2 - 95, 14, 190, 56);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(fmtTime(raceTime), W / 2, 50);

  // Speed + position (top-right).
  panel(W - 226, 14, 210, 74);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(kmh(player.speed)), W - 92, 50);
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#cfd6de';
  ctx.fillText('km/h', W - 30, 48);
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText(`P${pos}/4`, W - 30, 76);

  // Position tower (right).
  panel(W - 226, 100, 210, 132);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ranked.forEach((c, i) => {
    const y = 126 + i * 28;
    ctx.fillStyle = c.color.body;
    ctx.beginPath(); ctx.arc(W - 206, y - 5, 7, 0, TAU); ctx.fill();
    ctx.fillStyle = c.isPlayer ? '#ffd23e' : '#fff';
    ctx.fillText(`${i + 1}. ${c.isPlayer ? 'YOU' : c.color.name.toUpperCase()}`, W - 192, y);
    ctx.fillStyle = '#cfd6de';
    ctx.textAlign = 'right';
    ctx.fillText(c.finished ? fmtTime(c.finishTime) : `LAP ${Math.min(c.lap, TOTAL_LAPS)}`, W - 30, y);
    ctx.textAlign = 'left';
  });

  // Off-track warning.
  if (player.offTrack && state === 'racing') {
    ctx.fillStyle = '#ff5a3c';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('OFF TRACK — SLOWING DOWN', W / 2, H - 150);
  }

  // Controls hint.
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '13px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Arrows / WASD drive · Space brake · P pause · R restart · M mute', W - 16, H - 18);

  drawMinimap();

  // Toasts.
  let ty = 120;
  for (const m of messages) {
    const a = clamp(1 - m.t / m.life, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
    ctx.fillText(m.text, W / 2, ty);
    if (m.sub) {
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText(m.sub, W / 2, ty + 32);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ty += 84;
  }
}

function drawTitle() {
  ctx.save();
  ctx.fillStyle = 'rgba(8,10,16,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('M A K E . F U N   ·   B E S T   R A C I N G   G A M E', W / 2, 148);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 84px system-ui, sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 18;
  ctx.fillText('EMBER APEX', W / 2, 240);
  ctx.fillStyle = '#e8491d';
  ctx.fillText('CIRCUIT', W / 2, 322);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#e8ecf1';
  ctx.font = '21px system-ui, sans-serif';
  ctx.fillText('3 laps · 4 cars · one checkered flag. Beat the field around the Ember Ring.', W / 2, 372);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillStyle = '#aeb6c2';
  ctx.fillText('Arrows / WASD to drive · Space to brake · P to pause · M to mute', W / 2, 402);

  // Start button.
  buttons = [{
    x: W / 2 - 130, y: 440, w: 260, h: 62, label: 'START RACE',
    action: () => startCountdown(),
  }];
  const b = buttons[0];
  ctx.fillStyle = '#e8491d';
  roundRect(b.x, b.y, b.w, b.h, 12); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText('▶  START RACE', W / 2, b.y + 40);
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillStyle = '#cfd6de';
  ctx.fillText('or press Enter', W / 2, b.y + 84);
  ctx.restore();
}

function drawCountdown() {
  drawHUD();
  const n = Math.ceil(countdownT - 0.6);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(8,10,16,0.45)';
  ctx.fillRect(0, 0, W, H);
  // Start lights.
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = countdownT > 0.6 + (2 - i) ? '#3a3d44' : '#ff3b30';
    ctx.beginPath(); ctx.arc(W / 2 - 52 + i * 52, 250, 22, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3; ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 110px system-ui, sans-serif';
  ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 20;
  ctx.fillText(countdownT <= 0.6 ? 'GO!' : String(Math.max(1, n)), W / 2, 430);
  ctx.restore();
}

function drawPaused() {
  drawHUD();
  ctx.fillStyle = 'rgba(8,10,16,0.6)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 54px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PAUSED', W / 2, 300);
  buttons = [
    { x: W / 2 - 130, y: 340, w: 260, h: 56, label: 'RESUME', action: () => { state = 'racing'; } },
    { x: W / 2 - 130, y: 410, w: 260, h: 56, label: 'RESTART', action: () => startCountdown() },
  ];
  for (const b of buttons) {
    ctx.fillStyle = '#e8491d';
    roundRect(b.x, b.y, b.w, b.h, 10); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText(b.label, W / 2, b.y + 36);
  }
}

function drawFinished() {
  drawHUD();
  ctx.fillStyle = 'rgba(8,10,16,0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd23e';
  ctx.font = 'bold 52px system-ui, sans-serif';
  ctx.fillText('RACE COMPLETE', W / 2, 150);
  const order = finishOrder.length ? finishOrder : rankCars(cars);
  const panelW = 520, panelH = 60 + order.length * 46;
  panel(W / 2 - panelW / 2, 180, panelW, panelH);
  ctx.font = 'bold 20px system-ui, sans-serif';
  order.forEach((c, i) => {
    const y = 224 + i * 46;
    ctx.fillStyle = c.color.body;
    ctx.beginPath(); ctx.arc(W / 2 - panelW / 2 + 40, y - 7, 9, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}.  ${c.isPlayer ? 'YOU' : c.color.name}`, W / 2 - panelW / 2 + 62, y);
    ctx.textAlign = 'right';
    ctx.fillText(fmtTime(c.finishTime), W / 2 + panelW / 2 - 30, y);
    if (i === 0) {
      ctx.fillStyle = '#ffd23e';
      ctx.textAlign = 'left';
      ctx.fillText('🏆', W / 2 + panelW / 2 - 130, y);
    }
    ctx.textAlign = 'center';
  });
  ctx.fillStyle = '#e8ecf1';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText(`Your best lap ${fmtTime(player.bestLap)}`, W / 2, 180 + panelH + 34);
  buttons = [{
    x: W / 2 - 130, y: 180 + panelH + 56, w: 260, h: 56, label: 'RACE AGAIN',
    action: () => startCountdown(),
  }];
  const b = buttons[0];
  ctx.fillStyle = '#e8491d';
  roundRect(b.x, b.y, b.w, b.h, 10); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('↻  RACE AGAIN', W / 2, b.y + 36);
}

function render() {
  // Grass backdrop: fills any area the pre-rendered track layer does not cover.
  ctx.fillStyle = '#3f8f3a';
  ctx.fillRect(0, 0, W, H);
  // World transform.
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  ctx.drawImage(trackLayer.canvas, WORLD.minX - trackLayer.ox, WORLD.minY - trackLayer.oy);
  // Skid marks.
  ctx.strokeStyle = 'rgba(12,12,14,0.5)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const c of cars) {
    for (const t of c.trail) {
      ctx.globalAlpha = t.life * 0.55;
      ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  // Dust.
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life, 0, 1) * 0.5;
    ctx.fillStyle = '#c9b18a';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Cars: last place first so the leader draws on top.
  for (const c of [...rankCars(cars)].reverse()) drawCar(c);
  ctx.restore();

  if (state === 'title') drawTitle();
  else if (state === 'countdown') drawCountdown();
  else if (state === 'paused') drawPaused();
  else if (state === 'finished') drawFinished();
  else drawHUD();
}

// ---- Screenshot states (?shot=...) ----
function setupShot() {
  if (!SHOT) return;
  if (SHOT === 'start') {
    state = 'title';
    cam = { x: 1050, y: 520, zoom: 0.5 };
    camTarget = { ...cam };
  } else if (SHOT === 'race' || SHOT === 'overtake') {
    state = 'racing';
    raceTime = 78.4;
    // Player on lap 2, approaching the finish straight / hairpin.
    const idx = SHOT === 'race' ? spline.length - 26 : 198;
    const place = (car, sampleIdx, lat, speed, lap) => {
      const sp = spline[sampleIdx];
      const nx = -Math.sin(sp.angle), ny = Math.cos(sp.angle);
      car.x = sp.x + nx * lat;
      car.y = sp.y + ny * lat;
      car.angle = sp.angle;
      car.speed = speed;
      car.sample = sampleIdx;
      car.lastSample = sampleIdx;
      car.lap = lap;
      car.totalDist = (lap - 1) * TRACK_LENGTH + sp.dist;
      car.lapStart = raceTime - 71.2;
      car.bestLap = 74.6;
      car.lapTimes = [76.1];
    };
    place(player, idx, -12, 505, 2);
    place(cars[1], (idx + 26) % spline.length, 16, 520, 2); // just ahead
    place(cars[2], (idx - 34 + spline.length) % spline.length, 8, 470, 2); // alongside/behind
    place(cars[3], (idx - 90 + spline.length) % spline.length, -20, 455, 2);
    if (SHOT === 'race') {
      // Frame the checkered line ahead of the player.
      cam = { x: player.x + 330, y: player.y - 40, zoom: 0.78 };
      camTarget = { ...cam };
    } else {
      cam = { x: player.x + 60, y: player.y + 10, zoom: 0.8 };
      camTarget = { ...cam };
    }
    messages = [];
  } else if (SHOT === 'finish') {
    state = 'finished';
    raceTime = 236.8;
    const times = [232.4, 236.8, 241.5, 248.9];
    cars.forEach((c, i) => {
      c.finished = true;
      c.finishTime = times[i];
      c.bestLap = 72.8 + i * 1.7;
      c.lap = 4;
    });
    finishOrder = rankCars(cars);
    cam = { x: 1050, y: 520, zoom: 0.5 };
    camTarget = { ...cam };
  }
  render();
  window.__shotReady = true;
}

// ---- Main loop ----
let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  update(dt);
  updateCamera(dt);
  render();
  requestAnimationFrame(frame);
}

setupShot();
if (!SHOT) requestAnimationFrame(frame);
