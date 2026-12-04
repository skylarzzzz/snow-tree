import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { elasticOut, radialTexture } from './util.js';

// soft pastels with one berry accent, to warm up the icy scene
const PALETTES = [
  { box: 0xf2c4cf, ribbon: 0xfffaf3 },
  { box: 0xbfd8f4, ribbon: 0xf4f7fb },
  { box: 0xf3e8d6, ribbon: 0xd88a9c },
  { box: 0xe2cd9e, ribbon: 0xfffaf0 },
  { box: 0xcbbde8, ribbon: 0xfdfcff },
  { box: 0xb3475c, ribbon: 0xf6e7cf },
  { box: 0xbcd2c0, ribbon: 0xe7cf95 },
  { box: 0xfbfbfd, ribbon: 0x8fb6ea },
];
const SHAPES = [[1, 1, 1], [0.8, 1.35, 0.8], [1.35, 0.62, 1.0], [1.1, 0.85, 1.1]];
const MAX_GIFTS = 28;
const GRAVITY = 9.0;

function buildShape([w, h, d]) {
  const lidH = h * 0.2;
  const body = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.06);
  const lid = new RoundedBoxGeometry(w * 1.07, lidH, d * 1.07, 2, lidH * 0.25);
  lid.translate(0, h / 2 - lidH * 0.35, 0);
  const rw = Math.min(w, d) * 0.17;
  const bandA = new THREE.BoxGeometry(rw, h * 1.03 + lidH * 0.2, d * 1.085);
  bandA.translate(0, lidH * 0.08, 0);
  const bandB = new THREE.BoxGeometry(w * 1.085, h * 1.03 + lidH * 0.2, rw);
  bandB.translate(0, lidH * 0.08, 0);
  const top = h / 2 + lidH * 0.7;
  const s = Math.min(w, d);
  // bow: four standing loops crossed at 0/90/45/135 degrees, the diagonal pair smaller
  const loops = [];
  for (const [yaw, k] of [[0, 1], [Math.PI / 2, 1], [Math.PI / 4, 0.78], [-Math.PI / 4, 0.78]]) {
    const r = s * 0.16 * k;
    const loop = new THREE.TorusGeometry(r, s * 0.036, 8, 22);
    loop.scale(1, 0.82, 0.7);
    loop.translate(0, top + r * 0.78, 0);
    loop.rotateY(yaw);
    loops.push(loop);
  }
  const knot = new THREE.SphereGeometry(s * 0.07, 12, 8);
  knot.translate(0, top + s * 0.02, 0);
  const ni = (g) => (g.index ? g.toNonIndexed() : g);
  const boxGeo = mergeGeometries([ni(body), ni(lid)]);
  const ribbonGeo = mergeGeometries([ni(bandA), ni(bandB), ...loops.map(ni), ni(knot)]);
  return { boxGeo, ribbonGeo, halfH: h / 2, footprint: Math.max(w, d) * 1.07 };
}

export class Gifts {
  constructor(scene, heightAt, fx) {
    this.scene = scene;
    this.heightAt = heightAt;
    this.fx = fx;
    this.list = [];
    this.shapes = SHAPES.map(buildShape);
    this.mats = PALETTES.map((p) => ({
      box: new THREE.MeshStandardMaterial({ color: p.box, roughness: 0.55, metalness: 0 }),
      ribbon: new THREE.MeshStandardMaterial({ color: p.ribbon, roughness: 0.32, metalness: 0.05 }),
    }));
    this.shadowTex = radialTexture(64, [[0, 'rgba(8,12,30,0.75)'], [0.5, 'rgba(8,12,30,0.35)'], [1, 'rgba(8,12,30,0)']]);
    this.shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  }

  _pickSpot(side) {
    const crowd = Math.min(1, this.list.length / MAX_GIFTS);
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      // angle measured from the camera side (+z); right of screen is +x
      let a = (Math.random() * 2 - 1) * 1.9;
      if (side) a = side * (0.15 + Math.random() * 1.6);
      const r = 0.95 + Math.random() * (1.3 + crowd * 0.9);
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      let md = 9;
      for (const g of this.list) md = Math.min(md, Math.hypot(g.land.x - x, g.land.z - z) - g.foot * 0.5);
      const score = Math.min(md, 0.6) - Math.abs(r - 1.6) * 0.06 + Math.random() * 0.03;
      if (score > bestScore) { bestScore = score; best = { x, z }; }
    }
    return best;
  }

  /** pop a gift out at `from` (world point) and let it land beside the tree */
  spawn(from, side = 0) {
    const shape = this.shapes[Math.floor(Math.random() * this.shapes.length)];
    // shuffle-bag so consecutive gifts don't repeat colours
    if (!this.bag?.length) this.bag = [...this.mats.keys()].sort(() => Math.random() - 0.5);
    const pi = this.bag.pop();
    const m = this.mats[pi];
    const s = 0.34 + Math.random() * 0.18;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(shape.boxGeo, m.box), new THREE.Mesh(shape.ribbonGeo, m.ribbon));
    group.position.copy(from);
    group.scale.setScalar(0.001);
    group.rotation.set(Math.random() * 0.6, Math.random() * Math.PI * 2, Math.random() * 0.6);
    this.scene.add(group);

    const spot = this._pickSpot(side);
    const halfH = shape.halfH * s;
    const land = new THREE.Vector3(spot.x, this.heightAt(spot.x, spot.z) + halfH, spot.z);
    const T = 0.85 + Math.random() * 0.25;
    const vel = new THREE.Vector3().subVectors(land, from).divideScalar(T);
    vel.y += 0.5 * GRAVITY * T;

    const shadow = new THREE.Mesh(this.shadowGeo, new THREE.MeshBasicMaterial({
      map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    const foot = shape.footprint * s;
    shadow.scale.set(foot * 1.7, 1, foot * 1.7);
    shadow.position.set(land.x, land.y - halfH + 0.015, land.z);
    shadow.renderOrder = 1;
    this.scene.add(shadow);

    const g = {
      group, shadow, s, halfH, land, vel, foot, age: 0, state: 'fly', bounces: 0, dying: -1,
      spin: new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 6),
      ribbonColor: PALETTES[pi].ribbon, boxColor: PALETTES[pi].box,
    };
    this.list.push(g);
    this.fx.emit(from, { count: 26, speed: 1.6, up: 0.4, color: 0xffffff, color2: g.boxColor, size: 0.07, sizeVar: 0.07, life: 0.7, gravity: 1.2 });

    const alive = this.list.filter((x) => x.dying < 0);
    if (alive.length > MAX_GIFTS) alive[0].dying = 0;
  }

  update(dt) {
    for (let n = this.list.length - 1; n >= 0; n--) {
      const g = this.list[n];
      const grp = g.group;
      g.age += dt;
      let scale = g.s * elasticOut(Math.min(1, g.age / 0.55));
      if (g.dying >= 0) {
        g.dying += dt;
        scale *= Math.max(0, 1 - g.dying / 0.45);
        if (g.dying > 0.45) {
          this.scene.remove(grp, g.shadow);
          g.shadow.material.dispose();
          this.list.splice(n, 1);
          continue;
        }
      }
      grp.scale.setScalar(Math.max(0.001, scale));

      if (g.state === 'fly') {
        g.vel.y -= GRAVITY * dt;
        grp.position.addScaledVector(g.vel, dt);
        grp.rotation.x += g.spin.x * dt;
        grp.rotation.y += g.spin.y * dt;
        grp.rotation.z += g.spin.z * dt;
        if (grp.position.y <= g.land.y && g.vel.y < 0) {
          grp.position.y = g.land.y;
          const impact = -g.vel.y;
          const ground = new THREE.Vector3(grp.position.x, g.land.y - g.halfH + 0.03, grp.position.z);
          this.fx.emit(ground, { count: Math.round(10 + impact * 2), speed: 0.7 + impact * 0.06, up: 0.9, spread: g.foot * 0.4, color: 0xe8f0ff, size: 0.05, sizeVar: 0.05, life: 0.6, gravity: 2.2 });
          if (g.bounces < 2 && impact > 1.2) {
            g.vel.y = impact * 0.3;
            g.vel.x *= 0.35; g.vel.z *= 0.35;
            g.spin.multiplyScalar(0.35);
            g.bounces++;
          } else {
            g.state = 'rest';
            g.vel.set(0, 0, 0);
            const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
            grp.rotation.x = wrap(grp.rotation.x);
            grp.rotation.z = wrap(grp.rotation.z);
          }
        }
      } else {
        // settle upright, keep the yaw
        const k = 1 - Math.exp(-dt * 7);
        grp.rotation.x += (0 - grp.rotation.x) * k;
        grp.rotation.z += (0 - grp.rotation.z) * k;
        grp.position.lerp(g.land, k);
      }
      const above = grp.position.y - g.land.y;
      g.shadow.material.opacity = 0.55 * Math.max(0, 1 - above / 2.2) * Math.min(1, scale / g.s);
    }
  }

  clear() {
    for (const g of this.list) if (g.dying < 0) g.dying = 0;
  }
}
