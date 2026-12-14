import * as THREE from 'three';
import type { Tex } from './textures';

function std(color: number, roughness = 0.7, metalness = 0.2, map?: THREE.Texture, tile?: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, map: map ?? null });
  if (tile) m.userData.tile = tile;
  return m;
}
/** Unlit emissive (neon, lamps). Colours may exceed 1 so bloom picks them up. */
export function neon(color: number, mul = 1): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color });
  m.color.multiplyScalar(mul);
  return m;
}

export function makeMats(T: Tex) {
  return {
    wall1: std(0xffffff, 0.78, 0.15, T.wall1, 3),
    wall2: std(0xffffff, 0.78, 0.15, T.wall2, 3),
    wall3: std(0xffffff, 0.78, 0.15, T.wall3, 3),
    ceil: std(0xffffff, 0.85, 0.1, T.ceil, 4),
    floor1: std(0xffffff, 0.72, 0.2, T.floor1, 2),
    floor2: std(0xffffff, 0.72, 0.2, T.floor2, 2),
    floor3: std(0xffffff, 0.72, 0.2, T.floor3, 2),
    hazard: std(0xffffff, 0.7, 0.1, T.hazard, 1),
    trim: std(0x2a2f38, 0.6, 0.35),
    dark: std(0x1a1d23, 0.55, 0.3),
    metal: std(0x7c8591, 0.45, 0.45),
    steel: std(0x596270, 0.5, 0.4),
    gun: std(0x424954, 0.4, 0.5),
    copper: std(0x9a5a34, 0.45, 0.5),
    pipeRed: std(0x8c2f28, 0.55, 0.3),
    pipeBlue: std(0x2f5f8c, 0.55, 0.3),
    rubber: std(0x15171a, 0.9, 0.0),
    yellow: std(0xd4a514, 0.6, 0.2),
    white: std(0xd9dde2, 0.6, 0.1),
    console: std(0x2c3644, 0.5, 0.35),
    crateA: std(0xffffff, 0.8, 0.05, T.crateA),
    crateB: std(0xffffff, 0.8, 0.05, T.crateB),
    crateC: std(0xffffff, 0.8, 0.05, T.crateC),
    cart: std(0x30363f, 0.5, 0.4),
    rackBody: std(0x1d2128, 0.5, 0.4),
    rackFront: std(0xffffff, 0.6, 0.3, T.rack),
    locker: std(0xffffff, 0.45, 0.45, T.locker),
    door: std(0xffffff, 0.55, 0.4, T.door),
    shutter: std(0xffffff, 0.55, 0.4, T.shutter),
    keys: new THREE.MeshBasicMaterial({ map: T.keys }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0c1420, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.55, depthWrite: false }),
    // fixed neon accents
    neonCyan: neon(0x1fd8ff, 1.3),
    neonMagenta: neon(0xff2fc8, 1.3),
    neonAmber: neon(0xff9a10, 1.3),
    neonRed: neon(0xff2212, 1.3),
    neonGreen: neon(0x2dff6a, 1.25),
    // state-driven (colour set every frame by the sector)
    lamp1: neon(0xffffff),
    neon1: neon(0x35e6ff),
    cable1: std(0x1b1e22, 0.7, 0.1),
    status1: neon(0xff2a1a),
    lamp2: neon(0xf0eaff, 1.4),
    status2: neon(0xffa91f),
    lamp3: neon(0xffffff),
    neon3: neon(0xff5a1f),
  };
}
export type Mats = ReturnType<typeof makeMats>;
