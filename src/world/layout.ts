import type { Interactable, PlayerPose, SectorId } from './api';

/** All coordinates in meters. Progress direction is -Z, floor at y = 0. */
export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const EYE = 1.65;
export const RADIUS = 0.35;
export const WALL_T = 0.4;
export const DOOR_W = 3.2;
export const DOOR_H = 3.2;

export const S1: Rect = { minX: -8, maxX: 8, minZ: -18, maxZ: 0 };
export const C1: Rect = { minX: -2, maxX: 2, minZ: -24, maxZ: -18 };
export const S2: Rect = { minX: -8, maxX: 8, minZ: -40, maxZ: -24 };
export const C2: Rect = { minX: -2, maxX: 2, minZ: -46, maxZ: -40 };
export const S3: Rect = { minX: -11, maxX: 11, minZ: -68, maxZ: -46 };
export const H1 = 5;
export const H2 = 5;
export const H3 = 9;
export const HC = 3.4;

/** Union of rects the player centre may be in (safety net behind the colliders). */
export const WALKABLE: Rect[] = [S1, C1, S2, C2, S3];

export const AIRLOCK_Z = -18.2;
export const SHUTTER_Z = -40.2;
/** Sector boundaries (player z): > -21 => 1, > -43 => 2, else 3. */
export const SECTOR_Z12 = -21;
export const SECTOR_Z23 = -43;

export const REACTOR = { x: 0, z: -57, r: 3.5 };
export const DRONE_CRASH = { x: 6.4, z: -62.6 };

export const TERMINALS: Record<SectorId, { x: number; z: number }> = {
  1: { x: 2.4, z: -8.2 },
  2: { x: -2.2, z: -30.6 },
  3: { x: -2.6, z: -52.5 },
};

export const SPAWNS: Record<SectorId, { x: number; z: number }> = {
  1: { x: 0, z: -2 },
  2: { x: 0, z: -26 },
  3: { x: 0, z: -48 },
};

export const INTERACTABLES: Interactable[] = [
  { id: 's1-terminal', kind: 'terminal', sector: 1, label: 'Terminal · Storage Bay' },
  { id: 's1-bridge', kind: 'bridge', sector: 1, label: 'Strombrücke' },
  { id: 's1-airlock', kind: 'door', sector: 1, label: 'Schleuse → Security Hub' },
  { id: 's2-terminal', kind: 'terminal', sector: 2, label: 'Terminal · Security Hub' },
  { id: 's2-vault', kind: 'vault', sector: 2, label: 'Daten-Tresor' },
  { id: 's2-shutters', kind: 'door', sector: 2, label: 'Sicherheitsschotts → Core Reactor' },
  { id: 's3-terminal', kind: 'terminal', sector: 3, label: 'Terminal · Core Reactor' },
  { id: 's3-rack', kind: 'rack', sector: 3, label: 'Überhitztes Server-Rack' },
  { id: 's3-backup', kind: 'rack', sector: 3, label: 'Backup-Konsole' },
  { id: 's3-reactor', kind: 'reactor', sector: 3, label: 'Hauptreaktor' },
];

export function itemById(id: string): Interactable {
  const it = INTERACTABLES.find((i) => i.id === id);
  if (!it) throw new Error(`unknown interactable ${id}`);
  return it;
}

/** Pose at (x, z) at eye height looking at the target point. */
export function lookPose(x: number, z: number, tx: number, ty: number, tz: number): PlayerPose {
  const dx = tx - x;
  const dz = tz - z;
  const dy = ty - EYE;
  return {
    x,
    y: EYE,
    z,
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

export function sectorOfZ(z: number): SectorId {
  return z > SECTOR_Z12 ? 1 : z > SECTOR_Z23 ? 2 : 3;
}
