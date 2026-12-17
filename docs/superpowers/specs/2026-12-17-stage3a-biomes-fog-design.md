# Politicians Heaven — Stage 3A Design Spec: Romanian Macro-Biomes, Territorial Bears & Atmospheric Fog

**Date:** 2026-12-17
**Status:** Ready for Plan & Implementation (Delivery Part 1 of 2)
**Scope:** Deterministic macro-procedural world generation (`București`, `La Țară`, `Munte / Stațiune`), territorial mountain dumpster bears (Solo + Co-op authoritative), and camera-aware biome-blended atmospheric distance fog.
**Out of Scope (deferred to Stage 3B+3C):** Journalist enemy roster, Winged Handcuffs kamikaze, Stage 1–2 boss replacements, and Ion Iliescu Phase 2 rework.

---

## 1. Goals & Invariants

1. **Macro-Scale Romanian World Without Extra Bandwidth:**
   - Replace per-chunk random biome rolling (`worldGen.ts`) with coherent multi-chunk regions (`3–5` chunks across, `96–160 u`) so the world feels dramatically larger and more recognizable while preserving the existing `5×5` active chunk window (`±80 u`) and sending **zero** chunk geometry over WebSocket.
2. **Guaranteed Navigation & Determinism:**
   - Every chunk blueprint remains a pure deterministic function of `(worldSeed, cx, cz, worldPlayerCount)`.
   - `MIN_CORRIDOR_GAP = 4.2` and `BORDER_MARGIN = 2.1` remain strictly enforced on every blocking collider across all new biomes and props.
   - `worldPlayerCount` remains locked at `createRunState` for deterministic Co-op chunk generation.
3. **Territorial Mountain Bears (Authoritative Solo + Co-op):**
   - Mountain resort dumpster landmarks spawn a foraging **Urs Carpatin** (`EnemyKind = "bear"`).
   - Bears stay idle rummaging near their dumpster until a player approaches within aggro range or damages them; once provoked they roar, chase within their territory, swipe for contact damage, and drop bonus gold + a collectible heal orb when defeated.
4. **Atmospheric Distance Fog:**
   - Replace `THREE.FogExp2` with camera-aware linear `THREE.Fog` that smoothly blends biome & stage colors and syncs `skyMat.uniforms.horizonColor`, cleanly hiding chunk-load boundaries without hurting close-range combat clarity.
5. **Romanian Copy Rules:**
   - All user-facing Romanian strings use proper comma-below diacritics (`ș ț Ș Ț ă â î`) and zero legacy cedillas (`ş ţ Ş Ţ`).

---

## 2. Pillar 1 — Macro-Procedural Biomes (`src/game/types.ts`, `src/game/worldGen.ts`)

### 2.1 Biome Taxonomy & Macro Noise

```ts
export type BiomeKind = "plaza" | "teleporter" | "city" | "countryside" | "mountain";
```

- **Pure helper exports in `src/game/worldGen.ts`:**
  - `sampleRawBiome(worldSeed: number, cx: number, cz: number): "city" | "countryside" | "mountain"`
    - If `Math.hypot(cx, cz) <= 1.6`: always returns `"city"` (Spawn Plaza at `(0, 0)` is surrounded by central Bucharest).
    - Otherwise evaluates two deterministic smooth 2D value-noise fields (`elevation` and `urbanity`) sampled at frequency `0.26` chunks⁻¹ using `hashChunk(worldSeed, ix, iz, salt)` with bilinear Hermite smoothstep interpolation (`t * t * (3 - 2 * t)`).
    - Radial modulation: for `1.6 < r <= 2.6`, slightly favors `"city"` / `"countryside"`; for `r > 2.6`, splits evenly into ~`36%` `"city"`, ~`34%` `"countryside"`, ~`30%` `"mountain"`, producing coherent `3–5` chunk regions (`96–160 u`).
  - `sampleBiomeAtChunk(worldSeed: number, cx: number, cz: number): BiomeKind`
    - `(0, 0)` → `"plaza"`
    - `cx === tp.cx && cz === tp.cz` → `"teleporter"`
    - Otherwise → `sampleRawBiome(worldSeed, cx, cz)`
  - `sampleBiomeAtWorld(worldSeed: number, x: number, z: number): BiomeKind`
    - Converts `(x, z)` via `worldToChunk(x, z)` and delegates to `sampleBiomeAtChunk`.

### 2.2 Expanded Teleporter Placement

- Expand `TELEPORTER_CANDIDATES` loop bounds from `-3..3` to **`-5..5`** and ring from `2.2..3.2` to **`3.2 <= Math.hypot(cx, cz) <= 4.4`** (`102–141 u` from Spawn Plaza).
- Memoize `getTeleporterChunkCoord(worldSeed)` (small bounded cache / last-seed cache) since `sampleBiomeAtWorld` runs every frame for fog + HUD biome pill.
- `getTeleporterChunkCoord(worldSeed)` filters candidates where `sampleRawBiome(worldSeed, cx, cz) !== "city"` (so every run encourages traveling out of Bucharest into the countryside or Carpathian mountain resort), falling back to all ring candidates if a seed yields none, then selects deterministically via `hashChunk(worldSeed, 0, 0, 9001)`.

### 2.3 Biome Prop & Collider Blueprints

New `PropKind` values (replacing unused `"column" | "brokenColumn" | "brazier" | "altar"` only on standard biomes; keep `"column"` for the Teleporter temple):

```ts
export type PropKind =
  | "road"
  | "dirtRoad"
  | "crosswalk"
  | "building"
  | "car"
  | "streetlamp"
  | "column"
  | "bench"
  | "tree"
  | "rock"
  | "plazaTile"
  | "teleporter"
  | "haystack"
  | "cottage"
  | "fence"
  | "sheep"
  | "cow"
  | "pine"
  | "cabin"
  | "dumpster";
```

Each `ChunkBlueprint` adds:
```ts
export interface BearDenBlueprint {
  id: string;        // `${cx}:${cz}:bear:${idx}`
  x: number;         // bear spawn / foraging position beside dumpster
  z: number;
  homeX: number;     // dumpster center X (bear faces this while idle)
  homeZ: number;
}

export interface ChunkBlueprint {
  key: string;
  cx: number;
  cz: number;
  biome: BiomeKind;
  colliders: Collider[];
  chests: ChestBlueprint[];
  props: PropBlueprint[];
  bearDens: BearDenBlueprint[];
}
```

#### Biome A: București (`city`)
- **Ground:** Warm asphalt-concrete tone `#867c74`.
- **Connected Boulevard Grid:**
  - `hasHorizRoad = Math.abs(cz) % 2 === 0`
  - `hasVertRoad = Math.abs(cx) % 2 === 0`
  - If neither is true, place a single secondary street (`horiz = ((cx + cz) & 1) === 0`).
  - Road strips span full `CHUNK_SIZE = 32 u` (`w = 32, d = 8.4` or vice versa) with crosswalks at intersections/midpoints so boulevards visibly connect chunk-to-chunk! When both horizontal and vertical roads appear in the same chunk, give the vertical road `h = 0.088` (vs horizontal `0.08`) to prevent intersection Z-fighting, and reject building/cottage/cabin placements whose footprint overlaps *either* road strip (`|lx| < 5.0` on vert road or `|lz| < 5.0` on horiz road).
- **Buildings (`building`):** `2–3` Bucharest apartment blocks off the road strips (`w: 4.8–6.6`, `d: 4.6–6.0`, **`h: 4.8–7.6`** — taller than alpha `3.0–4.1` so it reads unmistakably as a city!), dusty ochre/terracotta/warm-grey facades (`#d79c6d`, `#c88a72`, `#cfc2ae`, `#b9846e`, `#d6b180`), dark cornice roof, multi-row glowing Golden Hour windows on **all 4 facades** (`+Z`, `-Z`, `+X`, `-X`, since default camera is 3rd-Person), `heightClass: "tall"`, registered in `fadeables` so tall blocks turn translucent when occluding the player.
- **Cars (`car`):** `2–4` parked low-poly cars along road shoulders (`heightClass: "low"`), preserving `4.2 u` gaps.
- **Streetlamps (`streetlamp`):** `2` along sidewalks (`heightClass: "tall"`).
- **Chests:** `1 + extraCoopChests`.

#### Biome B: La Țară (`countryside`)
- **Ground:** Warm sunlit meadow `#8b9b4e`.
- **Dirt Lane (`dirtRoad`):** Placed on the same `cz % 2 === 0` / `cx % 2 === 0` grid (`width: 6.2 u`, `#b78f5d`) for smooth visual continuity into city roads.
- **Căpițe de Fân (`haystack`):** `3–5` conical golden haystacks (`r: 1.35`, `h: 2.2`, `heightClass: "low"` circle collider), golden straw (`#dfaf4b`) with darker band accent (`#b6842d`).
- **Case Țărănești (`cottage`):** `1–2` Romanian village cottages (`w: 4.6–5.6`, `d: 4.0–4.8`, `h: 3.1–3.6`, `heightClass: "tall"` AABB collider, fadeable) — whitewashed plaster (`#f0e8d5`), steep terracotta roof (`#b84a36`), warm wood trim & glowing windows.
- **Garduri (`fence`):** `2–3` short rustic timber rail segments (`w: 3.2`, `d: 0.45`, `h: 1.0`, `heightClass: "low"` AABB collider) aligned parallel to cottages/lanes.
- **Copaci de Livadă (`tree`):** `2–3` rounded deciduous orchard trees (`heightClass: "tall"`, fadeable).
- **Animale la Păscut (`sheep`, `cow`):** `3–5` ambient grazing animals placed in open meadow spots (verified `>= 1.4 u` clear of all colliders, **non-blocking** visual props — zero collider, zero server entity overhead!). Rendered as stylized low-poly sheep (fluffy cream wool + dark face/legs) and cows (white/brown patched body + horns) with gentle animated grazing head-nod in `ChunkRenderer.sync`.
- **Chests:** `1 + extraCoopChests`.

#### Biome C: Munte / Stațiune (`mountain`)
- **Ground:** Crisp Carpathian grass-slate `#667c68`.
- **Resort Road (`road` or `dirtRoad`):** When `cx % 2 === 0` or `cz % 2 === 0`, places a `6.8 u` mountain resort lane (`#585c66`).
- **Brazi (`pine`):** `4–6` tall 3-tier evergreen spruce/pine trees (`r: 0.72`, `h: 4.8–6.6`, `heightClass: "tall"` circle collider, fadeable).
- **Cabane / Pensiuni (`cabin`):** `1–2` alpine chalets (`w: 4.8–5.8`, `d: 4.4–5.2`, `h: 3.8–4.8`, `heightClass: "tall"` AABB collider, fadeable) — timber logs (`#7e4f32`), steep snow-dusted dark shingle roof (`#3e3a48` with `#dce5ed` eaves trim), warm amber windows.
- **Stânci Granit (`rock`):** `2–3` alpine boulders (`#7b848e`, `heightClass: "low"`).
- **Containere de Gunoaie (`dumpster`) + Bear Den (`bearDens`):**
  - Place the dumpster **first** in every `mountain` chunk (before pines/cabins/rocks so it never fails placement) as `1` dumpster cluster (`w: 2.8, d: 1.6, h: 1.35`, `heightClass: "low"` AABB collider) near a road shoulder or chunk edge facing neighboring `city` chunks (if any), rendered as 2 wheeled green/grey metal bins with popped lid and scattered dark trash bags.
  - Adjacent to the dumpster (`2.6 u` offset along an open direction verified against colliders and clamped strictly inside `BORDER_MARGIN = 2.1`), emits `1` `BearDenBlueprint` (`id: "${cx}:${cz}:bear:0"`, `x, z` = clear foraging/return spot, `homeX: dumpster.x, homeZ: dumpster.z` = dumpster look-at/leash anchor).
- **Chests:** `1 + extraCoopChests`.

---

## 3. Pillar 2 — Territorial Mountain Bears (`bear`)

### 3.1 Simulation & Archetype (`src/game/director.ts`, `src/game/simulation.ts`, `src/game/types.ts`)

- Add `"bear"` to `EnemyKind` (NOT picked by `pickEnemyKind` wave director — bears only spawn from `mountain` chunk `bearDens`).
- Archetype (`ENEMY_ARCHETYPES.bear`):
  - `name`: `"Urs Carpatin"`
  - `baseHp`: `185` (scaled ONLY by stage `hpMult` & Co-op `hpMult` — explicitly exempt from time-based `diff.hpScale` in `spawnEnemy` so mountain visits stay rewarding)
  - `speed`: `6.2`
  - `damage`: `20` (stored already scaled by `stageMult.dmgMult` in `spawnEnemy`, NEVER multiplied by `dmgMult` a second time on contact!)
  - `radius`: `0.95`
  - `scale`: `1.25`
  - `xpValue`: `45`
  - `goldValue`: `22`
  - `knockbackResist`: `0.55`
  - `ignoreLow`: `false`
- Fields added to `EnemyState`:
  - `territorialState?: "idle" | "aggro"` (defined for `"bear"`; undefined for standard wave enemies)
  - `spawnX?: number`, `spawnZ?: number` (clear foraging/walk-back spot beside dumpster so bear never snags on dumpster AABB)
  - `homeX?: number`, `homeZ?: number` (dumpster center — look-at & leash anchor)
  - `denId?: string`, `denChunkKey?: string`
- Field added to `RunState`:
  - `clearedBearDenIds: Record<string, true>` (reset on `createRunState` and `advanceStage`; prevents infinite farm by walking out and back into the same chunk).
- Field added to `DropState`:
  - `kind: "xp" | "gold" | "heal"` (heal orb restores `15` HP on magnetic pickup to an injured alive player — full-HP players `p.hp >= p.maxHp` skip magnet/pickup so they don't rob injured Co-op teammates; pickup emits `{ kind: "damageNumber", x, z, amount: 15, heal: true }` and existing `"heal"` SFX).
- `SimEvent` (`damageNumber`): add optional `heal?: boolean` (renders green `+15` via `.ph-dmg--heal` in `vfx.ts` + `style.css`).

### 3.2 Territorial Lifecycle & AI

1. **Chunk Load (`syncActiveChunks`):**
   - For each newly activated chunk's `bearDens`, if `!state.clearedBearDenIds[den.id]` and no live enemy already has `e.denId === den.id`, spawn a `"bear"` at `(den.x, den.z)` with `territorialState: "idle"`, `spawnX: den.x`, `spawnZ: den.z`, `homeX: den.homeX`, `homeZ: den.homeZ`, `denId: den.id`, `denChunkKey: bp.key`, and `yaw` facing `(homeX, homeZ)`.
2. **Chunk Unload (`syncActiveChunks` + Bear AI):**
   - If a chunk unloads and a bear belonging to that chunk is still `territorialState === "idle"`, remove it cleanly (it will respawn when the player returns since `denId` is not cleared). If `"aggro"`, keep it alive until it leashes back or dies.
   - In the bear AI tick, if `territorialState === "idle"` and `e.denChunkKey && !state.activeChunks[e.denChunkKey]`, despawn it cleanly so a previously-aggro bear whose chunk unloaded never becomes orphaned.
3. **Idle State (`territorialState === "idle"`):**
   - Excluded from the `52 u` generic enemy despawn check AND **skipped by player auto-aim target selection** (`findNearestEnemy`, `bancomat`, `fluturi`, `microfon`, `sarma`, `breaking_news`, `cont_offshore`) and **rear Threat Bleed** (`computeThreatBleed`) so passive bears are not shot or flagged from `26 u` away! Players can still manually shoot an idle bear to provoke it.
   - If `Math.hypot(e.x - spawnX, e.z - spawnZ) > 0.6`, steers steadily back toward `(spawnX, spawnZ)` at `0.7 * speed`; once home, stands still facing `(homeX, homeZ)` (animated scavenging/munching in `bearModel.ts`).
   - **Aggro Trigger (NO `hp < maxHp` polling!):** transitions `idle → aggro` ONLY when:
     - Any alive player enters `<= 9.5 u` of the bear during AI tick, OR
     - Directly inside `damageEnemy` when the bear takes damage (never polled via `hp < maxHp`, preventing infinite roar-leash loops!).
   - On `idle → aggro`: sets `territorialState = "aggro"`, `calloutTimer = 1.4`, emits `{ kind: "sfx", sound: "bearRoar", x, z }` and `{ kind: "shockwave", x, z, radius: 3.0, color: "#ff9248" }`.
4. **Aggro State (`territorialState === "aggro"`):**
   - Chases nearest alive player at `speed = 6.2` and applies standard contact damage (`e.damage` — already stage-scaled).
   - **Leash / De-aggro:** If the bear is `> 26 u` from `(homeX, homeZ)` OR all alive players are `> 26 u` from `(homeX, homeZ)`, the bear switches back to `"idle"` and walks back to `(spawnX, spawnZ)` (restoring full HP once back home so it doesn't stay half-dead).
5. **On Defeat (`handleEnemyDeath`):**
   - Sets `state.clearedBearDenIds[e.denId] = true`.
   - Awards standard XP (`45`) drop + direct team Gold (`22`) (matching existing `handleEnemyDeath` direct-gold contract — zero double-award!) + **1 guaranteed `"heal"` orb (`value: 15`)** pushed unconditionally (not blocked by `MAX_DROPS = 180`; XP overflow merge searches backward for an existing `"xp"` drop instead of blindly checking `state.drops[last]`).

### 3.3 Co-op Protocol & Visuals (`src/net/protocol.ts`, `src/render/bearModel.ts`, `src/render/audio.ts`, `src/render/vfx.ts`, `src/main.ts`)

- Bump `PROTOCOL_VERSION = "0.3.0"`.
- `NetEnemy`: add optional `ts?: 1` (`1` when `territorialState === "aggro"`, omitted when `"idle"` or non-territorial — `unpackEnemy` restores `"aggro"` vs `"idle"` for `k === "bear"`).
- `NetDrop`: widen `k: "xp" | "gold" | "heal"`.
- `VfxRenderer` (`src/render/vfx.ts`): add green `DROP_HEAL_MAT` (`#4df07c`) for `"heal"` orbs (rendered slightly larger with a glowing plus/octahedron pulse) and green `.ph-dmg--heal` popup formatting (`+${amount}`).
- `SoundName`: add `"bearRoar"` (deep growl sawtooth + filtered noise burst in `SoundEngine`; also add `"bearRoar"` to `DISTANT_CULL_SOUNDS` in `main.ts`).
- `dragonModel.ts` (interim 3A compatibility before 3B+3C deletes it): narrow `PALETTES` key type to `Exclude<EnemyKind, "bear">` so `tsc` stays green.
- `main.ts`: refactor `EnemyRig` dispatch from `"halo" in rig` to a discriminated union on `rig.kind` (`"iliescu" | "bear" | "dragon"`) with explicit per-rig texture disposal (`disposeBearRig`).
- New `src/render/bearModel.ts`:
  - Stylized toon Carpathian brown bear (`#5d3b26` fur, `#8c6244` snout/belly, round ears, stubby tail, dark claws, menacing amber eyes when `"aggro"`).
  - Idle animation: leans forward toward dumpster with rhythmic head-munch bob.
  - Aggro animation: rears slightly with faster quadruped charge bob + floating `"MORR!"` callout sprite when `calloutTimer > 0` (texture disposed on rig cleanup).
  - Follows the exact `hitFlashTimer` / `corruptedTimer` contract of existing enemy rigs.

---

## 4. Pillar 3 — Atmospheric Camera-Aware Biome-Blended Fog (`src/render/scene.ts`, `src/game/settings.ts`, `src/render/menuUi.ts`, `src/render/hud.ts`)

### 4.1 Linear Fog + Biome Color Blending

- Replace `THREE.FogExp2` in `GameScene` constructor with `THREE.Fog(color, 26, 74)`.
- Add `GameScene.updateAtmosphere(biome: BiomeKind, stage: number, cameraMode: CameraMode, dt: number, enabled: boolean, inMenu?: boolean): void`:
  - If `!enabled`: sets `this.scene.fog = null`, resets `skyMat.uniforms.horizonColor` to `getStageConfig(stage).sky.horizon`, and returns.
  - Otherwise ensures `this.scene.fog` is a `THREE.Fog` instance.
  - **Target distance range:**
    - `inMenu`: `near = 28`, `far = 82`
    - `cameraMode === "tps"`: `near = 26`, `far = 74`
    - `cameraMode === "iso"`: `near = 42`, `far = 98`
  - **Target fog color:** Blend `65%` stage fog (`getStageConfig(stage).fog`) + `35%` biome tint:
    - `plaza` | `teleporter` | `city`: `#df8c5b` (warm Golden Hour urban amber)
    - `countryside`: `#e2bc7a` (sunlit wheat-gold mist)
    - `mountain`: `#86a8c6` (cool Carpathian alpine mist)
  - Smooth exponential lerp (`alpha = 1 - Math.exp(-2.0 * Math.min(dt, 0.1))`) on `fog.color`, `fog.near`, `fog.far`, and `skyMat.uniforms.horizonColor` (lerping toward the same blended horizon color so the ground dissolves seamlessly into the sky dome!).
  - When `atmosphericFog` transitions `false → true` or `setStageTheme` runs, snap the newly created `THREE.Fog` and `horizonColor` immediately to `computeTargetFog(...)` (no 1-frame color flash).
  - Wire `updateAtmosphere(...)` in `main.ts` inside **both** the menu early-return branch (`biome = "plaza", stage = 1, inMenu = true`) and the gameplay branch (`sampleBiomeAtWorld(state.seed, local.x, local.z)`), plus on init and inside `applySettingsPatch`.
- Export pure helper `computeTargetFog(biome, stage, cameraMode, inMenu)` so unit tests can verify exact ranges & biome color transitions without WebGL!

### 4.2 Settings Toggle & HUD Biome Pill

- `GameSettings` (`src/game/settings.ts`): add `atmosphericFog: boolean` (default `true`), sanitized & persisted in `localStorage`.
- `Setări` modal (`src/render/menuUi.ts`): add toggle checkbox `"Ceață atmosferică"` under the existing Graphics/Gameplay toggles, wired live into `GameScene`.
- `HudController` (`src/render/hud.ts`): calls `sampleBiomeAtWorld(state.seed, p.x, p.z)` directly (works identically in Solo & Co-op) to display a compact biome pill next to the Stage pill:
  - `plaza` → `Piața Centrală`
  - `city` → `București`
  - `countryside` → `La Țară`
  - `mountain` → `Munte · Stațiune`
  - `teleporter` → `Sanctuar`

---

## 5. Verification Plan (Part 1)

- **Unit Tests (Vitest):**
  - `src/game/worldGen.test.ts`: macro-biome coherence (adjacent chunks share biomes far more often than random), `(0, 0)` plaza & inner ring city, all 3 biomes (`city`, `countryside`, `mountain`) reachable within `±8` chunks, teleporter at `3.2..4.4` chunks preferring non-city, `MIN_CORRIDOR_GAP = 4.2` across 200+ generated chunks, mountain chunks emit `dumpster` + `bearDens`.
  - `src/game/simulation.test.ts`: bear spawns idle at mountain dumpster, stays idle when player is far (`> 9.5 u`), aggros when player approaches (`<= 9.5 u`) or shoots it, leashes back to dumpster when player flees (`> 26 u`), drops heal orb + records `clearedBearDenIds` on death so chunk reload does not respawn it, heal orb restores `+15 HP`.
  - `src/game/settings.test.ts`: `atmosphericFog` defaults `true`, round-trips & sanitizes non-boolean input.
  - `src/net/protocol.test.ts`: `NetEnemy.ts` and `NetDrop.k = "heal"` round-trip cleanly; `PROTOCOL_VERSION === "0.3.0"`.
  - `src/render/scene.test.ts` (pure helper test): `computeTargetFog` returns distinct ranges for `tps` vs `iso` and distinct tints for `city` / `countryside` / `mountain`.
  - `src/copy.test.ts`: zero cedillas (`ş ţ Ş Ţ`) across all new UI & biome/bear labels.
- **Browser Visual Verification & Live Deploy:**
  - Verify all 3 biomes, dumpster bear idle → aggro → kill → heal orb, fog gradient & toggle in `Setări`, both Solo and 2-tab Co-op, then deploy client (`cumsevoteaza`) + server (`BC250` `politicians-heaven.service`) together!
