# Politicians Heaven — Stage 3B+3C (Journalists, Winged Handcuffs & Boss Rework) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove all alpha dragon enemies and dragon bosses from Politicians Heaven, replacing them with 5 Journalist archetypes, rare flying kamikaze **Cătușe cu Aripi de Înger**, themed Stage 1 & Stage 2 bosses (**Carul de Reportaj „Breaking News”** and **Instanța Supremă**), and an escalated 2-phase **Ion Iliescu** fight (old Phase 2 promoted to Phase 1, brand-new Phase 2 with rotating Clock-Hand Sweep Beams, hostile Temporal Slow Zones, triple-ring charges, and Winged Handcuff summons).

**Architecture:** Builds cleanly on Stage 3A (`bear` and macro-biomes stay intact). Replaces old `EnemyKind` values across `types.ts`, `director.ts`, and `simulation.ts`, adds `SweepBeamState` and hostile `"temporal"` ground zones (`zones.ts`), bumps `PROTOCOL_VERSION = "0.4.0"` with smooth 60 Hz Co-op beam interpolation (`sync.ts`), replaces `dragonModel.ts` with modular toon rigs (`journalistModels.ts`, `handcuffModel.ts`, `bossModels.ts`) and updates `iliescuModel.ts`, `vfx.ts`, `audio.ts`, `hud.ts`, and `items.ts`.

**Tech Stack:** TypeScript, Three.js (`MeshToonMaterial`, shared geometries/materials), Vitest, Vite, Node WebSocket server (`server/`).

**Spec:** `docs/superpowers/specs/2026-12-17-stage3bc-enemies-bosses-design.md`

## Global Constraints

- Prerequisite: Stage 3A is merged and live (`"bear"`, `"heal"` drops, macro-biomes intact).
- Zero Three.js or DOM imports inside `src/game/` and `src/net/`.
- Zero remaining `"Dragon"` strings in active player-facing copy (`items.ts`, `hud.ts`, `director.ts`, `simulation.ts`) and zero legacy cedillas (`ş ţ Ş Ţ`), enforced by `src/copy.test.ts`.
- Delete `src/render/dragonModel.ts` once all dragon references are replaced.
- Keep `PROTOCOL_VERSION = "0.4.0"` synchronized between client and `BC250` server (deploy together).

## Review Focus

- **Handcuff contact double-hit, stun-freeze & Co-op `NaN`:** Skip generic contact damage for `handcuff`, tick `fuseTimer` outside `stunTimer <= 0`, use `e.damage` without double-applying `dmgMult`, splice directly on detonation without calling `handleEnemyDeath`, and restore `fuseDuration: HANDCUFF_FUSE_DURATION` in `unpackEnemy`. (Pinned in Task 1 & Task 2.)
- **Hostile `"temporal"` zone spawn-frame hit & i-frame face-tank exploit:** Initialize `"temporal"` zones with `tickTimer = tickInterval` (no instant hit on spawn), branch `tickGroundZones` to target alive players, and apply temporal DoT respecting `p.invulnTimer > 0` *without* refreshing full `HIT_INVULN = 0.45 s`. (Pinned in Task 3.)
- **Iliescu Phase 2 skip on burst damage:** Check `hp <= maxHp * 0.5 && bossPhase === 1` *above* `if (enemy.hp <= 0)` in `damageEnemy` and clamp `enemy.hp = Math.max(1, enemy.hp)`, resetting charge timers so 51% → 0% burst cannot bypass Phase 2. (Pinned in Task 4.)
- **Phantom `SweepBeamState` after boss death / stage change & 20 Hz Co-op stutter:** Remove beams immediately when `ownerEnemyId` dies or disappears, clear `state.sweepBeams = []` in `createRunState` and `advanceStage`, pack `w` (`angularSpeed`) in `NetSweepBeam`, and advance `elapsed`/`angle` inside `stepCoopInterpolation`. (Pinned in Task 1 & Task 4.)
- **Paparazzi slow ordering & Co-op audio spam:** Apply Paparazzi flash slow *before* `damagePlayer` (so `HIT_INVULN` doesn't block the slow), and add `"flash"` and `"handcuffFuse"` to `DISTANT_CULL_SOUNDS` in `main.ts`. (Pinned in Task 2 & Task 7.)

---

### Task 1: Shared Types, Archetypes, Director & Protocol (`0.4.0`)

**Files:**
- Modify: `src/game/types.ts`
- Modify: `src/game/director.ts`
- Modify: `src/net/protocol.ts`
- Modify: `src/net/sync.ts`
- Test: `src/game/director.test.ts`, `src/net/protocol.test.ts`, `src/net/sync.test.ts`

**Interfaces:**
- Produces in `src/game/types.ts`:
  - `EnemyKind = "reporter" | "paparazzi" | "anchor" | "cameraman" | "editor" | "handcuff" | "bear" | "mediaBoss" | "justiceBoss" | "iliescu"`
  - `GroundZoneKind = "whiskey" | "holy" | "toxic" | "temporal"`
  - `FireballTelegraph.kind?: "news" | "gavel" | "clock"`
  - `EnemyState` adds `fuseTimer: number; fuseDuration: number`
  - `SweepBeamState { id: number; ownerEnemyId: number; x: number; z: number; angle: number; angularSpeed: number; armCount: 2; length: number; halfWidth: number; damage: number; elapsed: number; telegraphDuration: number; activeDuration: number; playerHitCooldowns: Record<string, number> }`
  - `RunState.sweepBeams: SweepBeamState[]`
  - `SoundName` adds `"handcuffFuse" | "flash"`
- Produces in `src/game/director.ts`:
  - `export const HANDCUFF_FUSE_DURATION = 0.52;`
  - Updated `isBossKind`, `getStageConfig` (`mediaBoss`, `justiceBoss`, `iliescu`), `ENEMY_ARCHETYPES` (exact spec stats), `pickEnemyKind` (Journalists + rare `handcuff` from `>= 35 s`, never `bear`/`editor`/bosses).
- Produces in `src/net/protocol.ts` & `src/net/sync.ts`:
  - `PROTOCOL_VERSION = "0.4.0"`
  - `NetEnemy.ft?: number` (`unpackEnemy` sets `fuseTimer: ne.ft ?? 0`, `fuseDuration: HANDCUFF_FUSE_DURATION`)
  - `NetSweepBeam { id, x, z, a, w, l, hw, e, td, ad }` packed on `NetSnapshot.sweepBeams`, unpacked in `UnpackedSnapshotEntities`, applied in `applySnapshot`, and interpolated (`elapsed += dt`, active `angle += angularSpeed * dt`) in `stepCoopInterpolation`.

- [ ] **Step 1: Write failing tests in `director.test.ts`, `protocol.test.ts`, and `sync.test.ts`**

- `director.test.ts`: assert `isBossKind` matches only `mediaBoss`, `justiceBoss`, `iliescu`; Stage 1/2/3 `bossKind` maps accordingly; `0–35 s` spawns `100%` `"reporter"`; `35–75 s` includes `"paparazzi"` and rare `"handcuff"`; `115 s+` includes `"anchor"` and `"cameraman"`; zero `"Dragon"` names in `ENEMY_ARCHETYPES`.
- `protocol.test.ts`: assert `PROTOCOL_VERSION === "0.4.0"`; pack/unpack `handcuff` with `fuseTimer = 0.35` restores `fuseDuration = 0.52`; pack/unpack `sweepBeams` preserves `angle`, `angularSpeed`, `length`, `halfWidth`, `elapsed`, `telegraphDuration`, `activeDuration`; full Co-op stress snapshot including `sweepBeams` stays within existing `28 KB` / `7.5 KB` bandwidth bounds.
- `sync.test.ts`: assert `stepCoopInterpolation` advances `sweepBeams[0].elapsed` during telegraph without rotating `angle`, and advances both `elapsed` and `angle += angularSpeed * dt` during active phase.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/game/director.test.ts src/net/protocol.test.ts src/net/sync.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement types, director, protocol `0.4.0`, and beam interpolation**

Update `src/game/types.ts`, `src/game/director.ts`, `src/net/protocol.ts`, and `src/net/sync.ts` per Interfaces above.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/game/director.test.ts src/net/protocol.test.ts src/net/sync.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/types.ts src/game/director.ts src/net/protocol.ts src/net/sync.ts src/game/director.test.ts src/net/protocol.test.ts src/net/sync.test.ts
git commit -m "feat(stage3bc): replace enemy/boss taxonomy, add SweepBeamState, and bump protocol 0.4.0"
```

---

### Task 2: Journalist AI & Kamikaze Winged Handcuffs (`simulation.ts`)

**Files:**
- Modify: `src/game/simulation.ts`
- Test: `src/game/simulation.test.ts`

**Interfaces:**
- Consumes: `ENEMY_ARCHETYPES`, `HANDCUFF_FUSE_DURATION`, `pickEnemyKind` from `src/game/director.ts`.
- Produces in `src/game/simulation.ts`:
  - Updated wave spawn (`packSize = kind === "reporter" ? 2 : 1`, passes `ENEMY_ARCHETYPES[kind].ignoreLow` to `resolveCircleWorld`), elite timer spawning `"editor"` (`nextEliteAtSec = 120`, then `+= 180`).
  - `paparazzi` Camera Flash (`<= 7.2 u`, `3.6 s` CD, tall LOS check, slow `0.22 / 0.8 s` applied before `damagePlayer`, `"flash"` SFX + white burst).
  - `cameraman` ranged `"news"` spotlight orb (`8.5–13.5 u` kiting, `2.5 s` CD, tall LOS check).
  - `editor` walk-while-firing `3`-orb `"news"` spread (`0.28 rad`, `<= 16.5 u`, `3.2 s` CD, `0.75 * e.damage`).
  - `handcuff` airborne kamikaze (`fuseTimer` armed at `<= 3.1 u`, ticked outside `stunTimer <= 0`, excluded from generic contact damage, `3.6 u` AoE detonation using `e.damage` + `moveCircleSubstepped` push + self-destruct without `handleEnemyDeath`; killing before detonation awards normal XP/gold with no explosion).

- [ ] **Step 1: Write failing tests in `src/game/simulation.test.ts`**

Add focused tests:
1. `test("paparazzi camera flash slows and damages player when LOS clear, and is blocked by tall collider")`
2. `test("cameraman kites and fires news spotlight orb; editor fires 3-orb news spread")`
3. `test("handcuff arms 0.52s fuse within 3.1u, does not freeze when stunned, skips contact double-hit, explodes 3.6u AoE with 0 XP/gold")`
4. `test("killing armed handcuff before fuse expires awards XP/gold with no explosion")`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/game/simulation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Journalist & Winged Handcuff AI and clean old kind branches in `src/game/simulation.ts`**

Update every old kind branch (`attackCooldown`, death burst colors, elite bonus/stun-cap/despawn, wave spawn `packSize` & `ignoreLow`, fireball impact colors/SFX for `"news" | "gavel" | "clock"`), initialize `fuseTimer: 0, fuseDuration: HANDCUFF_FUSE_DURATION` in `spawnEnemy`, and implement `paparazzi`, `cameraman`, `editor`, and `handcuff` behaviors per spec §2.3–2.5.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/game/simulation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/simulation.ts src/game/simulation.test.ts
git commit -m "feat(stage3bc): implement journalist archetypes and kamikaze winged handcuffs AI"
```

---

### Task 3: Hostile Temporal Ground Zones (`zones.ts`, `simulation.ts`)

**Files:**
- Modify: `src/game/zones.ts`
- Modify: `src/game/simulation.ts`
- Test: `src/game/zones.test.ts`

**Interfaces:**
- Consumes: `GroundZoneKind = "whiskey" | "holy" | "toxic" | "temporal"`.
- Produces in `src/game/zones.ts`:
  - Extended `ZoneHooks`: adds `damagePlayerTemporal(player: PlayerState, amount: number): void` and `slowPlayer(player: PlayerState, factor: number, duration: number): void`.
  - `spawnGroundZone`: sets initial `tickTimer = init.kind === "temporal" ? init.tickInterval : 0` (arming delay prevents spawn-frame hit).
  - `tickGroundZones`: branches `if (z.kind === "temporal")` to target alive players inside `z.radius` (applies `slowPlayer(p, z.slowFactor, 0.75)` and `damagePlayerTemporal(p, z.damagePerTick)` — does NOT damage enemies).

- [ ] **Step 1: Write failing tests in `src/game/zones.test.ts`**

Add tests:
- `test("temporal ground zone waits tickInterval before first tick, damages & slows alive players, and ignores enemies")`
- `test("temporal ground zone respects player invulnTimer (Dodge) without granting HIT_INVULN")`

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/game/zones.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement hostile `"temporal"` branch in `src/game/zones.ts` and hook in `src/game/simulation.ts`**

In `simulation.ts`, pass `damagePlayerTemporal` (reduces `p.hp` when `p.invulnTimer <= 0`, triggers `hitFlashTimer = 0.14`, emits `damageNumber` + handles downed transition if `p.hp <= 0`, WITHOUT setting `p.invulnTimer = HIT_INVULN`) and `slowPlayer` (sets `p.slowTimer`/`p.slowFactor` when `p.invulnTimer <= 0`).

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/game/zones.test.ts src/game/simulation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/zones.ts src/game/simulation.ts src/game/zones.test.ts
git commit -m "feat(stage3bc): add hostile temporal ground zones for Iliescu Phase 2"
```

---

### Task 4: Boss Rework (`mediaBoss`, `justiceBoss`) & Escalated Ion Iliescu + `SweepBeamState` (`simulation.ts`)

**Files:**
- Modify: `src/game/simulation.ts`
- Test: `src/game/simulation.test.ts`

**Interfaces:**
- Consumes: `SweepBeamState`, `spawnGroundZone` (`"temporal"`), `mediaBoss`, `justiceBoss`, `iliescu` from Tasks 1–3.
- Produces in `src/game/simulation.ts`:
  - `state.sweepBeams = []` initialized in `createRunState` and cleared in `advanceStage`.
  - `updateSweepBeams(state, dt, events)`: removes beams whose `ownerEnemyId` is dead/missing, anchors `(x, z)` to owner, advances `elapsed` and active `angle += angularSpeed * dt`, tests point-to-segment distance for both arms (`dir = (sin(a), cos(a))` and `a + Math.PI`) against alive players with `0.45 s` per-player ICD and Dodge i-frame respect.
  - `mediaBoss` 3-pattern cycle (`news` 5-fan, ram, `reporter`+`paparazzi` adds).
  - `justiceBoss` 3-pattern cycle (`gavel` 6-fan slow, `8.5 u` freezing gavel slam + ram, `2 handcuff + 2 anchor` adds).
  - `iliescu` Phase 1 (`speedMult = 1.18`, `cdMult = 0.78`, `8`-orb radial `clock`, double-ring `6.5 u + 10.5 u` charge, `cameraman + anchor` adds, `calloutTimer = 2.4` on spawn).
  - `iliescu` Phase transition in `damageEnemy` ABOVE `if (enemy.hp <= 0)`: triggers at `enemy.hp <= enemy.maxHp * 0.5 && enemy.bossPhase === 1`, clamps `hp = Math.max(1, enemy.hp)`, sets `bossPhase = 2`, `phaseTransitionTimer = 1.2`, `calloutTimer = 2.6`, `bossPatternIndex = 0`, `bossChargeTelegraph = 0`, `bossChargeTimer = 0`, `bossPhaseTimer = 0.8`.
  - `iliescu` Phase 2 (`speedMult = 1.32`, `cdMult = 0.66`, 4-pattern cycle):
    - `0`: `SweepBeamState` (`length: 15.5`, `halfWidth: 0.85`, `telegraphDuration: 0.75`, `activeDuration: 1.85`, `angularSpeed: 1.15`, `bossPhaseTimer = 3.1`, Iliescu slows to `0.35 * speed` while beam active).
    - `1`: `2` non-stacking `"temporal"` zones (`radius: 4.6`, `duration: 5.5`, `tickInterval: 0.65`, `slowFactor: 0.40`) + `10`-orb spiral `"clock"` volley.
    - `2`: `0.52 s` telegraph charge → `3` staggered `"clock"` bursts (`5.5 u @ 0.45 s`, `9.5 u @ 0.72 s`, `13.5 u @ 1.00 s`).
    - `3`: summons `3 handcuff + 2 cameraman`.

- [ ] **Step 1: Write failing tests in `src/game/simulation.test.ts`**

Add tests:
1. `test("mediaBoss and justiceBoss execute themed patterns and justiceBoss summons handcuffs + anchors")`
2. `test("iliescu Phase 1 starts with 8-orb radial clock burst and double-ring charge")`
3. `test("massive burst damage from 55% to 0% triggers Iliescu Phase 2 at >= 1 HP instead of skipping it")`
4. `test("iliescu Phase 2 spawns SweepBeam that rotates, damages players with 0.45s ICD, and disappears immediately if Iliescu dies")`
5. `test("iliescu Phase 2 drops 2 non-overlapping temporal zones in solo, triple-ring staggered charge bursts, and 3 handcuffs + 2 cameramen")`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/game/simulation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement boss AI, Iliescu 50% Phase 2 transition, and `updateSweepBeams` in `src/game/simulation.ts`**

Implement cleanly per Interfaces above, updating teleporter spawn to set `boss.calloutTimer = 2.4` when spawning `iliescu` and updating teleporter toast accent colors for `mediaBoss` / `justiceBoss` / `iliescu`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/game/simulation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/simulation.ts src/game/simulation.test.ts
git commit -m "feat(stage3bc): rework Stage 1-2 bosses and escalate Ion Iliescu with Phase 2 sweep beams"
```

---

### Task 5: 3D Rigs (`journalistModels.ts`, `handcuffModel.ts`, `bossModels.ts`, `iliescuModel.ts`) & Delete `dragonModel.ts`

**Files:**
- Create: `src/render/journalistModels.ts`
- Create: `src/render/handcuffModel.ts`
- Create: `src/render/bossModels.ts`
- Modify: `src/render/iliescuModel.ts`

**Interfaces:**
- Produces in `src/render/journalistModels.ts`:
  - `export type JournalistKind = "reporter" | "paparazzi" | "anchor" | "cameraman" | "editor"`
  - `export interface JournalistRig { kind: JournalistKind; root: THREE.Group; ... }`
  - `export function createJournalistRig(kind: JournalistKind): JournalistRig`
  - `export function updateJournalistRig(rig: JournalistRig, enemy: EnemyState, elapsed: number): void`
- Produces in `src/render/handcuffModel.ts`:
  - `export interface HandcuffRig { kind: "handcuff"; root: THREE.Group; ... }`
  - `export function createHandcuffRig(): HandcuffRig`
  - `export function updateHandcuffRig(rig: HandcuffRig, enemy: EnemyState, elapsed: number): void`
  - `export function disposeHandcuffRig(rig: HandcuffRig): void` (disposes per-instance fuse warning ring & strobe material)
- Produces in `src/render/bossModels.ts`:
  - `export type BossRigKind = "mediaBoss" | "justiceBoss"`
  - `export interface BossRig { kind: BossRigKind; root: THREE.Group; ... }`
  - `export function createBossRig(kind: BossRigKind): BossRig`
  - `export function updateBossRig(rig: BossRig, enemy: EnemyState, elapsed: number): void`
  - `export function disposeBossRig(rig: BossRig): void`
- Updates in `src/render/iliescuModel.ts`:
  - Phase 1 callout `"NU MOR NICIODATĂ!"` + Phase 2 callout `"TIMPUL ESTE AL MEU!"` (two prebuilt sprites toggled by `enemy.bossPhase`, both textures disposed in `disposeIliescuRig`), transition divisor updated from `1.6` → `1.2`, faster clockwork ring & expanded `1.85` floor aura in Phase 2.

- [ ] **Step 1: Create `journalistModels.ts`, `handcuffModel.ts`, and `bossModels.ts`**

Build stylized low-poly toon rigs reusing `SHARED_GEO` / `SHARED_MAT` (zero per-instance shared material mutation):
- `journalistModels.ts`: distinct silhouette per class (`reporter` trench + foam mic, `paparazzi` hoodie + DSLR flash, `anchor` navy blazer + LIVE podium, `cameraman` shoulder ENG camera + red REC light, `editor` burgundy blazer + dual boom mics + spinning gold crown).
- `handcuffModel.ts`: hovering twin metallic steel torus rings + chain links + flapping white-gold angel wings + golden halo; when `enemy.fuseTimer > 0`, displays pulsing `3.6 u` ground danger ring and rapid red-gold strobe scaled by `(enemy.fuseDuration - enemy.fuseTimer) / enemy.fuseDuration`.
- `bossModels.ts`: `mediaBoss` armored TV broadcast van with spinning roof radar dish & flashing roof beacons; `justiceBoss` dark-marble & gold Judge Titan with blindfolded crown, balanced golden scales, and oversized glowing gavel that tilts forward during charges.

- [ ] **Step 2: Update `iliescuModel.ts`**

Update `iliescuModel.ts` callouts, `1.2 s` transition math, and `disposeIliescuRig` (`dragonModel.ts` is removed in Task 7 once `main.ts` stops importing it, keeping every commit green).

- [ ] **Step 3: Commit**

```bash
git add src/render/journalistModels.ts src/render/handcuffModel.ts src/render/bossModels.ts src/render/iliescuModel.ts
git commit -m "feat(stage3bc): add journalist, winged handcuff, and boss 3D rigs"
```

---

### Task 6: Sweep Beams, Temporal Zones, New Orbs & Audio (`vfx.ts`, `audio.ts`)

**Files:**
- Modify: `src/render/vfx.ts`
- Modify: `src/render/audio.ts`
- Test: `src/render/audio.test.ts`

**Interfaces:**
- Consumes: `RunState.sweepBeams`, `GroundZoneKind = "temporal"`, `FireballTelegraph.kind: "news" | "gavel" | "clock"`, `SoundName` (`"handcuffFuse" | "flash"`).
- Produces in `src/render/vfx.ts`:
  - Renders `state.sweepBeams` (two opposing arms along `dir = (sin(a), cos(a))` — thin pulsing crimson-gold telegraph lines when `elapsed < telegraphDuration`, wide glowing laser beams during active phase) and cleans/disposes them in `VfxRenderer.clear()`.
  - Adds `"temporal"` entry in `ZONE_COLORS` (crimson-gold pulsing clock aura) and updates fireball visuals for `"news"` (studio red/gold), `"gavel"` (icy judicial blue/gold), and `"clock"`.
- Produces in `src/render/audio.ts`: synth handlers for `"handcuffFuse"` (rising metallic beep chirp) and `"flash"` (crisp white-noise shutter pop + high-pass ping).

- [ ] **Step 1: Add failing audio tests in `src/render/audio.test.ts`**

Assert `SoundEngine.play("handcuffFuse")` and `SoundEngine.play("flash")` succeed and update `lastSound`.

- [ ] **Step 2: Run test to verify baseline**

Run: `npx vitest run src/render/audio.test.ts`

- [ ] **Step 3: Implement `vfx.ts` beam/zone/orb rendering and `audio.ts` SFX**

Update `src/render/vfx.ts` (including full cleanup in `clear()`) and `src/render/audio.ts`.

- [ ] **Step 4: Run audio tests**

Run: `npx vitest run src/render/audio.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/render/vfx.ts src/render/audio.ts src/render/audio.test.ts
git commit -m "feat(stage3bc): render Iliescu sweep beams, temporal zones, and handcuff/flash SFX"
```

---

### Task 7: Wire Rigs, Audio Culling & Purge Stale Dragon Copy (`main.ts`, `items.ts`, `hud.ts`, `copy.test.ts`)

**Files:**
- Modify: `src/main.ts`
- Modify: `src/game/items.ts`
- Modify: `src/render/hud.ts`
- Modify: `src/copy.test.ts`
- Delete: `src/render/dragonModel.ts`

**Interfaces:**
- Consumes: `createJournalistRig`, `createHandcuffRig`, `createBossRig`, `createIliescuRig`, `createBearRig` and their respective update/dispose helpers.

- [ ] **Step 1: Add zero-dragon assertion to `src/copy.test.ts`**

Add test asserting no active UI/item/director string contains `/dragon/i` (excluding test fixtures/comments) alongside the existing zero-cedilla assertion.

- [ ] **Step 2: Run `copy.test.ts` to verify it fails on stale strings**

Run: `npx vitest run src/copy.test.ts`
Expected: FAIL (catches `items.ts:90,126,144,162` and `hud.ts:220`).

- [ ] **Step 3: Wire all new rigs in `main.ts` and clean stale dragon copy**

- `src/main.ts`:
  - Replace `DragonRig` imports with `journalistModels`, `handcuffModel`, `bossModels`; dispatch cleanly via discriminated `EnemyRig` union (`IliescuRig | BearRig | HandcuffRig | BossRig | JournalistRig`) and call per-rig `dispose*` on enemy removal/reset.
  - Add `"handcuffFuse"` and `"flash"` to `DISTANT_CULL_SOUNDS`.
- `src/game/items.ts`: update the 4 item descriptions (`plic`, `bancomat`, `microfon`, `coruptia`) to say `"inamici"` instead of `"dragoni"`.
- `src/render/hud.ts`: update default hidden boss bar placeholder from `"MEGA-DRAGONUL DE FOC"` to `"CARUL DE REPORTAJ"`.

- [ ] **Step 4: Run full test suite, typecheck, and client + server builds**

Run: `npx tsc --noEmit && npx vitest run && npm run build && npm run build:server`
Expected: 0 TypeScript errors, ALL Vitest suites PASS, Vite client bundle & `dist-server/index.mjs` build cleanly.

- [ ] **Step 5: Commit**

```bash
git rm src/render/dragonModel.ts
git add src/main.ts src/game/items.ts src/render/hud.ts src/copy.test.ts
git commit -m "feat(stage3bc): wire journalist/handcuff/boss rigs and delete dragonModel"
```

---

### Task 8: Whole-Branch Verification, Browser Playtest & Production Deploy (Part 2)

- [ ] **Step 1: Live browser playtest (Solo + 2-tab Co-op)**
  - Verify early waves spawn Journalists (`reporter`, `paparazzi` flash, `anchor`, `cameraman`, `editor`) and rare flying **Cătușe cu Aripi** (fuse warning ring + explosion + counterplay).
  - Verify Stage 1 (`Carul de Reportaj`), Stage 2 (`Instanța Supremă`), and Stage 3 (`Ion Iliescu` Phase 1 escalated + 50% Phase 2 transition + rotating Clock-Hand Sweep Beams + Temporal Slow Zones + Handcuff summons).
  - Verify zero console errors and zero `404`s.
- [ ] **Step 2: Commit, push & deploy client + BC250 Co-op server (`0.4.0`)**
  - Push `politicians-heaven`, pull & rebuild `dist-server/index.mjs` + restart `politicians-heaven.service` on `BC250`, sync `dist/` to `cumsevoteaza/apps/web/public/games/politicians-heaven/`, update `CHANGELOG.md`, run `npm run verify`, commit/tag/push `cumsevoteaza`, and verify live `200 OK` + `wss://heaven.ncmihai.dev` `welcome 0.4.0`.
