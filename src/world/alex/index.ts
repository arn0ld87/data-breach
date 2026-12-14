import * as THREE from 'three';
import type { PlayerPose } from '../api';
import type { AABB, Circle } from '../build';
import type { Tex } from '../textures';
import { Animator, type PoseOptions } from './animation';
import { Follower } from './behaviour';
import { ProceduralFigure } from './procedural-figure';
import { ScanRig } from './scan-rig';

export type { PoseOptions } from './animation';
export { ScanRig, type ScanBone } from './scan-rig';

/** The halls are dim: lift him a little so he stays readable (emissive intensity of both figures). */
const LIT = 0.17;

/**
 * Alex, the colleague who walks the facility with the player. Shows the scanned, rigged model once
 * it has loaded and a procedural stand-in until then (or if loading fails). Front faces +Z. Stands
 * on the floor, keeps to a spot ahead of the player and only relocates when that spot leaves the
 * view or gets blocked.
 *
 * This class only wires the parts together: `Follower` decides where he stands and faces,
 * `Animator` turns speed and speech into a pose, `ProceduralFigure` / `ScanRig` are the two bodies.
 */
export class Alex {
  readonly group = new THREE.Group();
  /** Procedural stand-in, shown until (or unless) the scanned model has loaded. */
  private proc = new ProceduralFigure(LIT);
  private rig: ScanRig | null = null;
  private follower: Follower;
  private animator = new Animator();
  /** Resolves once it is clear which figure is shown: true = scanned model, false = stand-in. */
  readonly ready: Promise<boolean>;
  talking = false;

  constructor(parent: THREE.Object3D, T: Tex, colliders: AABB[], circles: Circle[]) {
    this.follower = new Follower(colliders, circles);

    // soft contact shadow so he reads as standing on the floor
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({ map: T.glow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    shadow.renderOrder = 1;

    this.group.add(this.proc.root, shadow);
    parent.add(this.group);

    this.ready = ScanRig.load(`${import.meta.env.BASE_URL}models/alex.glb`, LIT).then(
      (rig) => {
        this.rig = rig;
        this.proc.root.visible = false;
        this.group.add(rig.root);
        return true;
      },
      (err) => {
        console.warn('Alex: scanned model not available, keeping the stand-in.', err);
        return false;
      },
    );
  }

  update(dt: number, t: number, pose: PlayerPose): void {
    const { speed, lookYaw } = this.follower.step(dt, pose);
    this.animator.advance(dt, speed, this.talking);
    this.group.position.set(this.follower.x, 0, this.follower.z);
    this.group.rotation.y = this.follower.yaw;
    this.animator.apply(dt, t, lookYaw, this.group, this.proc, this.rig);
  }

  /** Fixed pose for previews and screenshots. */
  preview(t: number, o: PoseOptions): void {
    this.animator.apply(0, t, this.animator.fix(t, o), this.group, this.proc, this.rig);
  }
}
