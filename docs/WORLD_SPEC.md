# World spec — Facility 09

Units: meters. Floor y = 0, eye height 1.65, player radius 0.35. Progress direction is **−Z**; yaw 0 looks to −Z, yaw +π/2 looks to −X. Everything is procedural (no assets).

## Layout (top view, −Z is up)

```
 z=-68 ┌──────────────────────────────────────────┐
       │ tank   [status screen on far wall]  tank │   SECTOR 3  "Core Reactor"
       │                                          │   x −11..11, z −68..−46, ceiling 9
       │ backup      ( reactor  )      racks      │   reactor centre (0,−57), platform r 3.5 (solid)
       │ pillar      ( r = 3.5  )      (hot = #2) │   backup pillar x≈−10, z −59..−55
       │                [terminal]                │   hot rack (10.45,−56.55); terminal (−2.6,−52.5)
       │                 spawn (0,−48)            │   drone orbit r≈6.3 @ 3–5 m, crash site (6.4,−62.6)
 z=-46 └──────────────┐      ┌───────────────────┘
                      │ C2   │  corridor x −2..2, z −46..−40, ceiling 3.4
 z=-40 ┌──────────────┘▒▒▒▒▒▒└───────────┐   ▒ = blast shutters `s2-shutters` (z −40.4..−40, x −1.6..1.6)
       │ lockers        desk             │   SECTOR 2  "Security Hub"
       │ +laser   (monitor ring)   VAULT │   x −8..8, z −40..−24, ceiling 5
       │ grid      (0,−31.5)      (east) │   vault door centre (7.4, 1.9, −32), rolls to +Z when opened
       │        [terminal] (−2.2,−30.6)  │
       │          spawn (0,−26)          │
 z=-24 └──────────────┐      ┌───────────┘
                      │ C1   │  corridor x −2..2, z −24..−18
 z=-18 ┌──────────────┘██████└───────────┐   █ = airlock `s1-airlock` (z −18.4..−18, x −1.6..1.6), keypad at x 2.45
       │ bridge pylons          crates   │   SECTOR 1  "Storage Bay"
       │ (−5.6/−3.4,−13.2)      shelf    │   x −8..8, z −18..0, ceiling 5
       │ shelves   [terminal]   racks    │   terminal (2.4,−8.2)
       │ shelves   crates       shelves  │
       │          spawn (0,−2)           │
 z=0   └─────────────────────────────────┘
```

Sector detection (player z): `z > −21` → 1, `z > −43` → 2, else 3 (boundaries sit mid-corridor).
Doors: opening 3.2 × 3.2 m. Airlock collider is removed at 80 % of `S1_AIRLOCK_OPEN`, shutter collider at 90 % of `S2_SHUTTERS_OPEN`.

## Interactables (focus = looked at within 3.2 m, proxy boxes)

| id | kind | label | where |
|---|---|---|---|
| `s1-terminal` | terminal | Terminal · Storage Bay | (2.4, −8.2), screen faces +Z |
| `s1-bridge` | bridge | Strombrücke | pylons at x −5.6 / −3.4, z −13.2 |
| `s1-airlock` | door | Schleuse → Security Hub | door leaves (until open) + keypad right of the door (always) |
| `s2-terminal` | terminal | Terminal · Security Hub | (−2.2, −30.6) |
| `s2-vault` | vault | Daten-Tresor | east wall, z −34..−30 |
| `s2-shutters` | door | Sicherheitsschotts → Core Reactor | shutter (until open) + status panel right of it (always) |
| `s3-terminal` | terminal | Terminal · Core Reactor | (−2.6, −52.5) |
| `s3-rack` | rack | Überhitztes Server-Rack | east wall (10.45, −56.55) |
| `s3-backup` | rack | Backup-Konsole | west wall, z −59..−55 |
| `s3-reactor` | reactor | Hauptreaktor | box ±2.6 m around (0, −57), reachable from the railing |

## Viewpoints (`debug.viewpoint(sector, name?)`)

- default (no name): overview from just behind the spawn, looking into the room.
- sector 1: `airlock`, `bridge`, `keypad` (close-up of the keypad) · sector 2: `vault`, `shutters` · sector 3: `reactor`, `rack`, `drone`, `backup`
  (`drone` aims at the live drone from ~4.5 m outside its orbit, so the pose depends on the moment it is called; it looks at the wreck once `S3_DRONE_DOWN` is applied. `shutters` shows the shutters with the script status display; `backup` shows the backup console with the `/var` gauge from the room side).

## Effects → what changes

| fx | duration | visible result |
|---|---|---|
| `S1_CODE_ACCEPTED` | 1.5 s | keypad red → amber, digits appear one by one |
| `S1_POWER_ON` | 3.6 s | sparks, then a steady arc between the pylons; cables pulse; emergency red → cool white/cyan room light, beacons stop |
| `S1_AIRLOCK_OPEN` | 3.0 s | leaves slide into the wall, steam, status bar + keypad green, passable |
| `S2_FRAGMENT_1..3` | 1.5 s | vault sockets 1..3 light up cyan |
| `S2_VAULT_OPEN` | 4.0 s | wheel spins, door pulls out and rolls aside (+Z), glowing data core, burst |
| `S2_SCRIPT_ARMED` | 1.2 s | script status display above the shutter panel (x 2.45, y 1.93, z −40, facing +Z): red `LOCKED` → amber `ARMED` (small spark burst); shows green `OPEN` once `S2_SHUTTERS_OPEN` runs |
| `S2_SHUTTERS_OPEN` | 3.8 s | 5 segments retract upward (top first), sparks + dust, amber → green, lasers off, passable |
| `S3_DRONE_TAGGED` | 1.0 s | amber target marker (ring, rotating ticks, `PID 6660` label; billboarded) shrinks onto the drone and follows it; vanishes as soon as `S3_DRONE_DOWN` starts or is already applied |
| `S3_DRONE_DOWN` | 3.4 s | drone sputters, spirals down, explodes on the floor (`onSound('explosion')`), smoking wreck stays |
| `S3_MINER_DOWN` | 3.0 s | hot rack cools: red glow + smoke fade, LEDs flip to green |
| `S3_DISK_FREED` | 2.5 s | `/var` gauge on a stand on top of the backup console (x −9.2, y 1.5, z −57, facing +X): full red bar `/var 100%` (visible from the start) drops to a short green bar `/var 12%` |
| `S3_BACKUP_RESTORED` | 3.5 s | four blue data columns rise in the memory pillar |
| `S3_REACTOR_STABLE` | 4.0 s | core red/orange → cyan, rings settle into synchronized rotation, shockwave, calm bright lighting, ~8 s rising particles |

## Pulses (`pulse(id)`)

Short, repeatable reactions without persistent state: not in `hasFx`, nothing for `applyInstant`, `reset()` lets them end. Calling a pulse again restarts it. A pulse is a no-op once the effect in the last column is applied (and ends early if it is applied while the pulse runs). Pulse timers advance only while the sector is rendered.

| pulse | duration | visible result | no-op after |
|---|---|---|---|
| `S1_KEYPAD_DENIED` | 0.8 s | keypad at (2.45, 1.4, −17.9) flashes red twice (`DENIED`), red glow + light | `S1_AIRLOCK_OPEN` |
| `S2_VAULT_DENIED` | 0.8 s | the three vault sockets (east wall, y 3.68) flash red twice, door shudders; afterwards back to the exact previous state (lit fragments stay lit) | `S2_VAULT_OPEN` |
| `S3_DRONE_AGITATED` | 3 s | drone flares red (big halo, bright eye, brighter light), jerks and orbits up to 2.3× faster, then calms down | `S3_DRONE_DOWN` |
| `S3_RACK_SURGE` | 1.5 s | hot rack (10.45, −56.55) spits sparks and smoke into the room, red glow flares | `S3_MINER_DOWN` |
| `S3_REACTOR_SURGE` | 2 s | reactor core flares white-orange, rings spin up, jagged arcs and sparks around the core | `S3_REACTOR_STABLE` |

World sounds: `onSound('spark')` is emitted at the start of the drone/rack/reactor pulses.

All effects are idempotent and order-independent; `applyInstant` / `debug.finishAnimations` jump to the end state without particles or sounds; `reset()` restores the broken state.

## Implementation notes

- Files: `index.ts` (renderer, loop, light pool, focus, fx state), `layout.ts` (all coordinates), `build.ts` (geometry batcher, LEDs, screens, helpers), `textures.ts`, `materials.ts`, `props.ts`, `player.ts`, `particles.ts`, `sector1..3.ts`, `drone.ts`, `tux.ts`.
- Lighting: hemisphere + weak directional + a pool of 8 point lights (4 primary + 4 secondary per sector, cross-faded in the corridors); everything else is emissive / additive sprites and cones. No shadow maps.
- `quality: 'low'`: no post-processing, no MSAA, pixel ratio 1, ~⅓ particles, fewer haze sprites / light shafts.
- Collision: static AABBs + two circle types (reactor platform, coolant tanks), circle-vs-box push-out with ≤ 0.1 m substeps, plus a walkable-rect safety net.
- Controls: WASD / arrows (strafe), Shift = run, pointer-lock mouse look. A click on the canvas requests pointer lock while controls are enabled.
