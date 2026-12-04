import * as THREE from 'three';
import { mulberry32, gaussFn, rgbArr, smoothstep, elasticOut, radialTexture, flareTexture } from './util.js';

const TAU = Math.PI * 2;

/* Every look parameter lives here, so a later "random tree" version only has to
   produce a different object like this one. */
export const TREE_DEFAULTS = {
  seed: 1225,
  height: 4.25,
  radius: 1.62,
  turns: 5.4,
  flare: 0.42, // how far the bottom loop swings out past the cone
  ribbons: [
    { phase: 0, count: 9000, gain: 1.0, glow: 0x5b9bff, core: 0xc4ddff },
    { phase: Math.PI, count: 3600, gain: 0.4, glow: 0x86b4ff, core: 0xcfe2ff },
  ],
  dust: 8200,
  dustColor: 0xcfe2ff,
  sparkles: 170,
  sparkleColor: 0xf2f7ff,
  floaters: 340,
  floaterColor: 0xbcd8ff,
  hazeColor: 0x5f8fe6,
  haloColor: 0x9cc4ff, // halo round the star
  starColor: 0xffffff,
  accent: 0x8fc0ff, // pen tip, light on the snow, bursts
};

const VERT = /* glsl */ `
uniform float uTime, uGrow, uLag, uFlash, uProj;
attribute vec3 aColor;
attribute vec4 aData; // birth, size, seed, type (0 dust, 1 ribbon, 2 sparkle, 3 floater)
varying vec3 vColor;
varying float vAlpha;
varying float vType;
void main() {
  float birth = aData.x, size = aData.y, seed = aData.z, type = aData.w;
  vec3 p = position;
  float k;
  if (type > 2.5) {
    float rr = length(p.xz);
    float ang = atan(p.z, p.x) + uTime * (0.08 + 0.12 * fract(seed * 7.31));
    float yy = mod(p.y + uTime * (0.1 + 0.12 * fract(seed * 3.7)), 5.6);
    float wob = 1.0 + 0.08 * sin(uTime * 0.7 + seed * 30.0);
    p = vec3(cos(ang) * rr * wob, yy, sin(ang) * rr * wob);
    k = smoothstep(birth, birth + 0.25, uGrow) * smoothstep(0.0, 0.5, yy) * (1.0 - smoothstep(4.4, 5.6, yy));
  } else {
    // particles between uLag and uGrow are still flying into place; once the
    // finger stops, uLag catches up and the front settles instead of freezing mid-swirl
    float win = max(uGrow - uLag, 0.006);
    k = birth > uGrow ? 0.0 : clamp((uGrow - birth) / win, 0.0, 1.0);
  }
  if (k <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0; vColor = vec3(0.0); vType = 0.0;
    return;
  }
  float e = 1.0 - pow(1.0 - k, 3.0);
  if (type < 2.5) {
    // swirl in along the drawing direction, from slightly outside and above
    float a = (1.0 - e) * 1.5;
    float s = sin(a), c = cos(a);
    p.xz = mat2(c, s, -s, c) * p.xz * (1.0 + (1.0 - e) * 0.45);
    p.y += (1.0 - e) * 0.2;
  }
  p += 0.012 * vec3(sin(uTime * 1.3 + seed * 40.0), sin(uTime * 1.7 + seed * 23.0), cos(uTime * 1.1 + seed * 31.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw;
  if (type > 1.5 && type < 2.5) tw = 0.18 + 0.82 * pow(0.5 + 0.5 * sin(uTime * (0.9 + 2.2 * fract(seed * 5.3)) + seed * 20.0), 5.0);
  else tw = 0.72 + 0.28 * sin(uTime * (1.5 + 3.0 * fract(seed * 3.1)) + seed * 50.0);
  // newly drawn particles flare up, but only while the tree is actually growing
  float flash = type < 2.5 ? pow(1.0 - k, 1.5) * uFlash : 0.0;
  vAlpha = (type > 2.5 ? k : smoothstep(0.0, 0.3, k)) * tw * (1.0 + flash * 1.4);
  vColor = mix(aColor, vec3(1.0), flash * 0.6);
  vType = type;
  gl_PointSize = size * (1.0 + flash * 0.5) * uProj / -mv.z;
}`;

const FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vType;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d2 = dot(c, c) * 4.0;
  float a;
  if (vType > 1.5 && vType < 2.5) {
    vec2 q = abs(c) * 2.0;
    float spikes = exp(-q.x * 22.0) * exp(-q.y * 3.0) + exp(-q.y * 22.0) * exp(-q.x * 3.0);
    a = spikes * 0.85 + exp(-d2 * 16.0) + exp(-d2 * 3.5) * 0.18;
  } else {
    a = exp(-d2 * 4.5);
  }
  a *= vAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

export class LightTree {
  constructor(uProj, params = {}) {
    this.p = { ...TREE_DEFAULTS, ...params };
    this.group = new THREE.Group();
    this.grow = 0;
    this.target = 0;
    this.dGrow = 0;
    this.hand = 1; // spiral handedness follows the first circle the user draws
    this.spinBoost = 0;
    this.starOn = false;
    this.starT = 0;
    this.onComplete = null;
    this.lag = 0;
    this.uniforms = { uTime: { value: 0 }, uGrow: { value: 0 }, uLag: { value: 0 }, uFlash: { value: 0 }, uProj };
    this._tables();
    this._points();
    this._sprites();
  }

  ribbonR(s) {
    const p = this.p;
    const f = 1 + p.flare * Math.pow(Math.max(0, 1 - s / 0.17), 2);
    return p.radius * (1 - s) * f + 0.015;
  }

  ribbonAt(s, phase, out) {
    const p = this.p;
    const r = this.ribbonR(s);
    const th = phase - p.turns * TAU * s;
    out.x = r * Math.cos(th);
    out.y = p.height * s;
    out.z = r * Math.sin(th);
    return out;
  }

  /* Growth progress is a blend of height and ribbon length, so the wide bottom
     loops take a little longer to draw than the tight top ones. */
  _tables() {
    const N = 2048;
    this.N = N;
    const L = new Float32Array(N + 1);
    const a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
    this.ribbonAt(0, 0, a);
    for (let i = 1; i <= N; i++) {
      this.ribbonAt(i / N, 0, b);
      L[i] = L[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      a.x = b.x; a.y = b.y; a.z = b.z;
    }
    const tot = L[N];
    this.Lnorm = L.map((x) => x / tot);
    this.G = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) this.G[i] = 0.55 * this.Lnorm[i] + 0.45 * (i / N);
  }

  progressOf(s) {
    const f = Math.min(1, Math.max(0, s)) * this.N;
    const i = Math.min(this.N - 1, f | 0);
    const u = f - i;
    return this.G[i] * (1 - u) + this.G[i + 1] * u;
  }

  _invert(arr, v) {
    if (v <= 0) return 0;
    if (v >= 1) return 1;
    let lo = 0, hi = this.N;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] <= v) lo = mid; else hi = mid;
    }
    const u = (v - arr[lo]) / Math.max(1e-9, arr[hi] - arr[lo]);
    return (lo + u) / this.N;
  }

  sOfProgress(g) { return this._invert(this.G, g); }
  sOfLength(u) { return this._invert(this.Lnorm, u); }

  _points() {
    const p = this.p;
    const rnd = mulberry32(p.seed);
    const gauss = gaussFn(rnd);
    const cap = p.ribbons.reduce((s, r) => s + r.count, 0) + p.dust + p.sparkles + 40 + p.floaters;
    const pos = new Float32Array(cap * 3), col = new Float32Array(cap * 3), dat = new Float32Array(cap * 4);
    let n = 0;
    const push = (x, y, z, birth, size, type, c, gain) => {
      pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = z;
      col[n * 3] = c[0] * gain; col[n * 3 + 1] = c[1] * gain; col[n * 3 + 2] = c[2] * gain;
      dat[n * 4] = birth; dat[n * 4 + 1] = size; dat[n * 4 + 2] = rnd(); dat[n * 4 + 3] = type;
      n++;
    };
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const white = [1, 1, 1];
    const tmp = { x: 0, y: 0, z: 0 };

    // spiral ribbons: bright core, soft blue glow, and a dusting that falls off the lower edge
    for (const R of p.ribbons) {
      const cGlow = rgbArr(R.glow), cCore = rgbArr(R.core);
      for (let k = 0; k < R.count; k++) {
        const s = this.sOfLength(rnd());
        this.ribbonAt(s, R.phase, tmp);
        const th = R.phase - p.turns * TAU * s;
        const rx = Math.cos(th), rz = Math.sin(th);
        const kind = rnd();
        let dr, dy, size, c, gain;
        let birth = this.progressOf(s);
        if (kind < 0.5) {
          dr = gauss() * 0.02; dy = gauss() * 0.026;
          size = 0.045 + rnd() * 0.035; c = mix(cGlow, cCore, 0.7); gain = 0.62 * R.gain;
        } else if (kind < 0.78) {
          dr = gauss() * 0.07; dy = gauss() * 0.06;
          size = 0.11 + rnd() * 0.09; c = cGlow; gain = 0.26 * R.gain;
        } else {
          dr = gauss() * 0.05 - 0.015; dy = -Math.pow(rnd(), 1.7) * 0.46 - 0.02;
          size = 0.022 + rnd() * 0.035; c = mix(cGlow, white, 0.45); gain = 0.5 * R.gain;
          birth += 0.012 + rnd() * 0.02;
        }
        push(tmp.x + rx * dr, Math.max(0.02, tmp.y + dy), tmp.z + rz * dr, birth, size, 1, c, gain);
      }
    }

    // fine dust filling the cone, a little denser along the ribbon so the swirl reads
    const cDust = rgbArr(p.dustColor);
    for (let k = 0; k < p.dust; k++) {
      let s = 0, th = 0;
      for (let tries = 0; tries < 6; tries++) {
        s = 1 - Math.sqrt(1 - rnd() * 0.985);
        th = rnd() * TAU;
        const near = 0.5 + 0.5 * Math.cos(th + p.turns * TAU * s);
        if (rnd() < 0.35 + 0.65 * near * near) break;
      }
      const rr = p.radius * (1 - s) * (0.2 + 0.8 * Math.pow(rnd(), 0.45));
      const y = Math.max(0.02, p.height * s + gauss() * 0.025);
      push(Math.cos(th) * rr, y, Math.sin(th) * rr, this.progressOf(s) + 0.015 + rnd() * 0.03, 0.02 + rnd() * 0.03, 0, cDust, 0.18 + rnd() * 0.3);
    }

    // four-point sparkles on and around the cone
    const cSp = rgbArr(p.sparkleColor);
    for (let k = 0; k < p.sparkles; k++) {
      const s = Math.pow(rnd(), 0.85) * 0.96;
      const th = rnd() * TAU;
      const rr = p.radius * (1 - s) * (0.8 + rnd() * 0.45);
      push(Math.cos(th) * rr, p.height * s, Math.sin(th) * rr, this.progressOf(s) + 0.02, 0.09 + Math.pow(rnd(), 3) * 0.38, 2, cSp, 0.75 + rnd() * 0.25);
    }
    for (let k = 0; k < 40; k++) {
      const s = 0.72 + rnd() * 0.3;
      const th = rnd() * TAU;
      const rr = 0.2 + rnd() * 0.9;
      push(Math.cos(th) * rr, p.height * s + rnd() * 0.6, Math.sin(th) * rr, 0.9 + rnd() * 0.1, 0.06 + rnd() * 0.14, 2, cSp, 0.8);
    }

    // motes drifting up around the tree
    const cFl = rgbArr(p.floaterColor);
    for (let k = 0; k < p.floaters; k++) {
      const th = rnd() * TAU;
      const rr = 0.5 + Math.pow(rnd(), 0.6) * 2.6;
      push(Math.cos(th) * rr, rnd() * 5.6, Math.sin(th) * rr, 0.1 + rnd() * 0.6, 0.025 + rnd() * 0.035, 3, cFl, 0.5);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, n * 3), 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col.subarray(0, n * 3), 3));
    geo.setAttribute('aData', new THREE.BufferAttribute(dat.subarray(0, n * 4), 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.group.add(this.points);
    this.count = n;
  }

  _sprites() {
    const p = this.p;
    const glowTex = radialTexture(128, [
      [0, 'rgba(255,255,255,1)'], [0.18, 'rgba(210,230,255,0.55)'], [0.5, 'rgba(140,185,255,0.12)'], [1, 'rgba(0,0,0,0)'],
    ]);
    const hazeTex = radialTexture(256, [
      [0, 'rgba(255,255,255,0.9)'], [0.35, 'rgba(255,255,255,0.35)'], [0.7, 'rgba(255,255,255,0.08)'], [1, 'rgba(0,0,0,0)'],
    ]);
    const flare = flareTexture(512);
    const add = (map, color, opacity) => new THREE.SpriteMaterial({
      map, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });

    this.haze = new THREE.Sprite(add(hazeTex, p.hazeColor, 0));
    this.haze.scale.set(5.4, 7.0, 1);
    this.haze.position.set(0, p.height * 0.42, 0);
    this.haze.renderOrder = 3;

    this.starHalo = new THREE.Sprite(add(glowTex, p.haloColor, 0));
    this.starHalo.position.set(0, p.height + 0.14, 0);
    this.star = new THREE.Sprite(add(flare, p.starColor, 1));
    this.star.position.copy(this.starHalo.position);
    this.star.scale.setScalar(0.001);
    this.star.renderOrder = 6;
    this.starHalo.renderOrder = 5;

    // the glowing "pen tip" that draws the spiral
    this.head = new THREE.Group();
    this.headGlow = new THREE.Sprite(add(glowTex, p.accent, 0.9));
    this.headGlow.scale.setScalar(0.6);
    this.headFlare = new THREE.Sprite(add(flare, 0xffffff, 0.9));
    this.headFlare.scale.setScalar(0.55);
    this.head.add(this.headGlow, this.headFlare);
    this.head.renderOrder = 6;

    this.group.add(this.haze, this.starHalo, this.star, this.head);
  }

  dispose() {
    this.group.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
    for (const s of [this.haze, this.starHalo, this.star, this.headGlow, this.headFlare]) {
      s.material.map?.dispose();
      s.material.dispose();
    }
  }

  /** world position of the star (for bursts) */
  starWorld(out = new THREE.Vector3()) {
    return this.group.localToWorld(out.copy(this.star.position));
  }

  headWorld(out = new THREE.Vector3()) {
    return this.group.localToWorld(out.copy(this.head.position));
  }

  get glow() {
    return smoothstep(0, 1, this.grow);
  }

  addGrowth(dg, dir = 0) {
    if (dir && this.target < 0.015 && this.grow < 0.015) {
      this.hand = dir > 0 ? 1 : -1;
      this.group.scale.x = this.hand;
    }
    this.target = Math.min(1, this.target + dg);
  }

  addSpin(dAng) {
    this.spinBoost = Math.max(-3, Math.min(3, this.spinBoost + dAng * 0.9));
  }

  reset() {
    this.target = 0;
  }

  update(dt, t) {
    const prev = this.grow;
    const rate = this.target < this.grow ? 2.4 : 3.2;
    this.grow += (this.target - this.grow) * (1 - Math.exp(-rate * dt));
    if (Math.abs(this.target - this.grow) < 5e-4) this.grow = this.target;
    this.dGrow = this.grow - prev;
    this.lag += (this.grow - this.lag) * (1 - Math.exp(-dt * 6));
    if (this.lag > this.grow) this.lag = this.grow;
    this.uniforms.uGrow.value = this.grow;
    this.uniforms.uLag.value = this.lag;
    this.uniforms.uFlash.value = Math.min(1, (this.grow - this.lag) / 0.025);
    this.uniforms.uTime.value = t;

    this.spinBoost *= Math.exp(-dt * 1.1);
    this.group.rotation.y += (0.16 * this.hand + this.spinBoost) * dt;

    // pen tip
    const s = this.sOfProgress(Math.min(this.grow, 0.9999));
    this.ribbonAt(s, 0, this.head.position);
    this.head.position.y = Math.max(0.05, this.head.position.y);
    const drawing = this.dGrow > 1e-4;
    const pulse = 0.75 + 0.25 * Math.sin(t * 3.2);
    const headVis = this.grow < 0.985 ? 1 : Math.max(0, 1 - (this.grow - 0.985) / 0.015);
    const k = (drawing ? 1.0 : pulse) * headVis;
    this.headGlow.material.opacity = 0.85 * headVis;
    this.headGlow.scale.setScalar(0.55 * k + 0.1);
    this.headFlare.scale.setScalar((drawing ? 0.75 : 0.45 + 0.12 * pulse) * headVis + 0.001);
    this.headFlare.material.rotation = t * 0.6;

    // atmosphere
    this.haze.material.opacity = 0.15 * smoothstep(0.05, 0.8, this.grow);

    // star
    if (!this.starOn && this.grow > 0.985) {
      this.starOn = true;
      this.starT = 0;
      this.onComplete?.();
    }
    if (this.starOn && this.target < 0.9) this.starOn = false;
    this.starT += dt;
    let sc;
    if (this.starOn) sc = elasticOut(Math.min(1, this.starT / 1.1)) * (1 + 0.05 * Math.sin(t * 2.1));
    else sc = Math.max(0, this.star.scale.x / 1.7 - dt * 2.5);
    this.star.scale.setScalar(Math.max(0.001, sc * 1.7));
    this.star.material.rotation = 0.04 * Math.sin(t * 0.5);
    this.starHalo.scale.setScalar(Math.max(0.001, sc * 3.4));
    this.starHalo.material.opacity = 0.32 * Math.min(1, sc) * (0.85 + 0.15 * Math.sin(t * 1.7));
  }
}
