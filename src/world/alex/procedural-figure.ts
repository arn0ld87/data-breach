import * as THREE from 'three';
import { blob, EYE_X, faceDir, headGeo, headPoint, hairline, KX, limb, loft, Part, weld } from './figure-geometry';
import { clothTex, DENIM, denimTex, faceTex, hairTex, HOODIE, SKIN, TORSO_Y0, TORSO_Y1, torsoTex } from './figure-textures';
import { ss } from './math';

/** Height of the hip pivot above the floor, and the leg length used for the stride bob, in meters. */
export const HIP = 0.93;
export const LEG = 0.86;

/** The joints of the stand-in figure that the animation drives. */
export interface FigureJoints {
  readonly upper: THREE.Object3D;
  readonly head: THREE.Object3D;
  readonly armL: THREE.Object3D;
  readonly armR: THREE.Object3D;
  readonly elbowL: THREE.Object3D;
  readonly elbowR: THREE.Object3D;
  readonly legL: THREE.Object3D;
  readonly legR: THREE.Object3D;
  readonly kneeL: THREE.Object3D;
  readonly kneeR: THREE.Object3D;
  readonly footL: THREE.Object3D;
  readonly footR: THREE.Object3D;
  /** Eyelids, only visible during a blink. */
  readonly lids: readonly THREE.Object3D[];
}

/**
 * Procedural stand-in for Alex, shown until (or unless) the scanned model has loaded: charcoal
 * hoodie, washed jeans, light sneakers, short dark hair and stubble. Lofted body, sculpted head with
 * a painted face, elbows and knees that bend. Front faces +Z, feet on y = 0.
 */
export class ProceduralFigure implements FigureJoints {
  readonly root = new THREE.Group();
  readonly upper = new THREE.Group();
  readonly head = new THREE.Group();
  readonly armL = new THREE.Group();
  readonly armR = new THREE.Group();
  readonly elbowL = new THREE.Group();
  readonly elbowR = new THREE.Group();
  readonly legL = new THREE.Group();
  readonly legR = new THREE.Group();
  readonly kneeL = new THREE.Group();
  readonly kneeR = new THREE.Group();
  readonly footL = new THREE.Group();
  readonly footR = new THREE.Group();
  readonly lids: THREE.Mesh[] = [];

  /** @param lit emissive lift of all materials, so the figure stays readable in dim halls */
  constructor(lit: number) {
    const mapped = (map: THREE.Texture, rough: number): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: lit });
    const plain = (rgb: readonly number[], rough: number, k = 1): THREE.MeshStandardMaterial => {
      const color = new THREE.Color().setRGB((rgb[0] * k) / 255, (rgb[1] * k) / 255, (rgb[2] * k) / 255, THREE.SRGBColorSpace);
      return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive: color, emissiveIntensity: lit });
    };
    const knit = clothTex(HOODIE, 15, 41);
    const hoodie = mapped(knit, 0.95);
    const hoodieBody = mapped(torsoTex(), 0.95);
    const rib = plain(HOODIE, 0.98, 0.8);
    const jeans = mapped(denimTex(), 0.86);
    const jeansFlat = plain(DENIM, 0.88, 0.92);
    const skin = plain(SKIN, 0.62);
    const skinDark = plain(SKIN, 0.7, 0.74);
    const face = mapped(faceTex(), 0.6);
    const hair = mapped(hairTex(), 0.8);
    hair.transparent = true;
    hair.depthWrite = false;
    const shoe = plain([196, 193, 187], 0.8);
    const sole = plain([232, 229, 222], 0.75);
    const lace = plain([240, 238, 232], 0.8);
    const tip = plain([150, 150, 152], 0.4);
    const v = new THREE.Vector3();
    const Y = (worldY: number): number => worldY - HIP;

    // --- upper body (pivot at the hips)
    {
      const p = new Part();
      p.add(
        hoodieBody,
        loft(
          [
            { y: Y(TORSO_Y0), rx: 0.176, rz: 0.124 },
            { y: Y(0.9), rx: 0.181, rz: 0.128 },
            { y: Y(0.96), rx: 0.183, rz: 0.129 },
            { y: Y(1.08), rx: 0.177, rz: 0.125, z: 0.002 },
            { y: Y(1.2), rx: 0.183, rz: 0.129, z: 0.005 },
            { y: Y(1.32), rx: 0.191, rz: 0.135, z: 0.008 },
            { y: Y(1.4), rx: 0.193, rz: 0.129, z: 0.006 },
            { y: Y(1.45), rx: 0.192, rz: 0.118, z: 0.003 },
            { y: Y(1.478), rx: 0.172, rz: 0.108, z: 0 },
            { y: Y(1.507), rx: 0.128, rz: 0.098, z: -0.003 },
            { y: Y(1.535), rx: 0.086, rz: 0.083, z: -0.006 },
            { y: Y(TORSO_Y1), rx: 0.066, rz: 0.07, z: -0.008 },
          ],
          28,
          false,
          true,
          0.02,
        ),
      );
      // hood: a thick collar that bulks up behind the neck, and the bag hanging down the back
      const collar = new THREE.TorusGeometry(0.088, 0.033, 10, 26);
      collar.rotateX(Math.PI / 2);
      const cp = collar.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        v.fromBufferAttribute(cp, i);
        const back = ss(0.02, -0.09, v.z);
        const fwd = ss(0, 0.11, v.z);
        v.y = v.y * (1 + 0.7 * back) + 0.022 * back - 0.05 * fwd;
        v.z *= 1 + 0.3 * back;
        v.x *= 1 - 0.3 * fwd;
        cp.setXYZ(i, v.x, v.y, v.z);
      }
      p.add(hoodie, weld(collar), 0, Y(1.51), -0.012);
      p.add(hoodie, blob(0.105, 0.085, 0.04, 16, 12, (d) => (d.y > 0 ? (d.x *= 1 - 0.3 * d.y) : 0)), 0, Y(1.43), -0.116);
      for (const s of [-1, 1]) {
        p.add(rib, limb(s * 0.027, Y(1.478), 0.106, s * 0.037, Y(1.3), 0.147, 0.0042, 6));
        p.add(tip, limb(s * 0.037, Y(1.3), 0.147, s * 0.0375, Y(1.282), 0.1475, 0.0048, 6));
      }
      p.add(
        skin,
        loft(
          [
            { y: Y(1.48), rx: 0.051, rz: 0.056, z: -0.012 },
            { y: Y(1.55), rx: 0.046, rz: 0.051, z: -0.008 },
            { y: Y(1.61), rx: 0.046, rz: 0.052, z: -0.002 },
          ],
          16,
        ),
      );
      p.build(this.upper);
      this.upper.position.y = HIP;
    }

    // --- head (pivot where the skull sits on the neck)
    {
      const HC = 0.108;
      const p = new Part();
      p.add(face, headGeo(() => 0), 0, HC, 0);
      const top = headGeo((xm, ym, d) => {
        const ax = Math.abs(xm);
        const [h, f] = hairline(ax);
        const mask = ax < 0.07 ? ss(h + 0.001, h + 0.018, ym) : ss(h + f * 0.5, h + f * 0.5 + 0.05, ym);
        const quiff = ss(0.2, 0.8, d.y) * (0.55 + 0.45 * Math.max(0, d.z));
        const tuft = Math.sin(d.x * 61 + d.z * 17) * Math.sin(d.y * 47 + d.z * 53) * 0.0013;
        return 0.0012 + mask * (0.0075 + 0.0075 * quiff + tuft);
      });
      p.add(hair, top, 0, HC, 0);
      // nose
      const at = (xm: number, ym: number, lift = 0): THREE.Vector3 => headPoint(...faceDir(xm, ym, v).toArray(), lift, new THREE.Vector3()).add(new THREE.Vector3(0, HC, 0));
      const n = at(0, -0.02);
      p.add(
        skin,
        blob(0.0098, 0.024, 0.0158, 16, 12, (d) => {
          const up = Math.max(0, d.y);
          d.x *= 1 - 0.38 * up;
          d.z *= d.z < 0 ? 0.3 : d.y > 0 ? 1 - 0.78 * up : 1 - 0.45 * (d.y + 0.5) ** 2;
        }),
        0,
        n.y,
        n.z - 0.0055,
      );
      for (const s of [-1, 1]) {
        p.add(skin, blob(0.0052, 0.0046, 0.0068, 10, 8), s * 0.0074, n.y - 0.0172, n.z - 0.0022);
        // ears
        const e = at(s * 0.1336, -0.008);
        const ear = blob(0.0058, 0.026, 0.0145, 12, 10, (d) => (d.y < 0 ? (d.z *= 1 - 0.35 * -d.y) : 0));
        ear.rotateY(s * 0.22);
        p.add(skin, ear, e.x + s * 0.0005, e.y, e.z - 0.006);
        const inner = blob(0.003, 0.015, 0.0075, 8, 8);
        inner.rotateY(s * 0.22);
        p.add(skinDark, inner, e.x + s * 0.0042, e.y + 0.003, e.z - 0.004);
      }
      p.build(this.head);
      // eyelids, only visible during a blink
      for (const s of [-1, 1]) {
        const lid = new THREE.Mesh(blob(0.0172, 0.0086, 0.003, 12, 8), skin);
        lid.position.copy(at(s * EYE_X, 0.0012, 0.0012));
        lid.rotation.y = s * EYE_X * KX;
        lid.visible = false;
        this.lids.push(lid);
        this.head.add(lid);
      }
      this.head.position.set(0, Y(1.565), 0.008);
      this.upper.add(this.head);
    }

    // --- arms (shoulder -> elbow -> hand)
    const arm = (g: THREE.Group, elbow: THREE.Group, side: number): void => {
      const p = new Part();
      p.add(hoodie, blob(0.058, 0.05, 0.066, 14, 10), 0, -0.006, 0);
      p.add(
        hoodie,
        loft(
          [
            { y: -0.31, rx: 0.047, rz: 0.051 },
            { y: -0.16, rx: 0.051, rz: 0.056 },
            { y: -0.05, rx: 0.056, rz: 0.062 },
            { y: 0.0, rx: 0.05, rz: 0.056 },
          ],
          14,
        ),
      );
      p.build(g);
      const q = new Part();
      q.add(
        hoodie,
        loft(
          [
            { y: -0.222, rx: 0.04, rz: 0.043 },
            { y: -0.12, rx: 0.043, rz: 0.047 },
            { y: 0, rx: 0.0435, rz: 0.0475 },
            { y: 0.022, rx: 0.036, rz: 0.04 },
          ],
          14,
          true,
          false,
          0.5,
        ),
      );
      q.add(
        rib,
        loft(
          [
            { y: -0.262, rx: 0.033, rz: 0.037 },
            { y: -0.25, rx: 0.036, rz: 0.04 },
            { y: -0.218, rx: 0.0385, rz: 0.0415 },
          ],
          14,
          false,
          true,
        ),
      );
      // hand: palm towards the thigh, fingers loosely curled, thumb in front
      const c = -side;
      q.add(skin, blob(0.0155, 0.046, 0.04, 12, 10), 0, -0.305, 0.002);
      [-0.027, -0.009, 0.009, 0.027].forEach((z, i) => {
        const len = [0.9, 1, 1.04, 0.94][i];
        q.add(skin, limb(c * 0.002, -0.338, z, c * 0.01, -0.338 - 0.036 * len, z, 0.0086, 6));
        q.add(skin, limb(c * 0.01, -0.338 - 0.036 * len, z, c * 0.027, -0.338 - 0.064 * len, z, 0.0078, 6));
      });
      q.add(skin, limb(c * 0.004, -0.285, 0.034, c * 0.012, -0.318, 0.053, 0.0108, 6));
      q.add(skin, limb(c * 0.012, -0.318, 0.053, c * 0.02, -0.345, 0.056, 0.0092, 6));
      q.build(elbow);
      elbow.position.y = -0.3;
      g.add(elbow);
      g.position.set(side * 0.194, Y(1.412), 0);
      this.upper.add(g);
    };
    arm(this.armL, this.elbowL, 1);
    arm(this.armR, this.elbowR, -1);

    // --- legs (hip -> knee -> ankle)
    const leg = (g: THREE.Group, knee: THREE.Group, foot: THREE.Group, side: number): void => {
      const p = new Part();
      p.add(
        jeans,
        loft(
          [
            { y: -0.445, rx: 0.0625, rz: 0.067 },
            { y: -0.27, rx: 0.072, rz: 0.078 },
            { y: -0.09, rx: 0.082, rz: 0.092 },
            { y: 0.05, rx: 0.076, rz: 0.09 },
          ],
          16,
        ),
      );
      p.build(g);
      const q = new Part();
      q.add(
        jeans,
        loft(
          [
            { y: -0.4, rx: 0.059, rz: 0.066, z: 0.004 },
            { y: -0.3, rx: 0.058, rz: 0.062 },
            { y: -0.15, rx: 0.063, rz: 0.068, z: -0.005 },
            { y: 0, rx: 0.0595, rz: 0.064 },
            { y: 0.03, rx: 0.05, rz: 0.054 },
          ],
          16,
          true,
          true,
          0.5,
        ),
      );
      q.build(knee);
      // sneaker (pivot at the ankle, sole 8 cm below)
      const f = new Part();
      const slab = new THREE.CapsuleGeometry(0.054, 0.165, 4, 14);
      slab.rotateX(Math.PI / 2);
      slab.scale(1, 0.27, 1);
      f.add(sole, slab, 0, -0.0655, 0.05);
      f.add(
        shoe,
        blob(0.05, 0.05, 0.135, 16, 12, (d) => {
          d.x *= 1 - 0.12 * ss(0.3, 1, d.z);
          if (d.y > 0) d.y *= (1 - 0.56 * ss(-0.1, 0.9, d.z)) * (1 + 0.5 * ss(-0.2, -0.8, d.z));
          d.y = Math.max(d.y, -0.44);
        }),
        0,
        -0.038,
        0.05,
      );
      f.add(shoe, loft([{ y: -0.03, rx: 0.046, rz: 0.052 }, { y: 0.02, rx: 0.044, rz: 0.048 }], 12), 0, 0, -0.012);
      for (const [z, y] of [
        [0.05, 0.0105],
        [0.075, 0.0065],
        [0.1, -0.0005],
        [0.125, -0.0085],
      ]) {
        f.add(lace, limb(-0.021, y, z, 0.021, y, z, 0.0034, 5));
      }
      f.build(foot);
      foot.position.y = -0.42;
      foot.rotation.y = side * 0.13;
      knee.add(foot);
      knee.position.y = -0.43;
      g.add(knee);
      g.position.set(side * 0.088, HIP, 0);
    };
    leg(this.legL, this.kneeL, this.footL, 1);
    leg(this.legR, this.kneeR, this.footR, -1);
    const pelvis = new THREE.Mesh(blob(0.166, 0.085, 0.116, 16, 10), jeansFlat);
    pelvis.position.y = HIP - 0.01;

    this.root.add(this.upper, this.legL, this.legR, pelvis);
  }
}
