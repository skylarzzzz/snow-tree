import * as THREE from 'three';
import { rgbArr } from './util.js';

/** Small pool of additive sparkle particles for bursts, puffs and the pen-tip trail. */
export class Sparks {
  constructor(scene, uProj, max = 1800) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.ptr = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;

    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aCol);
    geo.setAttribute('aSize', this.aSize);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uProj },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor; attribute float aSize;
        uniform float uProj;
        varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vC = aColor;
          gl_PointSize = aSize * uProj / -mv.z;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          vec2 q = abs(c) * 2.0;
          float d2 = dot(c, c) * 4.0;
          float a = exp(-d2 * 7.0) + 0.6 * (exp(-q.x * 20.0) * exp(-q.y * 3.2) + exp(-q.y * 20.0) * exp(-q.x * 3.2));
          vec3 col = vC * a;
          if (max(col.r, max(col.g, col.b)) < 0.003) discard;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    scene.add(this.points);
  }

  emit(p, o = {}) {
    const {
      count = 20, speed = 1, up = 0, spread = 0.05, color = 0xdfefff, color2 = null,
      size = 0.08, sizeVar = 0.06, life = 0.9, lifeVar = 0.4, gravity = 0.6, drag = 1.6, dir = null,
    } = o;
    const c1 = rgbArr(color), c2 = color2 != null ? rgbArr(color2) : c1;
    for (let n = 0; n < count; n++) {
      const i = this.ptr;
      this.ptr = (this.ptr + 1) % this.max;
      // random direction on a sphere
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const sp = speed * (0.35 + Math.random() * 0.65);
      let vx = r * Math.cos(a) * sp, vy = u * sp + up, vz = r * Math.sin(a) * sp;
      if (dir) { vx += dir.x; vy += dir.y; vz += dir.z; }
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * spread * 2;
      this.pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * spread * 2;
      this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * spread * 2;
      this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
      const t = Math.random();
      this.base[i * 3] = c1[0] + (c2[0] - c1[0]) * t;
      this.base[i * 3 + 1] = c1[1] + (c2[1] - c1[1]) * t;
      this.base[i * 3 + 2] = c1[2] + (c2[2] - c1[2]) * t;
      this.alpha[i] = size + Math.random() * sizeVar; // stored size
      this.maxLife[i] = this.life[i] = life + Math.random() * lifeVar;
      this.grav[i] = gravity;
      this.drag[i] = drag;
    }
  }

  update(dt) {
    const { pos, vel, life, maxLife } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) {
        if (this.size[i] !== 0) { this.size[i] = 0; pos[i * 3 + 1] = -999; }
        continue;
      }
      life[i] -= dt;
      const dr = Math.exp(-this.drag[i] * dt);
      vel[i * 3] *= dr; vel[i * 3 + 2] *= dr;
      vel[i * 3 + 1] = vel[i * 3 + 1] * dr - this.grav[i] * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const k = Math.max(0, life[i] / maxLife[i]);
      const fade = k * k * (0.6 + 0.4 * Math.sin(life[i] * 18 + i));
      this.col[i * 3] = this.base[i * 3] * fade;
      this.col[i * 3 + 1] = this.base[i * 3 + 1] * fade;
      this.col[i * 3 + 2] = this.base[i * 3 + 2] * fade;
      this.size[i] = this.alpha[i] * (0.6 + 0.4 * k);
    }
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
    this.aSize.needsUpdate = true;
  }
}
