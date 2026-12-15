/**
 * CONTRACT for the 3D world (Three.js). Implementation: src/world/index.ts
 *   export function createWorld(container: HTMLElement, opts?: WorldOptions): World
 *
 * The world is ONE continuous facility ("Facility 09") with three sectors in a row,
 * separated by doors that only open through effects triggered by the game logic:
 *
 *   [Sector 1 Storage Bay] --airlock--> [Sector 2 Security Hub] --blast shutters--> [Sector 3 Core Reactor]
 *
 * The world knows nothing about Linux or missions. The game calls fx(...) and the world animates.
 */

export type SectorId = 1 | 2 | 3;

/** One-shot, idempotent world reactions. Calling an already-applied effect again is a no-op. */
export type FxId =
  // --- Sector 1: Storage Bay -------------------------------------------------
  | 'S1_CODE_ACCEPTED' // keypad next to the airlock switches from red to amber, code digits light up
  | 'S1_POWER_ON' // power bridge spools up: arcs between two pylons, cables glow, room lights go from dim red emergency light to normal cool light
  | 'S1_AIRLOCK_OPEN' // airlock to sector 2 slides open with steam particles, status light green
  // --- Sector 2: Security Hub ------------------------------------------------
  | 'S2_FRAGMENT_1' // 1st of 3 key-fragment indicators on the data vault lights up
  | 'S2_FRAGMENT_2'
  | 'S2_FRAGMENT_3'
  | 'S2_VAULT_OPEN' // vault door swings/slides open, glowing data core inside, particle burst
  | 'S2_SCRIPT_ARMED' // control panel of the blast shutters switches from red "LOCKED" to amber "ARMED" (the repair script became executable)
  | 'S2_SHUTTERS_OPEN' // blast shutters to sector 3 retract upward segment by segment, sparks + dust particles
  // --- Sector 3: Core Reactor ------------------------------------------------
  | 'S3_DRONE_TAGGED' // a target marker (ring + "PID 6660" label) locks onto the rogue drone and follows it; disappears when the drone is down
  | 'S3_DRONE_DOWN' // the rogue drone circling the room loses power, spirals down, crashes with sparks + smoke, stays as wreck
  | 'S3_MINER_DOWN' // the overheating server rack (red, smoking, glitching) cools down: smoke stops, LEDs turn green
  | 'S3_DISK_FREED' // storage gauge next to the backup console drops from a full red bar ("/var 100%") to a short green one
  | 'S3_BACKUP_RESTORED' // backup console / core memory pillar fills up with light (blue data columns rising)
  | 'S3_REACTOR_STABLE'; // reactor core goes from unstable red/orange flicker to calm cyan glow, shockwave ring, all lights to calm, celebratory particles

/**
 * Short, repeatable reactions to something that just happened at a terminal. They leave no lasting
 * state: nothing is saved, hasFx() does not know them, and reset() needs no special handling.
 * A pulse that makes no sense any more (drone already down, vault already open) is a no-op.
 */
export type PulseId =
  | 'S1_KEYPAD_DENIED' // keypad next to the airlock flashes red twice (wrong access code)
  | 'S2_VAULT_DENIED' // the vault's fragment indicators flash red and the door shudders (wrong key)
  | 'S3_DRONE_AGITATED' // the rogue drone flares red, jerks and circles faster for ~3 s (it ignored SIGTERM)
  | 'S3_RACK_SURGE' // the overheating rack spits a burst of sparks and smoke (kill without the needed rights)
  | 'S3_REACTOR_SURGE'; // the reactor core flares up with arcs for ~2 s (restart refused or failed)

export type InteractableKind = 'terminal' | 'door' | 'vault' | 'rack' | 'reactor' | 'bridge' | 'sign';

export interface Interactable {
  /** Stable ids, see list in docs/WORLD_SPEC.md (e.g. "s1-terminal", "s1-airlock"). */
  id: string;
  kind: InteractableKind;
  sector: SectorId;
  /** Short label for the HUD prompt, German (e.g. "Terminal", "Schleuse"). */
  label: string;
}

export type WorldSound = 'footstep' | 'spark' | 'explosion';

export interface WorldOptions {
  /** World-originated sounds (footsteps, drone impact, random sparks). */
  onSound?: (name: WorldSound) => void;
  /** Rendering quality; 'low' disables post-processing & reduces particles (used by headless QA). */
  quality?: 'high' | 'low';
}

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  /** Radians. yaw 0 looks toward -Z (direction of progress: sector 1 -> 3). */
  yaw: number;
  pitch: number;
}

export interface World {
  readonly canvas: HTMLCanvasElement;

  /** Start the render loop. */
  start(): void;
  dispose(): void;

  /**
   * Enable/disable player movement + look. When disabled (terminal open, menus) the world keeps
   * rendering and animating but ignores input and releases pointer lock.
   */
  setControlsEnabled(enabled: boolean): void;
  /** Controller sticks, each -1..1 (moveY: forward, lookY: up). Ignored while controls are disabled. */
  setAnalogInput(input: { moveX: number; moveY: number; lookX: number; lookY: number; run: boolean }): void;
  /** Ask for pointer lock (must be called from a user gesture). Movement via WASD also works unlocked. */
  requestPointerLock(): void;
  isPointerLocked(): boolean;
  onPointerLockChange(cb: (locked: boolean) => void): void;

  /** Trigger an animated effect. */
  fx(id: FxId): void;
  /** Play a short reaction that leaves no state behind. */
  pulse(id: PulseId): void;
  /** Apply effects instantly without animation/particles (restoring a savegame). */
  applyInstant(ids: FxId[]): void;
  /** True if the effect was already applied. */
  hasFx(id: FxId): boolean;
  /** Reset the whole world to its initial broken state (new game). */
  reset(): void;

  /** Put the player at the spawn point of a sector, facing its main terminal. */
  teleportToSector(sector: SectorId): void;
  getCurrentSector(): SectorId;
  onSectorChange(cb: (sector: SectorId) => void): void;

  /** Interactable the player currently looks at within ~3m, or null. */
  getFocused(): Interactable | null;
  onFocusChange(cb: (item: Interactable | null) => void): void;

  /** Companion drone TUX-9: pulses its eye/antenna while talking. */
  setTuxTalking(talking: boolean): void;

  /** QA / debug helpers. */
  debug: {
    getPose(): PlayerPose;
    setPose(pose: Partial<PlayerPose>): void;
    /** Good screenshot viewpoints per sector: overview pose from player eye height. */
    viewpoint(sector: SectorId, name?: string): PlayerPose;
    /** Fast-forward all running effect animations to their end state. */
    finishAnimations(): void;
    /** Renderer stats: draw calls, triangles, fps (rolling average). */
    stats(): { calls: number; triangles: number; fps: number };
    /** Resolves to true once the scanned model of Alex is shown, false if the procedural stand-in stays. */
    alexScan(): Promise<boolean>;
  };
}
