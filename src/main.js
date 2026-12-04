import * as THREE from 'three';
import { createWorld } from './world.js';
import { LightTree } from './tree.js';
import { Snow } from './snow.js';
import { Gifts } from './gifts.js';
import { Sparks } from './fx.js';
import { CircleDetector, TUNING } from './circle-detector.js';
import { PRESETS, randomTree } from './presets.js';
import { clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;

/* ---------- renderer, camera ---------- */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 1500);
const CAM = { dist: 10.4, height: 1.6, targetY: 2.7 };
const camBase = new THREE.Vector3(0, CAM.height, CAM.dist);
const camTarget = new THREE.Vector3(0, CAM.targetY, 0);
const uProj = { value: 800 };

/* ---------- world ---------- */
const world = createWorld(scene, uProj);
let tree = null;
const dyingTrees = [];
const fx = new Sparks(scene, uProj);
const snow = new Snow(scene, world.groundAt, uProj);
const gifts = new Gifts(scene, world.heightAt, fx);

scene.add(new THREE.HemisphereLight(0xc4d2f2, 0x2a3354, 1.4));
const moon = new THREE.DirectionalLight(0xd6e0ff, 1.1);
moon.position.set(-6, 8, -10);
const fill = new THREE.DirectionalLight(0xffe4cc, 1.5);
fill.position.set(2, 3, 10);
const treeLight = new THREE.PointLight(0x8fc0ff, 0, 9, 1.4);
treeLight.position.set(0, 1.3, 0);
scene.add(moon, fill, treeLight);

/* ---------- overlay (pointer trails and gift ripples) ---------- */
const overlay = $('overlay');
const octx = overlay.getContext('2d');
let W = 1, H = 1, odpr = 1;

function frameCamera() {
  const portrait = camera.aspect < 0.9;
  // Match the bottom controls layout on short phone screens.
  const shortLandscape = W > H && W <= 1100 && H <= 500;
  camera.fov = portrait ? 50 : 38;
  camTarget.y = portrait ? 1.2 : CAM.targetY;
  if (shortLandscape) {
    const stackedControls = W < 640;
    camera.fov = stackedControls ? 52 : 38;
    camTarget.y = stackedControls ? 0.9 : 1.9;
  }
  const halfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  let d = CAM.dist;
  const needHalfWidth = portrait ? 2.4 : 3.0;
  if (halfV * camera.aspect * d < needHalfWidth) d = needHalfWidth / (halfV * camera.aspect);
  camBase.set(0, CAM.height + (d - CAM.dist) * 0.1, d);
}

function setProj(bufferHeight) {
  uProj.value = bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}

function resize() {
  W = window.innerWidth;
  H = window.innerHeight;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  frameCamera();
  camera.updateProjectionMatrix();
  setProj(H * pixelRatio);
  odpr = Math.min(window.devicePixelRatio || 1, 2);
  overlay.width = Math.round(W * odpr);
  overlay.height = Math.round(H * odpr);
}
window.addEventListener('resize', resize);
resize();

const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const ndc = new THREE.Vector2();
/** screen point (0..1) to a world point on the vertical plane z = zPlane */
function screenToWorld(sx, sy, zPlane, out = new THREE.Vector3()) {
  ndc.set(sx * 2 - 1, -(sy * 2 - 1));
  ray.setFromCamera(ndc, camera);
  plane.constant = -zPlane;
  if (!ray.ray.intersectPlane(plane, out)) out.set(0, 2, zPlane);
  return out;
}

/* ---------- state ---------- */
const state = {
  intro: true,
  autoGrow: true, // attract mode behind the intro card
  snowDemo: 0,
  keys: {},
  ripples: [],
  mouseTrail: [],
  mouseRotT: -9,
  pointer: { x: 0.5, y: 0.5 },
  parallax: 0,
  trailAcc: 0,
  greetingTimer: 0,
  styleIdx: 0,
  auto: null, // autoplay timeline, null when off
};
const tmpV = new THREE.Vector3();

/* ---------- toast & greeting ---------- */
let toastTimer = 0;
function toast(msg, ms = 3200) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  if (ms > 0) toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function showGreeting() {
  $('greeting').classList.add('show');
  clearTimeout(state.greetingTimer);
  state.greetingTimer = setTimeout(() => $('greeting').classList.remove('show'), 9000);
}
function hideGreeting() {
  clearTimeout(state.greetingTimer);
  $('greeting').classList.remove('show');
}

function onComplete() {
  fx.emit(tree.starWorld(tmpV), {
    count: 150, speed: 2.6, color: 0xffffff, color2: tree.p.accent, size: 0.08, sizeVar: 0.1,
    life: 1.3, lifeVar: 0.9, gravity: 0.25, drag: 1.2,
  });
  if (!state.intro) showGreeting();
}

/* ---------- tree styles ---------- */
const row = $('stylesRow');
PRESETS.forEach((p, i) => {
  const b = document.createElement('button');
  b.className = 'sw';
  b.title = p.name;
  b.style.background = `radial-gradient(circle at 35% 35%, ${p.swatch[1]}, ${p.swatch[0]} 70%)`;
  b.addEventListener('click', () => { pickStyle(i); });
  row.appendChild(b);
});
const dice = document.createElement('button');
dice.className = 'sw dice';
dice.title = '随机生成一棵';
dice.textContent = '🎲';
dice.addEventListener('click', () => pickStyle(-1));
row.appendChild(dice);

/** swap in a new tree; the old one dissolves while the new one starts from the ground */
function setTree(params, label, idx) {
  const rotY = tree ? tree.group.rotation.y : 0;
  if (tree) { tree.reset(); dyingTrees.push(tree); }
  tree = new LightTree(uProj, params);
  tree.group.position.y = 0.26;
  tree.group.rotation.y = rotY;
  tree.onComplete = onComplete;
  scene.add(tree.group);
  world.setTreeColor(tree.p.accent);
  treeLight.color.set(tree.p.accent);
  state.styleIdx = idx;
  $('styleName').textContent = label;
  [...row.children].forEach((b, i) => b.classList.toggle('on', i === (idx < 0 ? PRESETS.length : idx)));
  hideGreeting();
}

/** idx >= 0: preset, -1: random (optionally from a given seed) */
function pickStyle(idx, seed) {
  if (idx >= 0) {
    setTree(PRESETS[idx].params, PRESETS[idx].name, idx);
    history.replaceState(null, '', location.pathname + location.search);
  } else {
    const s = seed ?? Math.floor(Math.random() * 99999);
    setTree(randomTree(s), `随机 No.${s}`, -1);
    history.replaceState(null, '', `#seed=${s}`);
  }
  gifts.clear();
  if (!state.auto) state.autoGrow = true;
  else state.auto = { phase: 'grow', t: 0, gifts: 0 };
}

const hashSeed = /seed=(\d+)/.exec(location.hash);
if (hashSeed) pickStyle(-1, +hashSeed[1]); else pickStyle(0);

/* ---------- actions ---------- */
const cardTimers = {};
function flashCard(name, ms = 450) {
  const el = document.querySelector(`.g-card[data-g="${name}"]`);
  if (!el) return;
  el.classList.add('active');
  clearTimeout(cardTimers[name]);
  cardTimers[name] = setTimeout(() => el.classList.remove('active'), ms);
}

function dropGift(sx, sy) {
  const from = screenToWorld(sx, sy, 1.1);
  from.x = clamp(from.x, -3.6, 3.6);
  from.y = clamp(from.y, 0.7, 5.2);
  const side = sx < 0.42 ? -1 : sx > 0.58 ? 1 : 0;
  gifts.spawn(from, side);
  if (Math.random() < 0.4) {
    const second = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.15, 0));
    setTimeout(() => gifts.spawn(second, side), 150);
  }
  state.ripples.push({ x: sx * W, y: sy * H, t: performance.now() / 1000 });
  flashCard('gift');
}

function resetAll() {
  setAuto(false);
  tree.reset();
  gifts.clear();
  state.autoGrow = false;
  hideGreeting();
}

function setAuto(on) {
  state.auto = on ? { phase: 'grow', t: 0, gifts: 0 } : null;
  if (!on) state.autoGrow = false;
  $('btnAuto').classList.toggle('on', on);
  $('btnAuto').textContent = on ? '❚❚ 停止播放' : '▶ 自动播放';
}

function begin(auto) {
  state.intro = false;
  state.autoGrow = false;
  $('intro').classList.add('hide');
  document.body.classList.add('started');
  hideGreeting();
  if (auto) {
    setAuto(true);
    if (tree.target >= 1) state.auto = { phase: 'snow', t: 0, gifts: 0 };
  } else {
    tree.reset();
    toast('按住鼠标在画面上画圈，让树长出来', 4200);
  }
}

/* autoplay: grow, snow, gifts, admire, then dissolve into the next style */
function runAuto(dt) {
  const a = state.auto;
  a.t += dt;
  if (a.phase === 'grow') {
    if (tree.target < 1) tree.addGrowth(dt * 0.16, 1);
    else if (tree.grow > 0.99) { a.phase = 'snow'; a.t = 0; state.snowDemo = 4.5; }
  } else if (a.phase === 'snow' && a.t > 2.5) {
    a.phase = 'gifts'; a.t = 0;
  } else if (a.phase === 'gifts') {
    if (a.t > 0.5) { a.t = 0; a.gifts++; dropGift(0.25 + Math.random() * 0.5, 0.25 + Math.random() * 0.15); }
    if (a.gifts >= 6) { a.phase = 'hold'; a.t = 0; }
  } else if (a.phase === 'hold' && a.t > 6) {
    gifts.clear();
    const next = state.styleIdx < 0 || state.styleIdx + 1 >= PRESETS.length ? (state.styleIdx === -1 ? 0 : -1) : state.styleIdx + 1;
    pickStyle(next);
  }
}

$('btnStartAuto').addEventListener('click', () => begin(true));
$('btnStartMouse').addEventListener('click', () => begin(false));
$('btnAuto').addEventListener('click', () => setAuto(!state.auto));
$('btnReset').addEventListener('click', resetAll);
$('btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});
document.querySelectorAll('.g-card').forEach((el) => {
  el.addEventListener('click', () => {
    const g = el.dataset.g;
    if (g === 'grow') {
      if (tree.target >= 1) resetAll();
      setTimeout(() => { state.autoGrow = true; }, tree.grow > 0.05 ? 900 : 0);
    } else if (g === 'snow') {
      state.snowDemo = 5;
    } else if (g === 'gift') {
      dropGift(0.3 + Math.random() * 0.4, 0.3 + Math.random() * 0.15);
    }
  });
});

/* ---------- pointer and keyboard controls ---------- */
const mouseCircle = new CircleDetector(TUNING);
let mouseDown = null;
canvas.addEventListener('pointerdown', (e) => {
  if (state.auto && !state.intro) setAuto(false);
  mouseDown = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
  mouseCircle.reset();
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  state.pointer.x = e.clientX / W;
  state.pointer.y = e.clientY / H;
  if (!mouseDown) return;
  mouseDown.moved = Math.max(mouseDown.moved, Math.hypot(e.clientX - mouseDown.x, e.clientY - mouseDown.y));
  const unit = Math.min(W, H) * 0.12;
  const t = performance.now() / 1000;
  const d = mouseCircle.push(e.clientX / unit, e.clientY / unit, t);
  state.mouseTrail.push({ x: e.clientX, y: e.clientY, t });
  if (d) {
    tree.addGrowth(Math.abs(d) / TAU / TUNING.turnsToGrow, Math.sign(d));
    tree.addSpin(d * 0.6);
    state.mouseRotT = t;
  }
});
const endPointer = (e) => {
  if (mouseDown && mouseDown.moved < 8 && performance.now() - mouseDown.t < 300 && !state.intro) {
    dropGift(e.clientX / W, e.clientY / H);
  }
  mouseDown = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', () => { mouseDown = null; });

window.addEventListener('keydown', (e) => {
  if (state.intro) return;
  if (e.code === 'KeyS') state.keys.s = true;
  if (e.code === 'KeyG') state.keys.g = true;
  if (e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); dropGift(0.25 + Math.random() * 0.5, 0.25 + Math.random() * 0.2); }
  if (e.code === 'KeyR') resetAll();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyS') state.keys.s = false;
  if (e.code === 'KeyG') state.keys.g = false;
});

/* ---------- overlay drawing ---------- */
function drawTrail(tr, t, life) {
  if (tr.length < 2) return;
  octx.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < tr.length; i++) {
      const a = 1 - (t - tr[i].t) / life;
      if (a <= 0) continue;
      octx.strokeStyle = pass === 0 ? `rgba(110,160,255,${a * 0.16})` : `rgba(220,236,255,${a * 0.7})`;
      octx.lineWidth = pass === 0 ? 4 + a * 12 : 0.8 + a * 2.4;
      octx.beginPath();
      octx.moveTo(tr[i - 1].x, tr[i - 1].y);
      octx.lineTo(tr[i].x, tr[i].y);
      octx.stroke();
    }
  }
}

function drawOverlay() {
  octx.setTransform(odpr, 0, 0, odpr, 0, 0);
  octx.clearRect(0, 0, W, H);
  octx.globalCompositeOperation = 'lighter';
  const mt = state.mouseTrail;
  const tm = performance.now() / 1000;
  while (mt.length && tm - mt[0].t > 0.5) mt.shift();
  drawTrail(mt, tm, 0.5);
  state.ripples = state.ripples.filter((r) => tm - r.t < 0.6);
  for (const r of state.ripples) {
    const k = (tm - r.t) / 0.6;
    octx.strokeStyle = `rgba(255,222,232,${(1 - k) * 0.8})`;
    octx.lineWidth = 2 * (1 - k) + 0.5;
    octx.beginPath(); octx.arc(r.x, r.y, 8 + k * 46, 0, TAU); octx.stroke();
  }
  octx.globalCompositeOperation = 'source-over';
}

/* ---------- UI sync ---------- */
const ui = { pct: '', grow: false, snow: false };
function syncUI(t, sprinkling) {
  const pct = `${Math.round(tree.target * 100)}%`;
  if (pct !== ui.pct) {
    ui.pct = pct;
    $('growPct').textContent = pct;
    $('growBar').style.width = pct;
  }
  const rotating = t - state.mouseRotT < 0.25 || state.autoGrow || state.keys.g || state.auto?.phase === 'grow';
  if (rotating !== ui.grow) { ui.grow = rotating; document.querySelector('.g-card[data-g="grow"]').classList.toggle('active', rotating); }
  if (sprinkling !== ui.snow) { ui.snow = sprinkling; document.querySelector('.g-card[data-g="snow"]').classList.toggle('active', sprinkling); }
}

/* ---------- main loop ---------- */
let last = performance.now();
const t0 = last;
let ftAvg = 16, perfCheck = 0;

function frame(now = performance.now()) {
  const rawDt = (now - last) / 1000;
  last = now;
  const dt = Math.min(0.05, Math.max(0, rawDt));
  const t = (now - t0) / 1000;

  if (state.auto && !state.intro) runAuto(dt);
  if (state.autoGrow) {
    if (tree.target < 1) tree.addGrowth(dt * 0.17, 1);
    else if (!state.intro) state.autoGrow = false;
  }
  if (state.keys.g) tree.addGrowth(dt * 0.25, 1);

  // Snow is activated by the S key, the snow card, or autoplay.
  const sprinkling = Boolean(state.keys.s || state.snowDemo > 0);
  state.snowDemo = Math.max(0, state.snowDemo - dt);
  snow.level = sprinkling ? Math.min(1, snow.level + dt * 0.55) : Math.max(0, snow.level - dt * 0.035);

  // sparkles left behind by the pen tip
  if (tree.dGrow > 2e-4) {
    state.trailAcc += dt * 50;
    while (state.trailAcc >= 1) {
      state.trailAcc -= 1;
      fx.emit(tree.headWorld(tmpV), {
        count: 1, speed: 0.25, up: 0.05, color: 0xffffff, color2: tree.p.accent, size: 0.05, sizeVar: 0.06,
        life: 0.9, lifeVar: 0.6, gravity: 0.15, drag: 0.8, spread: 0.04,
      });
    }
  }

  tree.update(dt, t);
  for (let i = dyingTrees.length - 1; i >= 0; i--) {
    const d = dyingTrees[i];
    d.update(dt, t);
    if (d.grow <= 0.002) { d.dispose(); dyingTrees.splice(i, 1); }
  }
  snow.update(dt, t);
  gifts.update(dt);
  fx.update(dt);
  treeLight.intensity = 6 * tree.glow;

  // gentle camera drift + parallax toward the pointer
  const px = state.pointer.x;
  state.parallax += ((px - 0.5) * 2 - state.parallax) * (1 - Math.exp(-dt * 1.5));
  camera.position.set(
    camBase.x + Math.sin(t * 0.07) * 0.3 + state.parallax * 0.35,
    camBase.y + Math.sin(t * 0.11) * 0.05,
    camBase.z,
  );
  camera.lookAt(camTarget);
  world.update(t, tree.glow, camera.position);

  renderer.render(scene, camera);
  drawOverlay();
  syncUI(t, sprinkling);

  // drop resolution if the machine struggles
  if (document.visibilityState === 'visible' && rawDt < 0.25) {
    ftAvg = ftAvg * 0.95 + rawDt * 1000 * 0.05;
    perfCheck += dt;
    if (perfCheck > 3) {
      perfCheck = 0;
      if (ftAvg > 30 && pixelRatio > 0.75) { pixelRatio = Math.max(0.75, pixelRatio - 0.25); resize(); }
    }
  }
}
renderer.setAnimationLoop(frame);
