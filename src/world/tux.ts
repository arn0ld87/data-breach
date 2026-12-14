import * as THREE from 'three';
import type { PlayerPose } from './api';
import { Batch, glow } from './build';
import { WALKABLE } from './layout';
import type { Tex } from './textures';

/** TUX-9: small penguin-ish companion drone hovering ahead-right of the player. */
export class Tux {
  readonly group = new THREE.Group();
  private visor: THREE.MeshBasicMaterial;
  private tip: THREE.MeshBasicMaterial;
  private halo: THREE.Sprite;
  private tipGlow: THREE.Sprite;
  private pos = new THREE.Vector3();
  private target = new THREE.Vector3();
  private init = false;
  talking = false;

  constructor(parent: THREE.Object3D, T: Tex) {
    const body = new THREE.MeshStandardMaterial({ color: 0x1d2836, roughness: 0.4, metalness: 0.3, emissive: 0x070c12 });
    const belly = new THREE.MeshStandardMaterial({ color: 0xe9eff3, roughness: 0.5, metalness: 0.05, emissive: 0x2a2e31 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xff9a1f, roughness: 0.5, emissive: 0x4a2200 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0e1218, roughness: 0.5, metalness: 0.4 });
    this.visor = new THREE.MeshBasicMaterial({ color: 0x35e6ff });
    this.tip = new THREE.MeshBasicMaterial({ color: 0x35e6ff });
    const b = new Batch();
    const sph = (m: THREE.Material, r: number, x: number, y: number, z: number, sx: number, sy: number, sz: number): void => {
      const g = new THREE.SphereGeometry(r, 14, 10);
      g.scale(sx, sy, sz);
      g.translate(x, y, z);
      b.add(m, g);
    };
    sph(body, 0.17, 0, 0, 0, 1, 1.22, 0.95);
    sph(belly, 0.15, 0, -0.04, 0.062, 0.8, 0.98, 0.72);
    sph(dark, 0.1, 0, 0.085, 0.085, 1.25, 0.5, 0.9);
    b.box(this.visor, 0.2, 0.04, 0.02, 0, 0.088, 0.172);
    b.box(this.visor, 0.03, 0.04, 0.05, 0.105, 0.088, 0.15);
    b.box(this.visor, 0.03, 0.04, 0.05, -0.105, 0.088, 0.15);
    {
      const beak = new THREE.ConeGeometry(0.028, 0.07, 6);
      beak.rotateX(Math.PI / 2);
      beak.translate(0, 0.025, 0.175);
      b.add(orange, beak);
    }
    b.box(body, 0.03, 0.15, 0.09, 0.172, -0.03, 0, 0, 0, 0.3);
    b.box(body, 0.03, 0.15, 0.09, -0.172, -0.03, 0, 0, 0, -0.3);
    b.box(orange, 0.06, 0.02, 0.08, 0.06, -0.205, 0.03);
    b.box(orange, 0.06, 0.02, 0.08, -0.06, -0.205, 0.03);
    b.cyl(dark, 0.07, 0.045, 0.05, 0, -0.225, -0.01, 10);
    b.cyl(this.visor, 0.04, 0.04, 0.012, 0, -0.255, -0.01, 10);
    b.cyl(dark, 0.006, 0.006, 0.11, 0, 0.255, -0.02, 5);
    b.sphere(this.tip, 0.02, 0, 0.315, -0.02);
    b.build(this.group);
    this.halo = glow(this.group, T, 0x35e6ff, 0.55, 0, -0.3, 0, 0.55);
    this.tipGlow = glow(this.group, T, 0x7ff4ff, 0.22, 0, 0.315, -0.02, 0.5);
    this.group.scale.setScalar(0.62);
    parent.add(this.group);
  }

  update(dt: number, t: number, pose: PlayerPose): void {
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    // ahead-right of the camera, a bit below eye level, following pitch partially
    let tx = pose.x - sin * 1.3 + cos * 0.98;
    let tz = pose.z - cos * 1.3 - sin * 0.98;
    const ty = Math.max(0.55, Math.min(3.0, pose.y - 0.5 + Math.sin(pose.pitch) * 1.0));
    // clamp into the nearest walkable rect so it never drifts through walls
    let best = Infinity;
    let bx = tx;
    let bz = tz;
    const m = 0.32;
    for (const r of WALKABLE) {
      const cx = Math.max(r.minX + m, Math.min(r.maxX - m, tx));
      const cz = Math.max(r.minZ + m, Math.min(r.maxZ - m, tz));
      const d = (cx - tx) * (cx - tx) + (cz - tz) * (cz - tz);
      if (d < best) {
        best = d;
        bx = cx;
        bz = cz;
      }
    }
    tx = bx;
    tz = bz;
    this.target.set(tx, ty, tz);
    if (!this.init || this.pos.distanceToSquared(this.target) > 36) {
      this.pos.copy(this.target);
      this.init = true;
    }
    const k = 1 - Math.exp(-7 * dt);
    const lagX = this.target.x - this.pos.x;
    const lagZ = this.target.z - this.pos.z;
    this.pos.lerp(this.target, k);
    const g = this.group;
    g.position.set(this.pos.x, this.pos.y + Math.sin(t * 2.1) * 0.03, this.pos.z);
    // face the player, lean into movement
    g.rotation.set(0, 0, 0);
    g.rotation.y = Math.atan2(pose.x - g.position.x, pose.z - g.position.z) + Math.sin(t * 0.7) * 0.12;
    g.rotation.z = Math.max(-0.4, Math.min(0.4, (lagX * cos - lagZ * sin) * -0.5)) + Math.sin(t * 1.3) * 0.04;
    g.rotation.x = Math.sin(t * 1.7) * 0.05;
    const talk = this.talking ? 0.55 + 0.45 * Math.sin(t * 16) * Math.sin(t * 5.3) : 0;
    const v = 1.1 + talk * 0.9;
    this.visor.color.setRGB(0.21 * v, 0.9 * v, 1.0 * v);
    const tp = this.talking ? 1.2 + 1.6 * Math.abs(Math.sin(t * 9)) : 0.9 + 0.3 * Math.sin(t * 2);
    this.tip.color.setRGB(0.3 * tp, 0.95 * tp, 1.0 * tp);
    this.tipGlow.material.opacity = this.talking ? 0.5 + 0.5 * Math.abs(Math.sin(t * 9)) : 0.35;
    this.tipGlow.scale.setScalar(this.talking ? 0.34 : 0.2);
    this.halo.material.opacity = 0.45 + talk * 0.3;
  }
}
