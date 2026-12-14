import * as THREE from 'three';
import type { PlayerPose } from '../api';
import type { AABB, Circle } from '../build';
import { WALKABLE } from '../layout';
import { angDiff } from './math';

/** Where Alex may stand relative to the player: [forward, right] in meters, best first. */
const SPOTS: [number, number][] = [
  [2.5, 1.15],
  [2.5, -1.15],
  [1.8, 1.0],
  [1.8, -1.0],
  [1.2, 0.9],
  [1.2, -0.9],
  [0.3, 1.15],
  [0.3, -1.15],
  [-1.1, 0.8],
  [-1.1, -0.8],
];
const BODY_R = 0.3;
/** Walking and running speed in m/s. */
export const WALK = 3.4;
export const RUN = 7.5;

/** Outcome of one behaviour step, the input of the animation. */
export interface FollowStep {
  /** Ground speed of this frame in m/s. */
  speed: number;
  /** Direction to the player relative to where the body faces, in radians. */
  lookYaw: number;
}

/**
 * Where Alex stands and which way he faces. He keeps to a spot ahead of the player and only
 * relocates when that spot leaves the view, gets out of range or is blocked by a rack, a wall or a
 * closed door. While moving he faces his way, otherwise he turns to the player.
 */
export class Follower {
  private pos = new THREE.Vector3();
  private goal = new THREE.Vector3();
  private init = false;
  private facing = 0;

  constructor(
    private colliders: AABB[],
    private circles: Circle[],
  ) {}

  get x(): number {
    return this.pos.x;
  }
  get z(): number {
    return this.pos.z;
  }
  /** Body yaw in radians. */
  get yaw(): number {
    return this.facing;
  }

  private blocked(x: number, z: number, r: number): boolean {
    let inside = false;
    for (const w of WALKABLE) {
      if (x >= w.minX + r && x <= w.maxX - r && z >= w.minZ + r && z <= w.maxZ - r) {
        inside = true;
        break;
      }
    }
    if (!inside) return true;
    for (const c of this.colliders) {
      if (c.on && x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
    }
    for (const c of this.circles) {
      if (c.on && Math.hypot(x - c.x, z - c.z) < c.r + r) return true;
    }
    return false;
  }

  /** True if the straight line a -> b runs through a solid (closed door, rack, wall). */
  private cut(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    for (const c of this.colliders) {
      if (!c.on) continue;
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (const [o, d, lo, hi] of [
        [ax, dx, c.minX, c.maxX],
        [az, dz, c.minZ, c.maxZ],
      ] as [number, number, number, number][]) {
        if (Math.abs(d) < 1e-6) {
          if (o < lo || o > hi) hit = false;
        } else {
          const a = (lo - o) / d;
          const b = (hi - o) / d;
          t0 = Math.max(t0, Math.min(a, b));
          t1 = Math.min(t1, Math.max(a, b));
          if (t0 > t1) hit = false;
        }
        if (!hit) break;
      }
      if (hit) return true;
    }
    return false;
  }

  private pick(pose: PlayerPose): boolean {
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    for (const [f, r] of SPOTS) {
      const x = pose.x - sin * f + cos * r;
      const z = pose.z - cos * f - sin * r;
      if (this.blocked(x, z, BODY_R) || this.cut(pose.x, pose.z, x, z)) continue;
      this.goal.set(x, 0, z);
      return true;
    }
    return false;
  }

  /** Moves towards the current spot (choosing a new one if needed) and turns the body. */
  step(dt: number, pose: PlayerPose): FollowStep {
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    if (!this.init) {
      if (!this.pick(pose)) this.goal.set(pose.x + cos, 0, pose.z - sin);
      this.pos.copy(this.goal);
      this.facing = Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z);
      this.init = true;
    }
    // keep the current spot while it is still in view, in range and reachable
    const gx = this.goal.x - pose.x;
    const gz = this.goal.z - pose.z;
    const gd = Math.hypot(gx, gz);
    const ahead = gd > 1e-3 ? (gx * -sin + gz * -cos) / gd : 1;
    const stale = gd < 0.95 || gd > 4.6 || ahead < 0.72 || this.blocked(this.goal.x, this.goal.z, BODY_R * 0.8) || this.cut(pose.x, pose.z, this.goal.x, this.goal.z);
    if (stale) this.pick(pose);

    const to = this.goal.clone().sub(this.pos);
    to.y = 0;
    const dist = to.length();
    let speed = 0;
    if (dist > 14) {
      this.pos.copy(this.goal); // sector jump / load: just be there
    } else if (dist > 0.04) {
      const want = dist > 3.2 ? RUN : WALK;
      speed = Math.min(want, dist * 6);
      const step = Math.min(dist, speed * dt);
      this.pos.addScaledVector(to, step / dist);
    }

    // walk where he is going, otherwise turn to the player
    const faceYaw = speed > 0.6 ? Math.atan2(to.x, to.z) : Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z);
    this.facing += angDiff(faceYaw, this.facing) * (1 - Math.exp(-9 * dt));
    return { speed, lookYaw: angDiff(Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z), this.facing) };
  }
}
