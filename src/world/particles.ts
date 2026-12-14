import * as THREE from 'three';

export interface EmitOpts {
  n: number;
  x: number;
  y: number;
  z: number;
  /** random position offset (half extents) */
  sx?: number;
  sy?: number;
  sz?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** random velocity magnitude (uniform in a cube) */
  vr?: number;
  life: number;
  lifeR?: number;
  s0: number;
  s1: number;
  c0: [number, number, number];
  c1?: [number, number, number];
  a?: number;
  g?: number;
  drag?: number;
}

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aSize;
uniform float uScale;
varying vec4 vColor;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(0.1, -mv.z), 420.0);
}`;
const FRAG = /* glsl */ `
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.08, d) * vColor.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** CPU particle pool rendered as soft points. One instance for additive sparks, one for smoke. */
export class Particles {
  readonly points: THREE.Points;
  private max: number;
  private head = 0;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private c0: Float32Array;
  private c1: Float32Array;
  private alpha: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private mat: THREE.ShaderMaterial;
  private alive = 0;

  constructor(max: number, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.alpha = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 } },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 8 : 7;
  }

  /** scale = viewport height in px / (2 tan(fov/2)) */
  setScale(v: number): void {
    this.mat.uniforms.uScale!.value = v;
  }

  emit(o: EmitOpts): void {
    const c1 = o.c1 ?? o.c0;
    for (let k = 0; k < o.n; k++) {
      const i = this.head;
      this.head = (this.head + 1) % this.max;
      const i3 = i * 3;
      this.pos[i3] = o.x + (Math.random() * 2 - 1) * (o.sx ?? 0);
      this.pos[i3 + 1] = o.y + (Math.random() * 2 - 1) * (o.sy ?? 0);
      this.pos[i3 + 2] = o.z + (Math.random() * 2 - 1) * (o.sz ?? 0);
      const vr = o.vr ?? 0;
      this.vel[i3] = (o.vx ?? 0) + (Math.random() * 2 - 1) * vr;
      this.vel[i3 + 1] = (o.vy ?? 0) + (Math.random() * 2 - 1) * vr;
      this.vel[i3 + 2] = (o.vz ?? 0) + (Math.random() * 2 - 1) * vr;
      const life = o.life + Math.random() * (o.lifeR ?? 0);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.s0[i] = o.s0;
      this.s1[i] = o.s1;
      this.c0[i3] = o.c0[0];
      this.c0[i3 + 1] = o.c0[1];
      this.c0[i3 + 2] = o.c0[2];
      this.c1[i3] = c1[0];
      this.c1[i3 + 1] = c1[1];
      this.c1[i3 + 2] = c1[2];
      this.alpha[i] = o.a ?? 1;
      this.grav[i] = o.g ?? 0;
      this.drag[i] = o.drag ?? 0;
    }
    this.alive = Math.max(this.alive, 1);
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      let life = this.life[i]!;
      if (life <= 0) continue;
      life -= dt;
      this.life[i] = life;
      if (life <= 0) {
        this.size[i] = 0;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      alive++;
      const i3 = i * 3;
      const dr = Math.max(0, 1 - this.drag[i]! * dt);
      this.vel[i3] = this.vel[i3]! * dr;
      this.vel[i3 + 1] = (this.vel[i3 + 1]! - this.grav[i]! * dt) * dr;
      this.vel[i3 + 2] = this.vel[i3 + 2]! * dr;
      this.pos[i3] = this.pos[i3]! + this.vel[i3]! * dt;
      this.pos[i3 + 1] = this.pos[i3 + 1]! + this.vel[i3 + 1]! * dt;
      this.pos[i3 + 2] = this.pos[i3 + 2]! + this.vel[i3 + 2]! * dt;
      if (this.pos[i3 + 1]! < 0.03 && this.grav[i]! > 0) {
        this.pos[i3 + 1] = 0.03;
        this.vel[i3 + 1] = -this.vel[i3 + 1]! * 0.35;
      }
      const k = 1 - life / this.maxLife[i]!;
      this.size[i] = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * k;
      const i4 = i * 4;
      this.col[i4] = this.c0[i3]! + (this.c1[i3]! - this.c0[i3]!) * k;
      this.col[i4 + 1] = this.c0[i3 + 1]! + (this.c1[i3 + 1]! - this.c0[i3 + 1]!) * k;
      this.col[i4 + 2] = this.c0[i3 + 2]! + (this.c1[i3 + 2]! - this.c0[i3 + 2]!) * k;
      // fade in quickly, fade out over the second half
      this.col[i4 + 3] = this.alpha[i]! * Math.min(1, k * 8) * Math.min(1, (1 - k) * 2);
    }
    this.alive = alive;
    const geo = this.points.geometry;
    (geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (geo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.size.fill(0);
    for (let i = 3; i < this.col.length; i += 4) this.col[i] = 0;
    this.alive = 1; // force one buffer upload
    this.update(0);
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
