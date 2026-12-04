import * as THREE from 'three';

/* Snowfall. `level` (0..1) is how hard it snows from the sky; `sprinkle()` drops
   flakes from a point, used for the "rub your fingers" gesture. */
export class Snow {
  constructor(scene, groundAt, uProj, max = 4200) {
    this.max = max;
    this.groundAt = groundAt;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.state = new Uint8Array(max); // 0 idle, 1 sky, 2 sprinkle
    this.phase = new Float32Array(max);
    this.age = new Float32Array(max);
    this.fall = new Float32Array(max);
    this.level = 0;
    this.acc = 0;
    this.ptr = 0;
    this.active = 0;
    for (let i = 0; i < max; i++) this.p[i * 3 + 1] = -999;

    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uProj },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha;
        uniform float uProj;
        varying float vA; varying float vBlur;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float z = -mv.z;
          vBlur = smoothstep(4.5, 1.2, z);
          gl_PointSize = max(aSize * uProj / z, 1.6) * (1.0 + vBlur * 1.4);
          vA = aAlpha * (1.0 - vBlur * 0.6) * (1.0 - smoothstep(28.0, 42.0, z));
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; varying float vBlur;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(mix(0.3, 0.0, vBlur), 1.0, d)) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.94, 0.97, 1.0, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    scene.add(this.points);
  }

  _alloc() {
    for (let n = 0; n < this.max; n++) {
      const i = (this.ptr + n) % this.max;
      if (this.state[i] === 0) { this.ptr = (i + 1) % this.max; return i; }
    }
    const i = this.ptr;
    this.ptr = (i + 1) % this.max;
    return i;
  }

  _spawnSky() {
    const i = this._alloc();
    const z = -26 + Math.random() * 33;
    const near = z > 2.5 ? 1 : 0;
    this.p[i * 3] = (Math.random() * 2 - 1) * (near ? 7 : 18);
    this.p[i * 3 + 1] = 4.6 + Math.random() * 5.5;
    this.p[i * 3 + 2] = z;
    this.v[i * 3] = 0; this.v[i * 3 + 1] = -0.4; this.v[i * 3 + 2] = 0;
    this.fall[i] = 0.55 + Math.random() * 0.6;
    this.size[i] = 0.028 + Math.random() * 0.035 + near * 0.02;
    this.phase[i] = Math.random() * 100;
    this.age[i] = 0;
    this.state[i] = 1;
  }

  /** drop `n` flakes from world point `pos` */
  sprinkle(pos, n) {
    for (let k = 0; k < n; k++) {
      const i = this._alloc();
      this.p[i * 3] = pos.x + (Math.random() - 0.5) * 0.16;
      this.p[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 0.1;
      this.p[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.16;
      this.v[i * 3] = (Math.random() - 0.5) * 0.5;
      this.v[i * 3 + 1] = -0.1 - Math.random() * 0.4;
      this.v[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
      this.fall[i] = 0.45 + Math.random() * 0.45;
      this.size[i] = 0.025 + Math.random() * 0.03;
      this.phase[i] = Math.random() * 100;
      this.age[i] = 0;
      this.state[i] = 2;
    }
  }

  update(dt, t) {
    this.acc += this.level * 340 * dt;
    while (this.acc >= 1) { this._spawnSky(); this.acc -= 1; }
    const wind = 0.22 * Math.sin(t * 0.13) + 0.1;
    const { p, v } = this;
    let active = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.state[i] === 0) continue;
      active++;
      this.age[i] += dt;
      const ph = this.phase[i];
      v[i * 3 + 1] += (-this.fall[i] - v[i * 3 + 1]) * (1 - Math.exp(-dt * 2.2));
      const damp = Math.exp(-dt * 1.4);
      v[i * 3] *= damp; v[i * 3 + 2] *= damp;
      p[i * 3] += (v[i * 3] + Math.sin(t * 1.1 + ph) * 0.22 + wind) * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += (v[i * 3 + 2] + Math.cos(t * 0.9 + ph * 1.3) * 0.14) * dt;
      if (p[i * 3 + 1] < this.groundAt(p[i * 3], p[i * 3 + 2])) {
        this.state[i] = 0;
        p[i * 3 + 1] = -999;
        this.alpha[i] = 0;
        continue;
      }
      this.alpha[i] = Math.min(1, this.age[i] / 0.35) * (this.state[i] === 2 ? 1 : 0.85);
    }
    this.active = active;
    this.aPos.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
  }
}
