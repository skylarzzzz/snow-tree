import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, createNoise2D, smoothstep, srgb, rgbArr } from './util.js';

/* Blue-hour snowfield: a dark enough sky for the light tree to glow against,
   misty horizon, rolling dunes that grow into far hills. */
export const SKY = {
  zenith: 0x0a1130,
  mid: 0x1f2d55,
  horizon: 0x7686ad,
  glow: 0xa9bce6,
};
const SNOW_LIT = 0xaab9dc;
const SNOW_SHADE = 0x27335c;
const FOG_K = 0.0078;
const MOON = new THREE.Vector3(-0.35, 0.42, -0.84).normalize();

const FOG_GLSL = /* glsl */ `
uniform vec3 uFog; uniform float uFogK;
vec3 applyFog(vec3 col, float depth, float wy) {
  float f = 1.0 - exp(-depth * uFogK);
  f *= 1.0 - 0.32 * smoothstep(6.0, 40.0, wy);
  return mix(col, uFog, clamp(f, 0.0, 1.0));
}`;

export function createWorld(scene, uProj) {
  const rnd = mulberry32(20261224);
  const noise = createNoise2D(rnd);
  const fbm = (x, z, oct = 4) => {
    let a = 0.5, f = 1, s = 0;
    for (let i = 0; i < oct; i++) { s += a * noise(x * f, z * f); f *= 2.03; a *= 0.5; }
    return s;
  };

  function heightAt(x, z) {
    const r = Math.hypot(x, z);
    // the tree stands on a soft mound
    let h = 0.2 * Math.exp(-(r * r) / (2 * 3.0 * 3.0));
    // dunes, calmer in the foreground so nothing hides the tree
    const near = smoothstep(5, 18, r);
    const calm = 1 - 0.75 * smoothstep(-3, 6, z) * (1 - smoothstep(14, 28, r));
    h += near * calm * fbm(x * 0.042 + 3.1, z * 0.042 - 1.7) * 2.6;
    // rolling hills in the middle distance
    const mid = smoothstep(24, 70, r);
    h += mid * (fbm(x * 0.016 - 7.3, z * 0.016 + 2.2, 3) * 0.5 + 0.5) * 7.5;
    // long low ridges at the horizon
    const far = smoothstep(110, 260, r);
    h += far * (fbm(x * 0.006 + 11.0, z * 0.006 - 5.0, 3) * 0.5 + 0.55) * 24.0;
    return h;
  }

  // height grid for cheap per-flake landing tests
  const GN = 192, EXT = 48;
  const grid = new Float32Array(GN * GN);
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      grid[j * GN + i] = heightAt(-EXT + (2 * EXT * i) / (GN - 1), -EXT + (2 * EXT * j) / (GN - 1));
    }
  }
  function groundAt(x, z) {
    const fx = ((x + EXT) / (2 * EXT)) * (GN - 1), fz = ((z + EXT) / (2 * EXT)) * (GN - 1);
    if (fx < 0 || fz < 0 || fx >= GN - 1 || fz >= GN - 1) return 0;
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const a = grid[j * GN + i], b = grid[j * GN + i + 1];
    const c = grid[(j + 1) * GN + i], d = grid[(j + 1) * GN + i + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  const sky = makeSky();
  const terrain = makeTerrain(heightAt);
  const pines = makePines(heightAt, rnd, noise);
  const glitter = makeGlitter(heightAt, rnd, uProj);
  scene.add(sky.mesh, terrain.mesh, pines.mesh, glitter.points);

  return {
    heightAt,
    setTreeColor(hex) { terrain.uniforms.uTreeCol.value.copy(srgb(hex)); },
    groundAt,
    update(t, treeGlow, camPos) {
      sky.uniforms.uTime.value = t;
      sky.mesh.position.copy(camPos);
      terrain.uniforms.uTreeGlow.value = treeGlow;
      terrain.uniforms.uCamPos.value.copy(camPos);
      glitter.uniforms.uTime.value = t;
      glitter.uniforms.uTreeGlow.value = treeGlow;
    },
  };
}

function makeSky() {
  const uniforms = {
    uZenith: { value: srgb(SKY.zenith) },
    uMid: { value: srgb(SKY.mid) },
    uHorizon: { value: srgb(SKY.horizon) },
    uGlow: { value: srgb(SKY.glow) },
    uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uMid, uHorizon, uGlow;
      uniform float uTime;
      varying vec3 vDir;
      float hash13(vec3 p3) {
        p3 = fract(p3 * 0.1031);
        p3 += dot(p3, p3.zyx + 31.32);
        return fract((p3.x + p3.y) * p3.z);
      }
      void main() {
        vec3 d = normalize(vDir);
        float e = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.26, e));
        col = mix(col, uZenith, smoothstep(0.2, 0.85, e));
        // faint glow on the horizon behind the tree
        vec3 hz = normalize(vec3(d.x, 0.0, d.z) + 1e-5);
        float back = max(dot(hz, vec3(0.0, 0.0, -1.0)), 0.0);
        col += uGlow * pow(back, 5.0) * exp(-max(e, 0.0) * 10.0) * 0.16;
        // stars
        if (e > 0.03) {
          vec3 p = d * 260.0;
          vec3 id = floor(p);
          vec3 f = fract(p) - 0.5;
          float h = hash13(id);
          if (h > 0.990) {
            vec3 o = vec3(hash13(id + 11.1), hash13(id + 23.7), hash13(id + 37.3)) - 0.5;
            float s = smoothstep(0.16, 0.0, length(f - o * 0.5));
            float tw = 0.55 + 0.45 * sin(uTime * (0.8 + 2.5 * hash13(id + 5.0)) + h * 300.0);
            col += vec3(0.82, 0.88, 1.0) * s * tw * smoothstep(0.03, 0.35, e) * (0.35 + 0.85 * hash13(id + 71.0));
          }
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

function makeTerrain(heightAt) {
  // polar grid: dense near the tree, sparse at the horizon
  const RINGS = 150, SEGS = 256, RMAX = 560, K = 5.0;
  const pos = new Float32Array((RINGS + 1) * SEGS * 3);
  let k = 0;
  for (let i = 0; i <= RINGS; i++) {
    const r = (RMAX * (Math.exp((K * i) / RINGS) - 1)) / (Math.exp(K) - 1);
    for (let j = 0; j < SEGS; j++) {
      const a = ((j + (i % 2) * 0.5) / SEGS) * Math.PI * 2;
      const x = r * Math.cos(a), z = r * Math.sin(a);
      pos[k++] = x; pos[k++] = heightAt(x, z); pos[k++] = z;
    }
  }
  const idx = new Uint32Array(RINGS * SEGS * 6);
  let q = 0;
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      const a = i * SEGS + j, b = i * SEGS + ((j + 1) % SEGS);
      const c = (i + 1) * SEGS + j, d = (i + 1) * SEGS + ((j + 1) % SEGS);
      idx[q++] = a; idx[q++] = b; idx[q++] = c;
      idx[q++] = b; idx[q++] = d; idx[q++] = c;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();

  const uniforms = {
    uLit: { value: srgb(SNOW_LIT) },
    uShade: { value: srgb(SNOW_SHADE) },
    uTreeCol: { value: srgb(0x6fa6ff) },
    uMoon: { value: MOON.clone() },
    uCamPos: { value: new THREE.Vector3() },
    uFog: { value: srgb(SKY.horizon) },
    uFogK: { value: FOG_K },
    uTreeGlow: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vW; varying vec3 vN; varying float vDepth;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * w;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLit, uShade, uTreeCol, uMoon, uCamPos;
      uniform float uTreeGlow;
      ${FOG_GLSL}
      varying vec3 vW; varying vec3 vN; varying float vDepth;
      void main() {
        vec3 n = normalize(vN);
        float diff = smoothstep(-0.3, 0.95, dot(n, uMoon));
        vec3 col = mix(uShade, uLit, diff);
        vec3 v = normalize(uCamPos - vW);
        col += vec3(0.09, 0.12, 0.2) * pow(1.0 - max(dot(n, v), 0.0), 4.0);
        float d2 = dot(vW.xz, vW.xz);
        col += uTreeCol * uTreeGlow * (0.36 * exp(-d2 / 6.0) + 0.13 * exp(-d2 / 40.0));
        gl_FragColor = vec4(applyFog(col, vDepth, vW.y), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

function makePines(heightAt, rnd, noise) {
  const dark = rgbArr(0x27335a), snow = rgbArr(0x95a5cb);
  const parts = [];
  let placed = 0;
  for (let tries = 0; placed < 170 && tries < 8000; tries++) {
    const a = rnd() * Math.PI * 2;
    const r = 46 + Math.pow(rnd(), 0.8) * 120;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (z > -4 && Math.abs(x) < 34) continue; // keep the foreground and the sides near camera open
    if (noise(x * 0.022 + 40, z * 0.022 - 12) < 0.12) continue; // grow in groves
    const h = 3.2 + rnd() * 5.0;
    const y = heightAt(x, z) - 0.3;
    for (let t = 0; t < 4; t++) {
      const th = h * (0.4 - t * 0.055);
      const rr = h * (0.2 - t * 0.04);
      const cy = y + h * (0.16 + t * 0.19) + th / 2;
      const g = new THREE.ConeGeometry(rr, th, 9, 1);
      g.translate(x, cy, z);
      const p = g.attributes.position;
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const ly = (p.getY(i) - (cy - th / 2)) / th;
        const s = smoothstep(0.45, 1.0, ly) * 0.75;
        col[i * 3] = dark[0] + (snow[0] - dark[0]) * s;
        col[i * 3 + 1] = dark[1] + (snow[1] - dark[1]) * s;
        col[i * 3 + 2] = dark[2] + (snow[2] - dark[2]) * s;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(g);
    }
    placed++;
  }
  const geo = mergeGeometries(parts);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uFog: { value: srgb(SKY.horizon) }, uFogK: { value: FOG_K }, uMoon: { value: MOON.clone() } },
    vertexColors: true,
    vertexShader: /* glsl */ `
      varying vec3 vC; varying vec3 vW; varying vec3 vN; varying float vDepth;
      void main() {
        vC = color;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normal;
        vec4 mv = viewMatrix * w; vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uMoon;
      ${FOG_GLSL}
      varying vec3 vC; varying vec3 vW; varying vec3 vN; varying float vDepth;
      void main() {
        float diff = 0.6 + 0.5 * max(dot(normalize(vN), uMoon), 0.0);
        gl_FragColor = vec4(applyFog(vC * diff, vDepth, vW.y), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh };
}

function makeGlitter(heightAt, rnd, uProj) {
  const N = 2600;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let x, z;
    do {
      const a = rnd() * Math.PI * 2;
      const r = 1.3 + Math.pow(rnd(), 0.85) * 28;
      x = Math.sin(a) * r; z = Math.cos(a) * r;
    } while (z < -14);
    pos[i * 3] = x; pos[i * 3 + 1] = heightAt(x, z) + 0.03; pos[i * 3 + 2] = z;
    seed[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: { value: 0 }, uProj, uTreeGlow: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime, uProj, uTreeGlow;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = pow(max(0.0, sin(uTime * (0.5 + 1.4 * fract(aSeed * 7.0)) + aSeed * 100.0)), 22.0);
        float d2 = dot(position.xz, position.xz);
        float boost = 1.0 + uTreeGlow * 2.5 * exp(-d2 / 9.0);
        vA = tw * boost * (1.0 - smoothstep(10.0, 32.0, -mv.z));
        gl_PointSize = (0.07 + 0.06 * fract(aSeed * 13.0)) * uProj / -mv.z * (0.5 + 0.5 * tw);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        vec2 q = abs(c) * 2.0;
        float a = exp(-q.x * 16.0) * exp(-q.y * 2.5) + exp(-q.y * 16.0) * exp(-q.x * 2.5) + exp(-dot(c, c) * 60.0);
        a *= vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.9, 0.95, 1.0) * a, 1.0);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, uniforms };
}
