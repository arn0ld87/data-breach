import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Bones of the Mixamo skeleton that the game drives (names without the "mixamorig:" prefix). */
export type ScanBone =
  | 'Spine'
  | 'Spine1'
  | 'Neck'
  | 'Head'
  | 'LeftArm'
  | 'LeftForeArm'
  | 'RightArm'
  | 'RightForeArm'
  | 'LeftUpLeg'
  | 'LeftLeg'
  | 'LeftFoot'
  | 'RightUpLeg'
  | 'RightLeg'
  | 'RightFoot';

interface Joint {
  bone: THREE.Object3D;
  rest: THREE.Quaternion;
  /** Rest orientation of the parent in figure space, and its inverse. */
  frame: THREE.Quaternion;
  frameInv: THREE.Quaternion;
}

const HANG = 0.13; // how far the arms stay away from the body when they hang, in radians

/**
 * The scanned, rigged model of Alex (public/models/alex.glb, front faces +Z, 1.8 m tall).
 * It ships without animations, so joints are posed directly: every rotation is given in figure
 * axes (x = to his left, y = up, z = forward) relative to the rest pose, as if the bone hung in
 * its parent's frame. That keeps "x swings a limb forward and back" true for every bone.
 */
export class ScanRig {
  readonly root: THREE.Object3D;
  private joints = new Map<string, Joint>();
  /** Rotation about z that brings each upper arm from the scan's A-pose down to the side. */
  private dropL = 0;
  private dropR = 0;
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();

  private constructor(root: THREE.Object3D, lift: number) {
    this.root = root;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        mesh.frustumCulled = false; // bounds are those of the rest pose
        const m = mesh.material as THREE.MeshStandardMaterial;
        m.metalness = 0;
        m.emissive = new THREE.Color(0xffffff);
        m.emissiveMap = m.map;
        m.emissiveIntensity = lift;
      }
      if (o.name.startsWith('mixamorig') && o.parent) {
        const frame = o.parent.getWorldQuaternion(new THREE.Quaternion());
        this.joints.set(o.name.replace(/^mixamorig:?/, ''), { bone: o, rest: o.quaternion.clone(), frame, frameInv: frame.clone().invert() });
      }
    });
    const slope = (arm: string, fore: string): number => {
      const a = this.joints.get(arm)?.bone.getWorldPosition(new THREE.Vector3());
      const b = this.joints.get(fore)?.bone.getWorldPosition(new THREE.Vector3());
      return a && b ? Math.atan2(Math.abs(b.x - a.x), a.y - b.y) : 0;
    };
    this.dropL = -Math.max(0, slope('LeftArm', 'LeftForeArm') - HANG);
    this.dropR = Math.max(0, slope('RightArm', 'RightForeArm') - HANG);
  }

  static async load(url: string, lift: number): Promise<ScanRig> {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new ScanRig(gltf.scene, lift);
  }

  set(name: ScanBone, x: number, y = 0, z = 0): void {
    const j = this.joints.get(name);
    if (!j) return;
    this.q.setFromEuler(this.e.set(x, y, z));
    j.bone.quaternion.copy(j.frameInv).multiply(this.q).multiply(j.frame).multiply(j.rest);
  }

  /** Upper arm: hangs at the side, swings by x, turns by y, lifts away from the body by `out`. */
  arm(left: boolean, x: number, y: number, out: number): void {
    this.set(left ? 'LeftArm' : 'RightArm', x, y, left ? this.dropL + out : this.dropR - out);
  }
}
