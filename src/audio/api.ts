/**
 * CONTRACT for procedural WebAudio. Implementation: src/audio/index.ts
 *   export function createAudio(): AudioApi
 * No audio files — everything is synthesized (oscillators, noise buffers, filters, envelopes).
 */

export type SfxName =
  | 'key' // single terminal keystroke click (very short, slightly randomized pitch)
  | 'enter' // return key, a bit heavier
  | 'error' // command failed: low short buzz
  | 'success' // mission step done: bright two-note chime
  | 'unlock' // new command unlocked / code accepted: rising arpeggio
  | 'door' // heavy door hydraulics: hiss + servo sweep + clunk (~1.6s)
  | 'powerup' // power bridge spooling up: rising hum + sparkle (~1.5s)
  | 'spark' // electric zap
  | 'explosion' // drone crash: noise burst + low thump
  | 'vault' // vault bolts retracting: several metallic clanks
  | 'tux' // companion speaks: short friendly blip sequence
  | 'footstep' // soft metallic footstep
  | 'ui-open' // terminal / panel opens
  | 'ui-close'
  | 'sector' // sector transition whoosh
  | 'victory'; // multi-second triumphant chord progression

export type AmbientMode = 'off' | 'tense' | 'calm' | 'victory';

export interface AudioApi {
  /** Create/resume the AudioContext. Must be safe to call repeatedly; call from a user gesture. */
  init(): void;
  play(name: SfxName, opts?: { volume?: number }): void;
  /** Looping warning siren (two-tone, not annoying, ducked under the rest). */
  setAlarm(on: boolean): void;
  /** Subtle ambient synth pad + machine room hum. Cross-fades between modes. */
  setAmbient(mode: AmbientMode): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}
