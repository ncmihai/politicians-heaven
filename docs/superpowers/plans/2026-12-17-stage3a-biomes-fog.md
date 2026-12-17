# Politicians Heaven — Stage 3A (Biomes, Territorial Bears & Atmospheric Fog) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade Politicians Heaven's procedural map to coherent Romanian macro-biomes (`București`, `La Țară`, `Munte / Stațiune`), add authoritative territorial Carpathian bears foraging at mountain dumpsters (Solo + Co-op), and add camera-aware biome-blended atmospheric fog with a `Setări` toggle and HUD biome badge.

**Architecture:** Macro 2D value-noise biome regions in `src/game/worldGen.ts` preserve the `5×5` chunk window and zero-geometry Co-op sync while expanding teleporter discovery to `3.2–4.4` chunks. Territorial `"bear"` enemies spawn deterministically from `mountain` chunk `bearDens` in `src/game/simulation.ts`, sync compactly over `PROTOCOL_VERSION = "0.3.0"`, and drop a guaranteed collectible `"heal"` orb on defeat. Linear camera-aware fog in `src/render/scene.ts` smoothly lerps stage + biome horizon tints every frame.

**Tech Stack:** TypeScript, Three.js (`THREE.Fog`, `MeshToonMaterial`), Vitest, Vite, Node WebSocket server (`server/`).

**Spec:** `docs/superpowers/specs/2026-12-17-stage3a-biomes-fog-design.md`

## Global Constraints

- Zero Three.js or DOM imports inside `src/game/` and `src/net/`.
- `MIN_CORRIDOR_GAP = 4.2` and `BORDER_MARGIN = 2.1` enforced on every chunk collider across all biomes.
- `worldPlayerCount` remains locked at `createRunState` for deterministic Co-op chunk generation; zero chunk geometry sent over WebSocket.
- All Romanian UI/copy uses proper comma-below diacritics (`ș ț Ș Ț ă â î`) and zero legacy cedillas (`ş ţ Ş Ţ`), verified by `src/copy.test.ts`.
- Keep `PROTOCOL_VERSION = "0.3.0"` aligned across client and `server/` (deploy both together when shipping).
- Existing `dragonModel.ts` remains functional in Stage 3A (narrowed to `Exclude<EnemyKind, "bear">`); dragon removal happens in Stage 3B+3C.

## Review Focus

- **Damaged bear leash loop:** A damaged bear that leashes back (`> 26 u`) must NOT re-trigger `"aggro"` + `bearRoar` every tick by polling `hp < maxHp`; damage-aggro fires only inside `damageEnemy`, and returning to `(spawnX, spawnZ)` restores full HP. (Pinned in Task 3.)
- **Orphaned unloaded bear:** An `"aggro"` bear whose home chunk unloaded must despawn cleanly once it leashes back to `"idle"` instead of lingering forever outside `activeChunks`. (Pinned in Task 3.)
- **Auto-aim & Threat Bleed ignoring idle bears:** Player auto-aim skills (`bancomat`, `fluturi`, `microfon`, `sarma`, `breaking_news`, `cont_offshore`, `findNearestEnemy`) and rear Threat Bleed must skip `territorialState === "idle"` bears so passive bears are not provoked from `26 u` away. (Pinned in Task 3 & Task 7.)
- **Full-HP teammate robbing heal orb / `MAX_DROPS` overflow:** Full-HP alive players skip magnet-collecting `"heal"` orbs in Co-op; guaranteed bear heal orbs bypass `MAX_DROPS` and XP overflow searches backward for an `"xp"` drop instead of blindly checking `state.drops[last]`. (Pinned in Task 3.)
- **Fog toggle / stage-change flash & menu branch:** `updateAtmosphere` runs in both menu and gameplay branches; toggling `atmosphericFog` `false → true` or calling `setStageTheme` snaps the fog color immediately with no 1-frame pop. (Pinned in Task 6 & Task 7.)

---

### Task 1: Shared Types, Settings & Protocol (`0.3.0`)

**Files:**
- Modify: `src/game/types.ts`
- Modify: `src/game/settings.ts`
- Modify: `src/net/protocol.ts`
- Test: `src/game/settings.test.ts`, `src/net/protocol.test.ts`

**Interfaces:**
- Produces in `src/game/types.ts`:
  - `BiomeKind = "plaza" | "teleporter" | "city" | "countryside" | "mountain"`
  - `EnemyKind` extended with `"bear"`
  - `PropKind` updated to `"road" | "dirtRoad" | "crosswalk" | "building" | "car" | "streetlamp" | "column" | "bench" | "tree" | "rock" | "plazaTile" | "teleporter" | "haystack" | "cottage" | "fence" | "sheep" | "cow" | "pine" | "cabin" | "dumpster"`
  - `BearDenBlueprint { id: string; x: number; z: number; homeX: number; homeZ: number }`
  - `ChunkBlueprint.bearDens: BearDenBlueprint[]`
  - `EnemyState` optional fields: `territorialState?: "idle" | "aggro"; spawnX?: number; spawnZ?: number; homeX?: number; homeZ?: number; denId?: string; denChunkKey?: string`
  - `DropState.kind: "xp" | "gold" | "heal"`
  - `RunState.clearedBearDenIds: Record<string, true>`
  - `SoundName` extended with `"bearRoar"`
  - `SimEvent` (`damageNumber`) extended with `heal?: boolean`
- Produces in `src/game/settings.ts`:
  - `GameSettings.atmosphericFog: boolean` (`DEFAULT_SETTINGS.atmosphericFog = true`)
- Produces in `src/net/protocol.ts`:
  - `PROTOCOL_VERSION = "0.3.0"`
  - `NetEnemy.ts?: 1` (`1` when `"aggro"`)
  - `NetDrop.k: "xp" | "gold" | "heal"`

- [ ] **Step 1: Write failing tests in `src/game/settings.test.ts` and `src/net/protocol.test.ts`**

Add assertions:
- `settings.test.ts`: `DEFAULT_SETTINGS.atmosphericFog === true`, `sanitizeSettings({ atmosphericFog: false }).atmosphericFog === false`, `sanitizeSettings({ atmosphericFog: "yes" }).atmosphericFog === true`.
- `protocol.test.ts`: `PROTOCOL_VERSION === "0.3.0"`, packing/unpacking a `"bear"` enemy preserves `territorialState: "idle"` (omits `ts`) vs `"aggro"` (`ts: 1`), and packing/unpacking a `"heal"` drop preserves `kind: "heal"` and `value: 15`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/game/settings.test.ts src/net/protocol.test.ts`
Expected: FAIL (`atmosphericFog` missing, `PROTOCOL_VERSION` `"0.2.0"`, `ts` / `"heal"` not packed).

- [ ] **Step 3: Implement type, settings, and protocol updates**

Update `src/game/types.ts`, `src/game/settings.ts`, and `src/net/protocol.ts` per Interfaces above (`unpackEnemy` sets `territorialState: ne.k === "bear" ? (ne.ts === 1 ? "aggro" : "idle") : undefined`). Also narrow `PALETTES: Record<Exclude<EnemyKind, "bear">, DragonPalette>` in `src/render/dragonModel.ts` so intermediate `tsc` stays green.

- [ ] **Step 4: Run tests and verify they pass**

Run: `npx vitest run src/game/settings.test.ts src/net/protocol.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/types.ts src/game/settings.ts src/net/protocol.ts src/render/dragonModel.ts src/game/settings.test.ts src/net/protocol.test.ts
git commit -m "feat(stage3a): add biome, bear, heal-drop, fog-setting types and protocol 0.3.0"
```

---

### Task 2: Macro-Procedural Romanian Biomes (`worldGen.ts`)

**Files:**
- Modify: `src/game/worldGen.ts`
- Test: `src/game/worldGen.test.ts`

**Interfaces:**
- Consumes: `BiomeKind`, `BearDenBlueprint`, `ChunkBlueprint`, `PropBlueprint` from `src/game/types.ts`.
- Produces in `src/game/worldGen.ts`:
  - `sampleRawBiome(worldSeed: number, cx: number, cz: number): "city" | "countryside" | "mountain"`
  - `sampleBiomeAtChunk(worldSeed: number, cx: number, cz: number): BiomeKind`
  - `sampleBiomeAtWorld(worldSeed: number, x: number, z: number): BiomeKind`
  - Updated `getTeleporterChunkCoord(worldSeed: number)` (memoized, ring `3.2 <= d <= 4.4`, loop `-5..5`, prefers non-`city` chunks)
  - Updated `generateChunk(worldSeed: number, cx: number, cz: number, playerCount?: number): ChunkBlueprint` (emits `city`, `countryside`, `mountain` props + `bearDens` in `mountain` chunks)

- [ ] **Step 1: Write failing tests in `src/game/worldGen.test.ts`**

Update existing prop height test (`h <= 8.0` for tall Bucharest blocks/pines instead of `4.2`) and add tests:
- `test("spawn plaza and inner ring r <= 1.6 are always Bucharest city")`
- `test("macro biomes form coherent multi-chunk regions and reach all 3 biomes within +-8 chunks")` (adjacent same-biome neighbor ratio `>= 0.55` across `11×11` grid; all 3 biomes appear across tested seeds)
- `test("teleporter spawns at 3.2..4.4 chunks and prefers countryside or mountain")`
- `test("city chunks form connected road grid with no intersection Z-fighting and no building overlapping roads")`
- `test("mountain chunks always place a dumpster and a valid in-bounds bearDen clear of colliders")`
- `test("all generated chunks across 200+ coordinates preserve MIN_CORRIDOR_GAP = 4.2 and BORDER_MARGIN")`

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/game/worldGen.test.ts`
Expected: FAIL (`sampleBiomeAtChunk` undefined, old `temple`/`park` biomes, teleporter at `2.2..3.2`).

- [ ] **Step 3: Implement macro-noise biomes, connected roads, countryside & mountain layouts in `src/game/worldGen.ts`**

- Implement deterministic bilinear Hermite value noise (`macroNoise2D`) using `hashChunk` at frequency `0.26` for `elevation` & `urbanity`, giving `r <= 1.6 → "city"`, `1.6 < r <= 2.6` city/countryside tilt, and `r > 2.6` balanced `city`/`countryside`/`mountain`.
- Memoize `getTeleporterChunkCoord(worldSeed)` (bounded Map cache, max 32 seeds) using `-5..5` ring `3.2..4.4` filtered for `sampleRawBiome !== "city"`.
- **City:** `hasHoriz = Math.abs(cz) % 2 === 0`, `hasVert = Math.abs(cx) % 2 === 0` (fallback single minor street if neither); vertical road uses `h = 0.088` vs horizontal `0.08`; reject building placements overlapping either road strip (`|lx| < 5.0` or `|lz| < 5.0`); building heights `4.8–7.6`.
- **Countryside:** dirt lanes on even grid, `3–5` `haystack`s, `1–2` `cottage`s, `2–3` `fence`s, `2–3` `tree`s, `3–5` non-blocking grazing `sheep`/`cow` props verified `>= 1.4 u` clear of colliders.
- **Mountain:** place `1` `dumpster` FIRST (weighted toward edge bordering `city` or road shoulder), emit `1` `BearDenBlueprint` at a `2.6 u` open offset clamped strictly inside `BORDER_MARGIN = 2.1` and clear of colliders; then place `4–6` `pine`s (`h: 4.8–6.6`), `1–2` `cabin`s, `2–3` `rock`s, and optional resort road. Ensure `plaza`, `teleporter`, `city`, `countryside` return `bearDens: []`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/game/worldGen.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/worldGen.ts src/game/worldGen.test.ts
git commit -m "feat(stage3a): implement macro-procedural Bucharest, countryside, and mountain biomes"
```

---

### Task 3: Territorial Mountain Bears & Collectible Heal Orbs (`director.ts`, `simulation.ts`)

**Files:**
- Modify: `src/game/director.ts`
- Modify: `src/game/simulation.ts`
- Test: `src/game/director.test.ts`, `src/game/simulation.test.ts`

**Interfaces:**
- Consumes: `ChunkBlueprint.bearDens`, `EnemyState` territorial fields, `DropState.kind: "heal"`, `RunState.clearedBearDenIds`, `SimEvent` (`heal?: boolean`, `sound: "bearRoar"`).
- Produces:
  - `ENEMY_ARCHETYPES.bear` in `src/game/director.ts` (`baseHp: 185`, `speed: 6.2`, `damage: 20`, `radius: 0.95`, `scale: 1.25`, `xpValue: 45`, `goldValue: 22`, `knockbackResist: 0.55`, `ignoreLow: false`)
  - Bear chunk spawn/unload, territorial idle/aggro/leash AI, damage-aggro inside `damageEnemy`, auto-aim idle exclusion, and heal orb pickup in `src/game/simulation.ts`.

- [ ] **Step 1: Write failing tests in `src/game/director.test.ts` and `src/game/simulation.test.ts`**

Add tests covering all Review Focus cases:
- `director.test.ts`: `ENEMY_ARCHETYPES.bear` exists with spec stats, and `pickEnemyKind` NEVER returns `"bear"` across 500 rolls across Stages 1–3.
- `simulation.test.ts`:
  1. `test("mountain chunk spawns idle bear at bearDen that stays passive beyond 9.5u and is ignored by auto-aim")`
  2. `test("bear aggros when player approaches <= 9.5u or shoots it, emitting bearRoar and chasing")`
  3. `test("damaged bear leashes back > 26u without infinite roar loop, heals at spawnX/spawnZ, and despawns if home chunk unloaded")`
  4. `test("killing bear clears denId so chunk reload does not respawn it, drops guaranteed heal orb even at MAX_DROPS, and heal orb heals injured player +15 HP while full-HP player skips it")`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/game/director.test.ts src/game/simulation.test.ts`
Expected: FAIL (`bear` archetype missing, `clearedBearDenIds` / heal orb / territorial AI unimplemented).

- [ ] **Step 3: Implement `ENEMY_ARCHETYPES.bear` and territorial bear + heal orb simulation**

- `src/game/director.ts`: add `ENEMY_ARCHETYPES.bear`.
- `src/game/simulation.ts`:
  - Initialize `clearedBearDenIds: {}` in `createRunState` and clear in `advanceStage`.
  - In `spawnEnemy`: exempt `"bear"` from `diff.hpScale` (still scale by `stageMult.hpMult * coopHpMult`); store `damage: Math.round(arch.damage * stageMult.dmgMult)`.
  - In `syncActiveChunks`: spawn idle bears for newly loaded `bp.bearDens` when `!state.clearedBearDenIds[den.id]` and not already present; on chunk unload, remove `e.kind === "bear" && e.territorialState === "idle" && e.denChunkKey === key`.
  - In `damageEnemy`: if `enemy.kind === "bear" && enemy.territorialState === "idle"`, trigger `idle → aggro` (`calloutTimer = 1.4`, emit `"bearRoar"` + `#ff9248` shockwave).
  - In bear AI branch: skip `52 u` generic despawn; while `"idle"`, if `e.denChunkKey && !state.activeChunks[e.denChunkKey]` remove cleanly; if any alive player `<= 9.5 u`, trigger `idle → aggro`; else walk toward `(spawnX, spawnZ)` at `0.7 * speed` and restore `hp = maxHp` + face `(homeX, homeZ)` once within `0.6 u`. While `"aggro"`, if `distToHome > 26` or all alive players `> 26 u` from `(homeX, homeZ)`, switch to `"idle"`; else chase nearest player (contact uses `e.damage`, never re-multiplied by `dmgMult`).
  - Skip `e.territorialState === "idle"` in `findNearestEnemy` and auto-aim weapon loops (`bancomat`, `fluturi`, `microfon`, `sarma`, `breaking_news`, `cont_offshore`).
  - In `handleEnemyDeath`: if `e.denId`, set `state.clearedBearDenIds[e.denId] = true` and push guaranteed `{ kind: "heal", x: e.x, z: e.z, value: 15, age: 0 }` (bypassing `MAX_DROPS`); fix XP overflow merge to scan backward for an `"xp"` drop.
  - In drop magnet/pickup: for `drop.kind === "heal"`, skip players with `p.hp >= p.maxHp`; on pickup, heal `Math.min(p.maxHp - p.hp, drop.value)`, emit `{ kind: "damageNumber", x: p.x, z: p.z, amount: healed, heal: true }` and `{ kind: "sfx", sound: "heal", x: p.x, z: p.z }`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/game/director.test.ts src/game/simulation.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/game/director.ts src/game/simulation.ts src/game/director.test.ts src/game/simulation.test.ts
git commit -m "feat(stage3a): add territorial mountain bears and collectible heal orbs"
```

---

### Task 4: Biome 3D Props & Ambient Grazing Animals (`chunkRenderer.ts`)

**Files:**
- Modify: `src/render/chunkRenderer.ts`

**Interfaces:**
- Consumes: new `BiomeKind` (`countryside`, `mountain`) and new `PropKind` (`dirtRoad`, `haystack`, `cottage`, `fence`, `sheep`, `cow`, `pine`, `cabin`, `dumpster`) from `src/game/types.ts`.
- Produces: updated `ChunkRenderer` rendering all 3 biomes, 4-sided multi-row windows on tall Bucharest buildings, dumpsters with trash bags, and animated grazing `sheep`/`cow` meshes inside `sync(activeChunks, openedChestIds, teleporter, elapsed)`.

- [ ] **Step 1: Update `BIOME_GROUND_COLOR` and `buildBuilding` in `src/render/chunkRenderer.ts`**

- Update `BIOME_GROUND_COLOR`: `city: "#867c74"`, `countryside: "#8b9b4e"`, `mountain: "#667c68"`, `plaza: "#bfa27e"`, `teleporter: "#b99c7b"`.
- Upgrade `buildBuilding(p)` to render multi-row Glowing Golden Hour windows on **all 4 sides** (`+Z`, `-Z`, `+X`, `-X`) scaled to `p.h` (`2–3` floors), plus a recessed parapet roof cap.

- [ ] **Step 2: Add prop builders & animated grazing list in `src/render/chunkRenderer.ts`**

Add modular builders reusing `SHARED_GEO` / `SHARED_MAT` (zero per-prop geometry allocations):
- `buildHaystack(p)`: tiered golden straw cone + twine band (`#dfaf4b` / `#b6842d`).
- `buildCottage(p)`: whitewashed body (`#f0e8d5`), pitched terracotta roof (`#b84a36`), warm porch beam + glowing windows (added to `fadeables`).
- `buildFence(p)`: twin timber posts + horizontal rails (`#7d5333`).
- `buildGrazingAnimal(p)`: stylized low-poly `sheep` (cream wool puffs + dark snout/legs) or `cow` (white body + brown patches + horns); return `{ root, head }` pushed to `vis.animals` so `sync()` animates gentle grazing head-bob (`Math.sin(elapsed * 2.2 + phase)`) with zero per-frame allocations.
- `buildPine(p)`: trunk + 3 stacked dark evergreen cones (`#244a38` / `#2f5d47`, added to `fadeables`).
- `buildCabin(p)`: timber wall box (`#7e4f32`), steep dark shingle A-frame roof with light snow-eaves trim (`#dce5ed`), warm amber windows (added to `fadeables`).
- `buildDumpster(p)`: two wheeled green/slate metal containers (`#2f6b48`, `#4b5563`) with tilted open lid + 3 dark knotted trash bags (`SHARED_GEO.sphereLow`, `#1f2229`) scattered beside it.
- Handle `"dirtRoad"` alongside `"road"` in the `switch (p.kind)`.

- [ ] **Step 3: Type-check the build**

Run: `npx tsc --noEmit`
Expected: PASS (0 errors).

- [ ] **Step 4: Commit**

```bash
git add src/render/chunkRenderer.ts
git commit -m "feat(stage3a): render Bucharest blocks, countryside cottages/animals, and mountain cabins/dumpsters"
```

---

### Task 5: Bear 3D Rig, Bear Roar Audio & Heal Drop VFX (`bearModel.ts`, `audio.ts`, `vfx.ts`, `style.css`)

**Files:**
- Create: `src/render/bearModel.ts`
- Modify: `src/render/audio.ts`
- Modify: `src/render/vfx.ts`
- Modify: `src/style.css`
- Test: `src/render/audio.test.ts`

**Interfaces:**
- Produces in `src/render/bearModel.ts`:
  - `export interface BearRig { kind: "bear"; root: THREE.Group; ... }`
  - `export function createBearRig(): BearRig`
  - `export function updateBearRig(rig: BearRig, enemy: EnemyState, elapsed: number): void`
  - `export function disposeBearRig(rig: BearRig): void`
- Produces in `src/render/audio.ts`: `"bearRoar"` synth handler in `playNow`.
- Produces in `src/render/vfx.ts` + `src/style.css`: green `DROP_HEAL_MAT` for `"heal"` drops and `.ph-dmg--heal` (`+${amount}`) green popup handling.

- [ ] **Step 1: Add `"bearRoar"` audio test to `src/render/audio.test.ts`**

Verify `SoundEngine.play("bearRoar")` updates `getStatus().lastSound === "bearRoar"` without throwing when unlocked.

- [ ] **Step 2: Run test to verify it fails / passes baseline**

Run: `npx vitest run src/render/audio.test.ts`

- [ ] **Step 3: Create `src/render/bearModel.ts` and update `audio.ts`, `vfx.ts`, `style.css`**

- `src/render/bearModel.ts`: stylized toon Carpathian brown bear (`#5d3b26` fur, `#8c6244` muzzle/belly, round ears, quadruped paws, `"MORR!"` callout sprite disposed in `disposeBearRig`). Idle leans forward munching toward dumpster; `"aggro"` rears/charges with glowing amber eyes + callout when `calloutTimer > 0`. Supports `hitFlashTimer` and `corruptedTimer` cleanly without mutating shared materials.
- `src/render/audio.ts`: add `case "bearRoar":` (low sawtooth `135 → 72 Hz` growl + bandpass noise roar).
- `src/render/vfx.ts`: add `DROP_HEAL_MAT` (`#4df07c`), render `"heal"` drops slightly larger (`scale 0.34`, pulsing Y), and in `consumeEvents` / `spawnPopup` support `ev.heal` → text `+${ev.amount}` with class `ph-dmg ph-dmg--heal`.
- `src/style.css`: add `.ph-dmg--heal { color: #52f28a; font-size: 16px; text-shadow: 0 2px 6px rgba(10, 48, 22, 0.85); }`.

- [ ] **Step 4: Run audio tests & `tsc`**

Run: `npx vitest run src/render/audio.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/render/bearModel.ts src/render/audio.ts src/render/vfx.ts src/style.css src/render/audio.test.ts
git commit -m "feat(stage3a): add Carpathian bear 3D rig, bearRoar SFX, and heal orb VFX"
```

---

### Task 6: Camera-Aware Biome-Blended Atmospheric Fog (`scene.ts`)

**Files:**
- Modify: `src/render/scene.ts`
- Create: `src/render/scene.test.ts`

**Interfaces:**
- Consumes: `BiomeKind` (`src/game/types.ts`), `getStageConfig` (`src/game/director.ts`).
- Produces in `src/render/scene.ts`:
  - `export interface FogTarget { colorHex: string; near: number; far: number }`
  - `export function computeTargetFog(biome: BiomeKind, stage: number, cameraMode: CameraMode, inMenu?: boolean): FogTarget`
  - `GameScene.updateAtmosphere(biome: BiomeKind, stage: number, cameraMode: CameraMode, dt: number, enabled: boolean, inMenu?: boolean): void`

- [ ] **Step 1: Write failing unit tests in `src/render/scene.test.ts`**

Test `computeTargetFog`:
- `tps` returns `{ near: 26, far: 74 }`; `iso` returns `{ near: 42, far: 98 }`; `inMenu: true` returns `{ near: 28, far: 82 }`.
- For Stage 1, `city`, `countryside`, and `mountain` produce 3 distinct blended `colorHex` values, with `mountain` shifting cooler (higher blue channel than `city`).
- Across Stages 1, 2, 3 in `city`, `colorHex` remains stage-distinct (`65%` stage fog + `35%` biome tint).

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/render/scene.test.ts`
Expected: FAIL (`computeTargetFog` not exported).

- [ ] **Step 3: Implement `computeTargetFog` and `GameScene.updateAtmosphere` in `src/render/scene.ts`**

- Replace `THREE.FogExp2` in `GameScene` constructor with `THREE.Fog("#df8c5b", 26, 74)`.
- Implement `computeTargetFog`: linearly blend `65%` `THREE.Color(getStageConfig(stage).fog)` with `35%` biome tint (`city/plaza/teleporter: "#df8c5b"`, `countryside: "#e2bc7a"`, `mountain: "#86a8c6"`).
- Implement `updateAtmosphere`: when `!enabled`, set `this.scene.fog = null` and restore `skyMat.uniforms.horizonColor` to `getStageConfig(stage).sky.horizon`. When `enabled`: if `!(this.scene.fog instanceof THREE.Fog)` (just re-enabled), snap new `THREE.Fog(target.colorHex, target.near, target.far)` + `horizonColor` immediately; else exponentially lerp (`1 - Math.exp(-2.0 * Math.min(dt, 0.1))`) `fog.color`, `fog.near`, `fog.far`, and `skyMat.uniforms.horizonColor` toward target. Update `setStageTheme(stage)` to snap active fog if present.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/render/scene.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/render/scene.ts src/render/scene.test.ts
git commit -m "feat(stage3a): add camera-aware biome-blended linear fog and horizon sync"
```

---

### Task 7: Settings Toggle, HUD Biome Pill & Main Integration (`menuUi.ts`, `hud.ts`, `main.ts`, `style.css`, `copy.test.ts`)

**Files:**
- Modify: `src/render/menuUi.ts`
- Modify: `src/render/hud.ts`
- Modify: `src/main.ts`
- Modify: `src/style.css`
- Test: `src/render/menuUi.test.ts`, `src/copy.test.ts`

**Interfaces:**
- Consumes: `sampleBiomeAtWorld` (`worldGen.ts`), `createBearRig`/`updateBearRig`/`disposeBearRig` (`bearModel.ts`), `GameScene.updateAtmosphere` (`scene.ts`), `GameSettings.atmosphericFog` (`settings.ts`).

- [ ] **Step 1: Add failing test in `src/render/menuUi.test.ts`**

Assert `MenuUi` settings modal renders `#ph-set-fog` checkbox synced to `settings.atmosphericFog` and calls `onSettingsChange({ atmosphericFog: false })` on toggle.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/render/menuUi.test.ts`
Expected: FAIL (`#ph-set-fog` missing).

- [ ] **Step 3: Wire `Setări` fog toggle, HUD biome pill, Bear rig dispatch & atmosphere loop**

- `src/render/menuUi.ts`: add checkbox `#ph-set-fog` (`"Ceață atmosferică"`) in `settingsModal`, sync in `syncSettings`, emit `onSettingsChange({ atmosphericFog })`.
- `src/render/hud.ts` + `src/style.css`: add compact `.ph-biome-pill` next to `stagePill` displaying `BIOME_LABELS[sampleBiomeAtWorld(state.seed, local.x, local.z)]` (`Piața Centrală`, `București`, `La Țară`, `Munte · Stațiune`, `Sanctuar`).
- `src/main.ts`:
  - Replace `"halo" in rig` check with discriminated `EnemyRig` union (`IliescuRig | BearRig | DragonRig`) dispatching on `rig.kind` and calling `disposeBearRig` when removing a bear rig.
  - Add `"bearRoar"` to `DISTANT_CULL_SOUNDS`.
  - Skip `e.territorialState === "idle"` in `computeThreatBleed`.
  - Call `gameScene.updateAtmosphere(...)` on init, inside `applySettingsPatch`, inside the menu early-return branch of `frame()` (`"plaza", 1, cameraMode, rawDt, settings.atmosphericFog, true`), and inside the gameplay branch (`sampleBiomeAtWorld(state.seed, local.x, local.z), state.stage, cameraMode, rawDt, settings.atmosphericFog, false`).

- [ ] **Step 4: Run full test suite & build**

Run: `npx vitest run && npm run build && npm run build:server`
Expected: ALL Vitest suites PASS (0 failures), Vite client build & `dist-server/index.mjs` server build PASS cleanly.

- [ ] **Step 5: Commit**

```bash
git add src/render/menuUi.ts src/render/hud.ts src/main.ts src/style.css src/render/menuUi.test.ts
git commit -m "feat(stage3a): wire fog setting, HUD biome pill, bear rigs, and atmosphere loop"
```

---

### Task 8: Browser Visual Verification & Production Deploy (Part 1)

- [ ] **Step 1: Live browser verification (Solo + 2-tab Co-op)**
  - Verify Bucharest connected boulevards + taller 4-sided blocks, Countryside haystacks/cottages/grazing sheep & cows, Mountain pines/cabins/dumpsters + foraging Urs Carpatin (idle → aggro roar → defeat → green heal orb), HUD biome pill transitions, smooth biome-blended fog, and `Setări` fog toggle.
  - Verify zero console errors and zero `404` requests.
- [ ] **Step 2: Commit, push & deploy client + BC250 Co-op server (`0.3.0`)**
  - Push `politicians-heaven`, pull & rebuild `dist-server/index.mjs` + restart `politicians-heaven.service` on `BC250`, sync `dist/` to `cumsevoteaza/apps/web/public/games/politicians-heaven/`, update `CHANGELOG.md`, run `npm run verify`, commit/tag/push `cumsevoteaza`, and verify live `200 OK` + `wss://heaven.ncmihai.dev` `welcome 0.3.0`.
