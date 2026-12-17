# Politicians Heaven (Stage 1 — Alpha v0.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Politicians Heaven** Stage 1 (Alpha v0.1) — a playable 3D top-down isometric roguelike starring Șoșoacă against dragon hordes in an endless Golden Hour procedurally generated chunk world, built on a pure deterministic TypeScript simulation already architected for Stage 2's 1–4 player Co-op.

**Architecture:** Clean two-layer split inside `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven`: `src/game/` contains zero Three.js or DOM imports and implements deterministic seeded PRNG, `32 × 32` chunk generation, collision/spatial hashing, 10 stackable items, wave director, Teleporter/Boss logic, and `stepSimulation(state, inputsByPlayer, dt) -> SimEvent[]` (100% unit-tested in Vitest); `src/render/` renders the Golden Hour Three.js scene, ported `createSosoaca` and shared-geometry `createDragonModel`, streaming chunk props, VFX, Web Audio + `shout.mp3`, and the Romanian arcade HUD.

**Tech Stack:** Vite 6, TypeScript (strict), Three.js `0.160.0`, Vitest, Web Audio API, self-hosted `Fredoka` + `Luckiest Guy` fonts & `shout.mp3` copied from `BC250:~/projects/dragon-arena`.

**Spec:** [docs/superpowers/specs/2026-12-17-politicians-heaven-design.md](../specs/2026-12-17-politicians-heaven-design.md)

---

## Global Constraints

- Standalone project at `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven` — never modify `BC250:~/projects/dragon-arena`, `cumsevoteaza`, or `jocuri_cumvoteaza`.
- `src/game/**` must NEVER import `three`, `window`, or `document` (pure Node/Vitest-runnable TypeScript, reusable verbatim by Stage 2 `server/`).
- Every user-facing Romanian string uses comma-below diacritics (`ș`, `ț`, `Ș`, `Ț`, `ă`, `â`, `î`) — never cedillas (`ş`, `ţ`, `Ş`, `Ţ`).
- Zero external CDN fetches at runtime: fonts (`fredoka-*.woff2`, `luckiest-guy-*.woff2`) and `shout.mp3` are served locally from `public/`.
- Horde performance floor: dragon models share module-level `BufferGeometry` and per-element `MeshToonMaterial` instances, use translucent ground blob shadows (no per-swarmer shadow-map casting), and hard-cap live enemies at `120`.
- All procedural structures stay `height ≤ 4.2 u`, colliders maintain `≥ 4.2 u` minimum passage clearance, and `dt` is clamped per step (`≤ 0.05 s`).
- Verification gates: `npm run typecheck`, `npm test`, `npm run build` must exit `0`, plus live browser verification with `0` console/WebGL errors.

## Review Focus

1. **Weird/empty/Unicode run seeds (`""`, `"  "`, `"Șoșoacă!"`, negative numbers):** `normalizeSeed` must deterministically hash any input into a non-zero `uint32` and guarantee a valid open Spawn Plaza at `(0, 0)` plus a valid Teleporter chunk at distance `2.2–3.2` chunks without NaN or infinite loops. *(Pinned in Task 1 & Task 3 tests.)*
2. **Dash tunneling & corner wedging:** A `25 u/s` Dash or large step directly into an AABB car or building corner must never tunnel through the obstacle or trap the circle inside a collider. *(Pinned in Task 2 & Task 4 tests.)*
3. **Extreme item stacking (10+ stacks of every item):** Cooldown floors (`dash ≥ 0.9 s`, `megafon ≥ 2.2 s`), speed cap (`≤ +85%`), multishot spread cap (`≤ 36°`), tornado cap (`≤ 4`), and 3-distinct-card rolling must remain bounded and NaN-free. *(Pinned in Task 2 tests.)*
4. **Chunk revisit loot persistence & Teleporter Boss win invariants:** Revisiting a chunk must never respawn an opened chest; activating the Teleporter warps distant teammates (`> 22 u`) safely onto clear ground near the dome edge with `1.5 s` invuln; Victory requires BOTH Boss defeated AND `100%` dome charge. *(Pinned in Task 4 tests.)*
5. **Frame `dt` spikes (tab switch) & blocked AudioContext:** Simulation loop clamps `dt` (`≤ 0.05 s`, max 4 substeps/frame) so returning to a backgrounded tab never teleport-kills the player; `Audio` handles unresumed `AudioContext` and missing/undecoded `shout.mp3` via Web Audio synth fallback without unhandled rejections. *(Pinned in Task 6 & Task 7.)*

---

## File Map

- `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore` — Vite + TS + Three.js + Vitest scaffold
- `public/fonts/*.woff2`, `public/sounds/shout.mp3` — copied read-only from `BC250:~/projects/dragon-arena`
- `src/game/prng.ts` (+ `prng.test.ts`) — seed normalization, Mulberry32 PRNG, deterministic 2D chunk hashing
- `src/game/types.ts` — shared pure interfaces (`RunState`, `PlayerState`, `PlayerInput`, `EnemyState`, `ProjectileState`, `ChunkBlueprint`, `Collider`, `ItemId`, `SimEvent`)
- `src/game/items.ts` (+ `items.test.ts`) — 10-item catalog, hyperbolic/capped stat derivation, 3-distinct-card roller
- `src/game/collision.ts` (+ `collision.test.ts`) — circle vs circle/AABB `resolveCircleWorld` (with `ignoreLow`), segment hit check, `SpatialHashGrid`
- `src/game/worldGen.ts` (+ `worldGen.test.ts`) — deterministic `32 × 32` chunk blueprints (`plaza`, `teleporter`, `city`, `temple`, `park`) with `≥ 4.2 u` corridor guarantee and co-op chest scaling
- `src/game/director.ts` (+ `director.test.ts`) — difficulty tiers, HP/spawn scaling for 1–4 players, enemy archetype definitions, round-robin off-screen spawn picker
- `src/game/simulation.ts` (+ `simulation.test.ts`) — `createRunState`, `addPlayer`, `removePlayer`, `stepSimulation(state, inputsByPlayer, dt) -> SimEvent[]`
- `src/render/materials.ts` — shared 3-step toon gradient texture + reusable Golden Hour materials
- `src/render/sosoacaModel.ts` — faithful port of `createSosoaca` + accent ground ring + walk/megaphone/`AAAAAAAA!` animations
- `src/render/dragonModel.ts` — horde-optimized port of `createDragonModel` (shared geometries & per-element materials, blob ground shadow, Mega-Dragon crown/horns)
- `src/render/chunkRenderer.ts` — builds & disposes low-poly Golden Hour city blocks, cars, temples, parks, chests, and Teleporter dome
- `src/render/scene.ts` — Golden Hour gradient sky dome, fog, tracking shadow directional light, isometric camera with aim-lead/shake, `camRay` tall-prop occlusion fade, ground aim reticle
- `src/render/vfx.ts` — projectiles, Megafon shockwaves, red ground telegraph rings, burst particles, XP crystals, gold coins, pooled floating damage numbers
- `src/render/audio.ts` — ported Web Audio synth SFX + `shout.mp3` loader with synth fallback & mute toggle
- `src/render/hud.ts` & `src/style.css` — Title overlay (with seed input), top/bottom arcade HUD, Teleporter compass arrow, `[F]` interact prompt, Level-Up 3-card modal (`1`/`2`/`3`), Pause & Victory/Defeat screens
- `src/main.ts` — fixed-timestep game loop (`dt` clamp), keyboard/mouse isometric input & raycast aiming, chunk renderer sync, HUD/VFX/Audio wiring
- `src/copy.test.ts` — automated cedilla & Romanian diacritics gate across `src/` and `index.html`

---

### Task 1: Project Scaffold, Dragon-Arena Asset Copy, Pure PRNG & Core Types

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `index.html`
- Copy from `BC250:~/projects/dragon-arena`: `public/sounds/shout.mp3`, `public/fonts/fredoka-latin.woff2`, `public/fonts/fredoka-latin-ext.woff2`, `public/fonts/luckiest-guy-latin.woff2`, `public/fonts/luckiest-guy-latin-ext.woff2`
- Create: `src/game/prng.ts`, `src/game/types.ts`
- Test: `src/game/prng.test.ts`

**Interfaces:**
- Produces `src/game/prng.ts`:
  - `normalizeSeed(input: string | number | undefined): number` (always returns non-zero `uint32` in `[1, 0xffffffff]`)
  - `createRng(seed: number): () => number` (Mulberry32 in `[0, 1)`)
  - `randRange(rng: () => number, min: number, max: number): number`
  - `hashChunk(worldSeed: number, cx: number, cz: number, salt?: number): number`
- Produces `src/game/types.ts`:
  - `ItemId` union (`'cadenta' | 'multishot' | 'pierce' | 'explosive' | 'viteza' | 'megafon' | 'vitalitate' | 'bancomat' | 'tornada' | 'fluturi'`)
  - `EnemyKind` (`'forest' | 'sand' | 'ice' | 'fire' | 'elite' | 'boss'`)
  - `BiomeKind` (`'plaza' | 'teleporter' | 'city' | 'temple' | 'park'`)
  - `Collider` (`{ kind: 'circle'; x: number; z: number; r: number; heightClass: 'low' | 'tall' } | { kind: 'aabb'; minX: number; maxX: number; minZ: number; maxZ: number; heightClass: 'low' | 'tall' }`)
  - `ChunkBlueprint`, `ChestBlueprint`, `PropBlueprint`, `PlayerInput`, `PlayerState`, `EnemyState`, `ProjectileState`, `FireballTelegraph`, `TornadoState`, `DropState`, `ChestState`, `TeleporterState`, `RunConfig`, `RunState`, `SimEvent`

- [ ] **Step 1: Scaffold repo, install dependencies, and copy binary assets from BC250**
  - Initialize `package.json` with scripts `dev` (`vite`), `build` (`vite build`), `preview` (`vite preview`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), dependencies `three@0.160.0`, devDependencies `@types/three@0.160.0`, `typescript@^5.7.2`, `vite@^6.0.0`, `vitest@^3.0.0`.
  - Write `tsconfig.json` (`strict: true`, `target: "ES2022"`, `moduleResolution: "bundler"`, `noEmit: true`), `vite.config.ts`, `.gitignore` (`node_modules`, `dist`, `.superpowers`), and minimal placeholder `index.html`.
  - Run `npm install` and `scp -o BatchMode=yes BC250:~/projects/dragon-arena/sounds/shout.mp3 public/sounds/` + `scp -o BatchMode=yes BC250:~/projects/dragon-arena/fonts/*.woff2 public/fonts/`.
  - Verify all 5 files exist in `public/`.

- [ ] **Step 2: Write failing PRNG tests in `src/game/prng.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { createRng, hashChunk, normalizeSeed, randRange } from "./prng";

describe("prng", () => {
  it("normalizes empty, whitespace, Unicode, zero, and negative seeds to valid non-zero uint32", () => {
    for (const raw of [undefined, "", "   ", 0, -42, "Șoșoacă!", "123456"]) {
      const s = normalizeSeed(raw);
      expect(Number.isInteger(s)).toBe(true);
      expect(s).toBeGreaterThanOrEqual(1);
      expect(s).toBeLessThanOrEqual(0xffffffff);
    }
    expect(normalizeSeed("Șoșoacă!")).toBe(normalizeSeed("Șoșoacă!"));
    expect(normalizeSeed("123456")).toBe(normalizeSeed(123456));
  });

  it("produces deterministic sequences and distinct chunk hashes", () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    expect(hashChunk(42, 1, 2)).toBe(hashChunk(42, 1, 2));
    expect(hashChunk(42, 1, 2)).not.toBe(hashChunk(42, 2, 1));
    expect(hashChunk(42, -1, 0)).not.toBe(hashChunk(42, 1, 0));
    const rng = createRng(7);
    const v = randRange(rng, 10, 20);
    expect(v).toBeGreaterThanOrEqual(10);
    expect(v).toBeLessThan(20);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**
  - Run: `npx vitest run src/game/prng.test.ts` — expected: FAIL (module `./prng` not found).

- [ ] **Step 4: Implement `src/game/prng.ts` and `src/game/types.ts`**
  - Implement FNV-1a string hashing inside `normalizeSeed` (parsing clean integer strings directly so `"123456"` and `123456` match), Mulberry32 `createRng`, `randRange`, and avalanche-mixed `hashChunk`.
  - Define all pure TypeScript interfaces in `src/game/types.ts` matching Section 5 of the spec (including `PlayerInput.seq`, `PlayerState.chestsOpened`, `PlayerState.pendingLevelUps`, `PlayerState.status`, `PlayerState.reviveProgress`, `Collider.heightClass`).

- [ ] **Step 5: Run tests & typecheck**
  - Run: `npm test && npm run typecheck` — expected: PASS (0 errors).

---

### Task 2: 10-Item Stackable Catalog & Collision / Spatial-Hash Engine

**Files:**
- Create: `src/game/items.ts`, `src/game/collision.ts`
- Test: `src/game/items.test.ts`, `src/game/collision.test.ts`

**Interfaces:**
- Consumes: `src/game/types.ts`, `src/game/prng.ts`
- Produces `src/game/items.ts`:
  - `ITEMS: readonly ItemDef[]` (all 10 items with exact Romanian names, category `'passive' | 'weapon'`, icon/accent color, short RO description)
  - `ITEM_MAP: Record<ItemId, ItemDef>`
  - `computePlayerStats(items: Record<ItemId, number>, teamLevel: number): ComputedPlayerStats`
  - `rollUpgradeChoices(rng: () => number): [ItemId, ItemId, ItemId]`
- Produces `src/game/collision.ts`:
  - `resolveCircleWorld(x: number, z: number, radius: number, colliders: readonly Collider[], ignoreLow?: boolean): { x: number; z: number; hit: boolean }`
  - `moveCircleSubstepped(x: number, z: number, dx: number, dz: number, radius: number, colliders: readonly Collider[], ignoreLow?: boolean): { x: number; z: number; hit: boolean }`
  - `segmentHitsCollider(ax: number, az: number, bx: number, bz: number, radius: number, colliders: readonly Collider[], ignoreLow?: boolean): boolean`
  - `class SpatialHashGrid<T extends { x: number; z: number }>` (`clear()`, `insert(item)`, `query(x, z, radius, out)`)

- [ ] **Step 1: Write failing tests for `items.ts` and `collision.ts`**
  - `items.test.ts`: verifies exactly 10 items (7 passive, 3 weapon), base stats at 0 stacks (`fireRate = 3.6`, `damage = 18`, `moveSpeed = 9.5`, `dashCooldown = 2.8`, `megaphoneCooldown = 6.5`, `megaphoneRadius = 7.5`, `maxHp = 100`, `magnetRadius = 4.5`), stack math for every item, **extreme 15-stack cap invariants** (`moveSpeed ≤ 9.5 * 1.85`, `dashCooldown ≥ 0.9`, `megaphoneCooldown ≥ 2.2`, `multishotSpreadDeg ≤ 36`, `tornadoCount ≤ 4`, zero NaNs), and `rollUpgradeChoices` returning 3 distinct valid `ItemId`s over 100 rolls.
  - `collision.test.ts`: circle pushed cleanly out of circle & AABB colliders; `ignoreLow = true` passes through `'low'` cars while colliding with `'tall'` buildings; **anti-tunneling test** (`moveCircleSubstepped` moving `dx = 6.0` into a `1.3`-thick car AABB stops cleanly in front instead of emerging on the other side); corner wedge test (two adjacent AABBs leave circle outside both); `segmentHitsCollider` catches thin obstacle hits; `SpatialHashGrid` returns all items within radius across negative/positive cell boundaries.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `npx vitest run src/game/items.test.ts src/game/collision.test.ts` — expected: FAIL.

- [ ] **Step 3: Implement `src/game/items.ts` and `src/game/collision.ts`**
  - Implement all 10 exact items & formulas from Spec Section 5.7.
  - Implement multi-pass `resolveCircleWorld` (3 iterations so corner overlaps settle cleanly), `moveCircleSubstepped` (step ≤ `radius * 0.6`), analytical segment-vs-circle & slab segment-vs-AABB in `segmentHitsCollider`, and integer-keyed `SpatialHashGrid` (`cellSize = 4`).

- [ ] **Step 4: Run tests & typecheck**
  - Run: `npm test && npm run typecheck` — expected: PASS.

---

### Task 3: Deterministic Seeded Procedural Chunk Generator

**Files:**
- Create: `src/game/worldGen.ts`
- Test: `src/game/worldGen.test.ts`

**Interfaces:**
- Consumes: `src/game/prng.ts`, `src/game/types.ts`
- Produces `src/game/worldGen.ts`:
  - `CHUNK_SIZE = 32`
  - `MIN_CORRIDOR_GAP = 4.2`
  - `worldToChunk(x: number, z: number): { cx: number; cz: number }`
  - `chunkKey(cx: number, cz: number): string`
  - `getTeleporterChunkCoord(worldSeed: number): { cx: number; cz: number }`
  - `getTeleporterWorldPos(worldSeed: number): { x: number; z: number }`
  - `generateChunk(worldSeed: number, cx: number, cz: number, playerCount?: number): ChunkBlueprint`

- [ ] **Step 1: Write failing tests in `src/game/worldGen.test.ts`**
  - Determinism: same `(seed, cx, cz, playerCount)` returns deep-equal `ChunkBlueprint`.
  - Spawn Plaza `(0, 0)`: `biome === 'plaza'`, zero colliders within radius `9 u` of `(0, 0)`, and at least 1 starter chest present.
  - Teleporter chunk: across 50 seeds (including edge seeds `1`, `0xffffffff`, `normalizeSeed("Șoșoacă!")`), `Math.hypot(cx, cz)` is in `[2.2, 3.2]`, `biome === 'teleporter'`, center monolith collider (`r = 1.4`, `'tall'`) is present, and the `26 × 26` open interior has no stray blocking obstacles.
  - Biome diversity: sampling a `7 × 7` grid produces all three standard biomes (`city`, `temple`, `park`), city chunks contain `'low'` car props/colliders and `'tall'` buildings with `height ≤ 4.2`, temple chunks yield higher average chest counts than park chunks, and `playerCount = 4` spawns strictly more total chests across a `7 × 7` grid than `playerCount = 1`.
  - **Corridor clearance invariant:** across 60 generated chunks, every pair of colliders inside a chunk (excluding the Teleporter's own 4 outer corner columns vs monolith) maintains surface-to-surface gap `≥ 4.2 u` and respects a `2.1 u` chunk-border margin so cross-chunk pairs also guarantee `≥ 4.2 u` passage!

- [ ] **Step 2: Run test to verify failure**
  - Run: `npx vitest run src/game/worldGen.test.ts` — expected: FAIL.

- [ ] **Step 3: Implement `src/game/worldGen.ts`**
  - Place colliders using a rejection helper `tryPlaceCollider(colliders, candidate, minGap = 4.2, borderMargin = 2.1)` that checks exact surface-to-surface distance against existing colliders and stays `≥ 2.1 u` inside the chunk border (automatically guaranteeing `≥ 4.2 u` across neighboring chunk edges!).
  - Emit rich `PropBlueprint` metadata (`road`, `crosswalk`, `building`, `car`, `streetlamp`, `column`, `brokenColumn`, `brazier`, `altar`, `tree`, `bench`, `rock`, `plazaTile`, `teleporter`) with all heights `≤ 4.2 u`.

- [ ] **Step 4: Run tests & typecheck**
  - Run: `npm test && npm run typecheck` — expected: PASS.

---

### Task 4: Difficulty Director & Pure Multi-Player-Ready Simulation

**Files:**
- Create: `src/game/director.ts`, `src/game/simulation.ts`
- Test: `src/game/director.test.ts`, `src/game/simulation.test.ts`

**Interfaces:**
- Consumes: `src/game/prng.ts`, `src/game/types.ts`, `src/game/items.ts`, `src/game/collision.ts`, `src/game/worldGen.ts`
- Produces `src/game/director.ts`:
  - `MAX_LIVE_ENEMIES = 120`
  - `ENEMY_ARCHETYPES: Record<EnemyKind, EnemyArchetype>` (exact HP/speed/damage/scale/drops from Spec 5.5)
  - `getDifficultyTier(elapsedSec: number): { id: 'usor' | 'mediu' | 'greu' | 'haos'; label: string; hpScale: number }`
  - `getCoopMultipliers(playerCount: number): { hpMult: number; spawnMult: number }`
  - `pickSpawnPosition(rng, targetX, targetZ, colliders): { x: number; z: number } | null`
- Produces `src/game/simulation.ts`:
  - `xpNeededForLevel(level: number): number`
  - `chestCostForPlayer(player: PlayerState): number` (`25 + 15 * player.chestsOpened`)
  - `createRunState(seed: string | number, initialPlayers: { id: string; name: string }[], config?: Partial<RunConfig>): RunState`
  - `addPlayer(state: RunState, id: string, name: string): PlayerState`
  - `removePlayer(state: RunState, id: string): void`
  - `chooseUpgrade(state: RunState, playerId: string, cardIndex: 0 | 1 | 2): boolean`
  - `stepSimulation(state: RunState, inputsByPlayer: Record<string, PlayerInput>, dt: number): SimEvent[]`

- [ ] **Step 1: Write failing tests in `src/game/director.test.ts` and `src/game/simulation.test.ts`**
  - `director.test.ts`: verifies difficulty tiers at `0s` (`UȘOR`), `75s` (`MEDIU`), `150s` (`GREU`), `225s` (`HAOS`), `hpScale` formula, 1–4 player multipliers (`playerCount = 4` → `hpMult = 2.35`, `spawnMult = 2.05`), and `pickSpawnPosition` staying in `[26, 36]` radius on non-colliding ground.
  - `simulation.test.ts`:
    - Movement, screen-aligned velocity, Dash burst (`25 u/s`, `0.20 s`), invuln frames (`0.28 s`), and cooldown (`2.8 s`).
    - Primary fire spawns projectile along aim direction; multishot spawns fan; pierce hits multiple enemies; explosive deals splash damage; Megafon damages + knocks back + stuns enemies within `7.5 u` and emits `sfx: 'shout'`.
    - All 3 auto-weapons (`bancomat` homing coins, `tornada` orbiting vortices, `fluturi` homing butterflies) fire and deal damage when stacked.
    - XP crystal magnet + shared team level-up (`pauseOnLevelUp = true` freezes simulation until `chooseUpgrade`; `pauseOnLevelUp = false` keeps stepping and lets each player pick independently).
    - **Per-player chest economy & chunk revisit persistence:** opening a chest deducts `25` from P1 (next chest costs `40` for P1, still `25` for P2), records `openedChestIds`, and walking 4 chunks away and back does NOT respawn the chest.
    - **Teleporter Boss + Co-op warp & Victory invariants:** activating Teleporter spawns Mega-Dragon Boss, warps teammate `> 22 u` away onto clear ground near dome edge with `1.5 s` invuln; killing Boss at `< 100%` charge does NOT win yet; hitting `100%` charge with Boss alive does NOT win yet; meeting BOTH sets `phase = 'victory'`.
    - **Co-op downed/revive & disconnect:** in 2-player run, P1 hitting `0 HP` becomes `'downed'` (not defeat); P2 standing within `3.0 u` for `3.0 s` revives P1 at `50%` HP with `2.0 s` invuln; removing P2 while P1 is downed triggers `'defeat'`; in Solo, `0 HP` triggers `'defeat'` immediately.
    - Active enemy count never exceeds `120` over a simulated 300-second run.

- [ ] **Step 2: Run tests to verify failure**
  - Run: `npx vitest run src/game/director.test.ts src/game/simulation.test.ts` — expected: FAIL.

- [ ] **Step 3: Implement `src/game/director.ts` and `src/game/simulation.ts`**
  - Implement active chunk window union across all players (both `alive` and `downed`), round-robin spawns, nearest-player despawn (`> 52 u`), `SpatialHashGrid` soft enemy separation, `2:00` Elite Mini-Boss (grants `+1` random item to every player on death), Dragon de Foc & Mega-Dragon ground telegraphs + parabolic fireballs (`ignoreLow = true`), Mega-Dragon charge dash + add summon pattern, and `SimEvent[]` emission.

- [ ] **Step 4: Run full pure simulation test suite & typecheck**
  - Run: `npm test && npm run typecheck` — expected: PASS.

---

### Task 5: Golden Hour 3D Scene, Ported Models & Procedural Chunk Renderer

**Files:**
- Create: `src/render/materials.ts`, `src/render/sosoacaModel.ts`, `src/render/dragonModel.ts`, `src/render/chunkRenderer.ts`, `src/render/scene.ts`

**Interfaces:**
- Consumes: `three`, `src/game/types.ts`, `src/game/worldGen.ts`
- Produces:
  - `src/render/materials.ts`: `toon(color, extra?)`, `rocky(color)`, `MAT` shared Golden Hour material cache
  - `src/render/sosoacaModel.ts`: `createSosoacaModel(accentColor: string): SosoacaRig` + `updateSosoacaRig(rig, player, dt, t)` (tricolor coat, yellow scarf, glasses, mask, blaster, vibrating megaphone, `AAAAAAAA!` sprite, accent ground ring, walk stride, hit shake)
  - `src/render/dragonModel.ts`: `createDragonRig(kind: EnemyKind): DragonRig` + `updateDragonRig(rig, enemy, dt, t)` (module-level shared `BufferGeometry` + per-element shared toon materials, translucent ground blob shadow disc, golden crown/horns on Boss, wing flap & waddle animation, hit flash)
  - `src/render/chunkRenderer.ts`: `class ChunkRenderer` (`sync(activeChunks, openedChestIds, teleporterState, time)`, `getFadeableMeshes()`, `dispose()`)
  - `src/render/scene.ts`: `class GameScene` (WebGLRenderer, Golden Hour gradient sky dome shader, warm fog, Hemisphere + tracking `2048×2048` shadow DirectionalLight, FOV 42° isometric camera with smooth follow + aim-lead + trauma screen-shake, `screenToAimPlane(ndcX, ndcY)`, ground reticle mesh, `updateOcclusionFade(playerPos, fadeables)`)

- [ ] **Step 1: Implement `src/render/materials.ts`, `src/render/sosoacaModel.ts`, and `src/render/dragonModel.ts`**
  - Port 3-band `DataTexture([90, 170, 255])` toon gradient and reusable cached geometries/materials.
  - Port `createSosoaca` faithfully (tricolor sphere + cylinder coat, yellow torus scarf, lanyard/badge, blonde hair, eyes/glasses, black leather muzzle with bars, red/blue sleeves, Nerf blaster, red-white megaphone moving to mouth during `megaphoneTimer > 0`, pulsing `AAAAAAAA!` canvas sprite, plus colored accent ring under feet for multi-player readability).
  - Port `createDragonModel` for `forest`, `sand`, `ice`, `fire`, `elite` (golden aura ring), and `boss` (`scale 2.4`, golden crown + glowing eyes + real shadow casting). Zero `new SphereGeometry()` per spawn — share unit geometries and scale meshes!

- [ ] **Step 2: Implement `src/render/chunkRenderer.ts` and `src/render/scene.ts`**
  - Build crisp stylized Golden Hour low-poly meshes for every `PropBlueprint` (warm asphalt roads + crosswalks, terracotta/cream buildings `≤ 4.2 u` with glowing golden windows, colorful low-poly parked cars with headlights/taillights, classical sandstone columns + glowing braziers, olive-gold park trees/benches/boulders, interactive golden chests with lid open animation, and Teleporter monolith + pulsing `16 u` charge dome).
  - Track fadeable `'tall'` meshes for `camRay` opacity fading (`0.32`) when occluding the player.
  - Ensure `ChunkRenderer` cleanly removes and disposes exited chunks (disposing only per-chunk non-shared resources, never shared module geometries/materials).

- [ ] **Step 3: Verify compilation**
  - Run: `npm run typecheck` — expected: PASS (0 errors).

---

### Task 6: Combat VFX, Ported Web Audio & Golden Hour Arcade HUD

**Files:**
- Create: `src/render/vfx.ts`, `src/render/audio.ts`, `src/render/hud.ts`, `src/style.css`
- Modify: `index.html`

**Interfaces:**
- Consumes: `three`, `src/game/types.ts`, `src/game/items.ts`, `src/game/director.ts`, `src/game/simulation.ts`
- Produces:
  - `src/render/vfx.ts`: `class VfxRenderer` (`sync(state, events, dt, camera)` — renders player projectiles with trails, Bancomat spinning gold coins, orbiting sand tornadoes, homing butterflies, enemy parabolic fireballs + glowing red ground telegraph rings, Megafon expanding sonic rings, explosion/hit particles, magnetic XP crystals, gold coins, and pooled 2D screen-projected damage popups)
  - `src/render/audio.ts`: `class SoundEngine` (`unlock()`, `play(name)`, `toggleMute()`, `isMuted()` — ported Web Audio synth + `public/sounds/shout.mp3` decode with graceful synth fallback)
  - `src/render/hud.ts`: `class HudController` (`render(state, localPlayerId, teleporterScreenInfo, interactPrompt)`, callbacks for `onStart`, `onPickCard`, `onResume`, `onRestartSameSeed`, `onNewRun`, `onToggleMute`)

- [ ] **Step 1: Implement `src/render/vfx.ts` and `src/render/audio.ts`**
  - Pool projectile, particle, pickup, and telegraph meshes so fighting 100+ dragons generates near-zero GC pauses.
  - Ensure `SoundEngine` lazily initializes `AudioContext` on first pointer/key gesture, loads `sounds/shout.mp3` without throwing on decode failure, and rate-limits rapid `nerf`/`hitConfirm`/`coin` sounds (min `45 ms` gap) so high attack speed stays crisp and pleasant.

- [ ] **Step 2: Implement `index.html`, `src/style.css`, and `src/render/hud.ts`**
  - Self-host `@font-face` rules for `Luckiest Guy` and `Fredoka` (`latin` + `latin-ext` subsets from `/fonts/*.woff2`).
  - Style the Golden Hour arcade HUD (warm cream/dark-violet panels, antique-gold borders, high contrast, zero pointer-event blocking over the canvas except modals/buttons).
  - Wire Title screen (with editable Seed input + randomizer button + controls legend + `JOACĂ`), Top HUD (difficulty badge + timer, team Level + XP bar, Gold, Kills, Seed pill, Mute `M`, Pause `Esc`), Boss HP + Teleporter charge bars, edge-of-screen Teleporter compass arrow (`Teleporter · Xm`), `[F]` interaction prompt, Bottom bar (HP, 3 cooldown ability badges, item stack strip with hover tooltips), Level-Up 3-card modal (`1`/`2`/`3` + click), Toast feed, Pause modal, and Victory/Defeat summary modal.

- [ ] **Step 3: Verify compilation**
  - Run: `npm run typecheck` — expected: PASS.

---

### Task 7: Main Game Loop, Diacritics Gate & Live Browser Playtest Verification

**Files:**
- Create: `src/main.ts`, `src/copy.test.ts`

**Interfaces:**
- Consumes: `src/game/*`, `src/render/*`

- [ ] **Step 1: Write `src/copy.test.ts` (automated Romanian diacritics gate)**
  - Scans `index.html` and all `.ts` files under `src/` for forbidden legacy cedillas (`[\u015f\u0163\u015e\u0162]`) and asserts zero matches.

- [ ] **Step 2: Implement `src/main.ts`**
  - Bootstraps `GameScene`, `ChunkRenderer`, `VfxRenderer`, `SoundEngine`, `HudController`, and player rig map (`Map<string, SosoacaRig>`) + enemy rig pool (`Map<number, DragonRig>`).
  - Title screen shows live slow-orbiting Golden Hour 3D camera over Șoșoacă in the Spawn Plaza of the selected seed (updating live if seed changes!).
  - Fixed-timestep accumulator (`FIXED_DT = 1 / 60`, clamped raw `dt ≤ 0.05 s`, max 4 substeps per frame) feeds screen-aligned isometric `WASD`/Arrow input + ground-plane cursor raycast aim + `LMB`/`RMB`/`E`/`Space`/`Shift`/`F`/`1`/`2`/`3`/`M`/`Esc` into `stepSimulation`.
  - Syncs `ChunkRenderer`, all `Object.values(state.players)` rigs, all active enemy rigs, `VfxRenderer`, `SoundEngine`, Teleporter screen-edge compass vector, and `HudController`.

- [ ] **Step 3: Run full automated checks**
  - Run: `npm run typecheck && npm test && npm run build` — expected: 0 errors, all Vitest suites green, clean production Vite bundle in `dist/`.

- [ ] **Step 4: Live browser verification (Playwright / browser subagent)**
  - Start local Vite dev/preview server and open in the built-in browser.
  - Verify visually and interactively:
    - Title screen loads with Golden Hour 3D Spawn Plaza & Șoșoacă visible, 0 console/WebGL errors, all self-hosted fonts loaded.
    - Clicking `JOACĂ` enters gameplay; `WASD` moves smoothly in isometric space; mouse aiming rotates Șoșoacă & moves ground reticle; `LMB` shoots darts; `RMB` lifts megaphone with `AAAAAAAA!` and shockwave ring; `Space` dashes smoothly.
    - Dragon enemies spawn, chase, take damage, die, and drop XP crystals & gold; chunk streaming works when running out of Spawn Plaza (cities/cars/temples visible); Teleporter compass arrow tracks direction; Level-up modal pauses and applies selected upgrade.
    - Inspect captured screenshots via `read_file` to confirm Golden Hour aesthetic, readability, and zero visual defects.

---

## Self-Review Summary
- **Spec coverage:** Every requirement in Sections 1–6 of `2026-12-17-politicians-heaven-design.md` (Golden Hour look, FOV 42° isometric camera + aim-lead + occlusion fade, seeded `32×32` chunks with `≥ 4.2 u` gaps + cars/cities/temples/parks/Teleporter, ported Șoșoacă + 4 shared-geometry dragon archetypes + Mega-Dragon Boss, 10 stackable items, per-player chest economy, 1–4 player co-op-ready simulation contract, `shout.mp3` + Web Audio synth, Romanian HUD with comma-below diacritics) maps cleanly to Tasks 1–7.
- **Type consistency:** `ItemId`, `EnemyKind`, `Collider.heightClass`, `ChunkBlueprint`, `PlayerInput.seq`, `PlayerState`, `RunState`, `SimEvent`, and `stepSimulation(state, inputsByPlayer, dt)` match across Tasks 1–7.
- **Review Focus:** All 5 edge-case classes have explicit tests/guards in Tasks 1, 2, 3, 4, 6, and 7.
