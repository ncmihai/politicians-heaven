# Politicians Heaven (Alpha v0.1) — Design Specification

**Date:** 2026-12-17
**Status:** Ready for owner approval (builder-check passed)
**Repository / Workspace:** `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven` (standalone project, separate from `cumsevoteaza` and `jocuri_cumvoteaza`)
**Source reference (read-only port):** `BC250:~/projects/dragon-arena` (`arena.ncmihai.dev`, directly reachable via `ssh -o BatchMode=yes BC250` for copying `sounds/shout.mp3`, `fonts/*.woff2`, and porting `humanModel.js`, `dragonModel.js`, `audio.js`, `utils.js`, `controls.js`)

---

## 1. Intent and Why

Build **Politicians Heaven**, a fast, tactile **3D top-down isometric roguelike** (Solo + up to **4-player Co-op**) that fuses the active combat feel, chest loot, escalating timer, and Teleporter boss loop of **Risk of Rain 2** with the horde survival, XP gem collection, and 3-card upgrade dopamine of **Vampire Survivors**.

- **Why standalone (not in `cumvoteaza` / `jocuri_cumvoteaza`):** `cumvoteaza.ncmihai.dev` enforces strict civic neutrality (D-121: no satire targeting real politicians or parties, no scores/grading) and ships lightweight React SSR widgets. **Politicians Heaven** is a satirical 3D WebGL action game built with Three.js and lives cleanly in its own repo (deployable later on its own BC250 port `3010`/subdomain without risking `cumvoteaza.ncmihai.dev` or live `arena.ncmihai.dev`).
- **Delivery in 2 clean stages (owner-approved):**
  - **Stage 1 (Alpha v0.1 — Playable Solo on a Co-op-Ready Core):** Build the complete playable game with `src/game/` architected from Day 1 for `1–4` players (`players: Record<string, PlayerState>`, per-player inputs, shared team XP, team kill gold, downed/revive state, multi-player chunk union, serializable `SimEvent[]`) so zero simulation refactor is needed later — and ship a rock-solid Solo experience first.
  - **Stage 2 (Co-op 1–4 Multiplayer):** Add `server/` (Node + Socket.IO, modeled after `dragon-arena/server/`) running the exact same pure `src/game/simulation.ts`, with 4-letter room codes, lobby up to 4 players, 20 Hz snapshot sync + interpolation, non-blocking level-up picker, and downed/revive HUD beams.
- **Alpha v0.1 cast:** Play as **Șoșoacă** (ported from `dragon-arena`'s `createSosoaca`, complete with tricolor coat, blaster, animated vibrating megaphone, `AAAAAAAA!` callout, and `shout.mp3`; differentiated in Co-op by 4 player ring/scarf accent colors + overhead nameplates) fighting endless waves of **dragons** (ported from `dragon-arena`'s `dragonModel.js` as alpha enemies while future politician/minion models are deferred).
- **World:** An endless **seed-driven procedurally generated 3D world** (chunk streaming as you move) featuring stylized low-poly city blocks, parked cars, temples/ruins, parks, loot chests, and a Teleporter Temple — rendered in a warm, high-contrast **Golden Hour** aesthetic.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals (Stage 1 — Alpha v0.1, Scope of First Implementation Plan)
1. **Immediate fun in 5 seconds:** Open the page, see Șoșoacă in a sunlit Golden Hour plaza with a seed displayed, click **Joacă**, and start blasting incoming dragon hordes with zero pointer-lock friction.
2. **Smooth 60 FPS under hordes:** Maintain smooth desktop performance with 80–120+ simultaneous 3D enemies, projectiles, particles, XP gems, and active chunk streaming by using shared geometries/materials, blob ground shadows for swarmer enemies, and spatial hashing.
3. **Genuine *RoR2* + *VS* hybrid loop:** Active twin-stick mouse aiming + 3 tactile abilities (`LMB` primary fire, `RMB` Megafon AoE, `Space`/`Shift` Dash), magnetic XP level-up modals (pick 1 of 3 stackable upgrades), world chests opened with gold, escalating difficulty clock, and a discoverable Teleporter that summons the **Mega-Dragon Boss**.
4. **Seeded infinite chunk streaming:** Moving in any direction deterministically generates new `32 × 32` chunks from `(worldSeed, cx, cz, playerCount)` — city blocks with cars, temples with higher chest odds, parks/roads — and disposes far chunks cleanly without memory leaks.
5. **Co-op-ready deterministic core & multi-player-aware renderer:** Pure TypeScript simulation in `src/game/` (`players: Record<string, PlayerState>`, `stepSimulation(state, inputsByPlayer, dt)`, `SimEvent[]`, shared XP, per-player chest economy, downed/revive rules, 1–4 player scaling, `inputSeq` field) fully tested in Vitest, AND `src/render/` renders all `Object.values(state.players)` with accent ground rings so Stage 2 drops in without refactoring Stage 1. Stage 1 HUD implements Solo modals + cleanly isolates the level-up renderer so Stage 2 adds the compact non-blocking Co-op card bar, lobby, and downed beacons.

### Stage 2 (Separate Follow-Up Implementation Plan — Co-op 1–4 Multiplayer)
- Node + Socket.IO authoritative room server (`server/`) reusing `src/game/simulation.ts` at 60 Hz (20 Hz snapshots + `SimEvent[]` broadcast, client-side local movement prediction + light server reconciliation using `inputSeq`, rooms locked on run start, clean disconnect removal).
- 4-letter room codes (`ABCD`), lobby for 1–4 players (name, ready state, shared seed), client interpolation for remote players/dragons, non-blocking bottom `1`/`2`/`3` level-up bar in Co-op, `Esc` local overlay (no server pause), and downed/revive HUD beams.

### Non-Goals (Deferred beyond Stages 1–2)
- Additional playable characters or custom politician enemy models (alpha uses Șoșoacă + the 4 dragon archetypes; future characters plug cleanly into `PlayerState.characterId`).
- Persistent accounts, server leaderboards, or meta-progression unlocks (local `localStorage` best-run record is optional/minor, no database).
- Multi-stage looping (Alpha ends with a clear Victory screen after defeating the Teleporter Mega-Dragon Boss and charging the Teleporter to 100%).
- Dedicated mobile touch joysticks (desktop keyboard + mouse is primary in Alpha; responsive viewport resizing still works cleanly).

### Anti-Goals (Failure conditions even if code runs)
- **Camera occlusion:** Tall buildings, domes, or trees hiding Șoșoacă or incoming dragons from the isometric camera.
- **Stuck collisions:** Player or enemies wedging into corners of buildings, temple steps, or cars during kiting.
- **Unreadable chaos:** Enemy fireballs hitting without ground telegraphs, or bullets blending into Golden Hour lighting.
- **Frame-rate collapse:** Instantiating unshared `SphereGeometry`/`MeshToonMaterial` + full shadow casters per enemy and tanking FPS past 30 dragons.
- **Touching live services:** Modifying `~/projects/dragon-arena` on BC250 or any file in `cumsevoteaza` / `jocuri_cumvoteaza`.

---

## 3. Constraints

- **Stack:** Vite 6+, TypeScript (strict), Three.js `0.160.0` (matching `dragon-arena` for clean model porting), Vitest for unit tests.
- **Self-contained assets:** Copy `sounds/shout.mp3`, `fonts/fredoka-*.woff2`, and `fonts/luckiest-guy-*.woff2` from `BC250:~/projects/dragon-arena` via `scp -o BatchMode=yes BC250:~/projects/dragon-arena/...` into `public/` during initial scaffold (total ~141 KB). Zero external CDN fetches at runtime. If `BC250` were temporarily unreachable on another machine, the repo already holds the copied files in `public/` once committed, and `audio.ts` retains Web Audio synth fallback for `shout`.
- **Language & diacritics:** Romanian UI copy with proper comma-below diacritics (`ș`, `ț`, `Ș`, `Ț`, `ă`, `â`, `î`), never cedillas (`ş`, `ţ`).
- **Browser autoplay compliance:** Web Audio `AudioContext` initializes/resumes on the first click/keypress; audio gracefully falls back to Web Audio synthesis if `shout.mp3` fails to decode.
- **Verification gates:** `npm run typecheck`, `npm test`, and `npm run build` must all pass cleanly, plus live browser verification with zero console/WebGL errors.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **A. Standalone Vite + TypeScript + Three.js + Vitest repo *(Selected)*** | New repo at `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven`, cleanly porting `createSosoaca`, `createDragonModel` (with shared geometries), `toon()`, `shout.mp3`, and Web Audio synth from `dragon-arena`. | ~15 min initial porting overhead and its own future deploy setup, but zero multiplayer/3rd-person baggage, strict TypeScript + Vitest coverage on procedural/collision/progression math, and zero risk to live `arena.ncmihai.dev`. |
| **B. New mode inside `dragon-arena` (`arena.ncmihai.dev`)** | Add a roguelike mode directly to the vanilla JS `dragon-arena` codebase. | Reuses existing subdomain, but mixes PvP multiplayer and isometric roguelike in an untyped, untested codebase with no git repo, risking regressions on live `arena.ncmihai.dev`. |
| **C. Standalone vanilla JS without bundler** | New repo mirroring `dragon-arena`'s `importmap` + raw `.js` structure. | Slightly faster initial scaffold, but lacks TypeScript safety, Vitest ergonomics, and bundling as item interactions and chunk collision systems grow. |

**Owner decision:** **Approach A**, named **Politicians Heaven** (`/Users/ncmihai/Desktop/SITE CWN/politicians-heaven`).

---

## 5. Detailed Design (Alpha v0.1)

### 5.1 Visual Direction: Stylized Golden Hour
- **Palette & Atmosphere:**
  - Sky dome shader/gradient: deep twilight indigo-violet zenith (`#2b1d4a`), warm burnt coral mid-sky (`#c85b3c`), glowing amber-gold horizon (`#f6b666`).
  - Distance fog: `THREE.FogExp2('#df8c5b', 0.011)` (or linear fog `45`–`105` units) so distant chunk boundaries dissolve smoothly into warm sunset haze without popping.
  - Lighting:
    - `HemisphereLight('#ffc68a', '#4a355d', 1.15)` for warm sunlit tops and cool violet shadows.
    - Low-angle `DirectionalLight('#ffd599', 2.1)` offset from the player at `(+28, +26, -18)` with a `2048×2048` soft shadow map (`PCFSoftShadowMap`) whose shadow camera frustum (`±32 u`) tracks the player's snapped position every frame so shadows stay crisp across the infinite world.
    - Emissive warm accents (no expensive dynamic point lights per prop): glowing streetlamp lanterns (`#ffe194`), temple braziers (`#ff8e3c`), chest trim (`#ffd75e`), and Teleporter energy ring (`#66f0ff` / `#ffd966`).
- **Toon Shading Continuity:**
  - Port `dragon-arena`'s 3-step `DataTexture` toon gradient (`[90, 170, 255]`, `NearestFilter`) in `src/render/materials.ts`. Every character, dragon, building, car, and prop uses shared `MeshToonMaterial` / flat-shaded low-poly materials so Șoșoacă and the dragons belong seamlessly to the Golden Hour world.

### 5.2 Isometric Camera, Controls, and Anti-Occlusion
- **Camera:** `PerspectiveCamera(42, aspect, 0.5, 220)` positioned at `(player.x + 17, 23, player.z + 17)` looking at `(player.x + aimLead.x, 0.8, player.z + aimLead.z)`.
  - Smooth exponential follow (`1 - Math.exp(-9 * dt)`).
  - Subtle cursor aim-lead (up to `2.2 u` toward cursor) so the player sees slightly farther in the direction they aim.
  - Micro screen-shake impulse on Megafon blast, explosions, Boss slam, and player damage.
- **Screen-Aligned Movement:** `WASD` / Arrow keys move relative to the isometric camera view (so `W` moves visually up-screen along `(-1, -1)` normalized, `D` moves right-screen along `(+1, -1)` normalized).
- **Cursor Aiming:** Raycast mouse NDC onto the horizontal aim plane `y = 1.1`. Render a crisp glowing ground reticle at `(aim.x, 0.06, aim.z)` and rotate Șoșoacă's facing yaw smoothly toward the aim point.
- **Anti-Occlusion:**
  - All procedural structures stay compact (`height ≤ 4.2 u`), with roads and plazas generously wide (`≥ 6 u` corridors) for smooth kiting.
  - Structures taller than `2.6 u` (buildings, intact temple columns) register in a fadeable list; a lightweight raycast from camera to player (`camRay`, ported from `dragon-arena/src/player/controls.js`) temporarily fades any blocking building/column to `opacity: 0.32`.

### 5.3 Seeded Procedural Chunk World (`src/game/world/`)
- **Determinism:** Seeded Mulberry32 PRNG (`seededRand`) + deterministic 2D spatial hash `hashChunk(seed, cx, cz)`. The run seed (e.g. a 6-digit integer or alphanumeric string hashed to `uint32`) is editable on the Title screen and shown in the HUD & end screen.
- **Chunk Geometry & Streaming:**
  - Chunk size: **`32 × 32` world units**.
  - Active window: **`5 × 5` chunks** (`cx ∈ [pcx-2, pcx+2]`, `cz ∈ [pcz-2, pcz+2]`).
  - Whenever the player crosses a chunk boundary, newly entered chunks generate synchronously (pure math + shared-geometry meshes, target `< 2 ms` per chunk) and exited chunks are removed from the scene and their lightweight per-chunk group disposed.
  - **Persistence of opened chests:** Track `openedChestIds: Set<string>` keyed by `${cx}:${cz}:${slotIdx}` so leaving and returning to a chunk never duplicates loot.
- **Biome & Landmark Generation Rules:**
  - **`(0, 0)` — Piața de Start (Spawn Plaza):** Paved stone square with low curbs, 4 corner lanterns, zero obstacles within radius `9 u` of `(0, 0)`, and 1 guaranteed starter chest (`cost: 20` gold) at distance `~10 u` so the player immediately sees the RoR2 chest loop.
  - **Teleporter Temple Chunk (1 guaranteed per run):** Placed deterministically from `seed` at chunk offset with `Math.hypot(cx, cz) ∈ [2.2, 3.2]` (roughly `70–100 u` from spawn — a ~10–15 second run through enemy territory). Features a wide open `26 × 26 u` paved stone arena (walkable flat visual ring, no Y-step snagging), 4 outer corner columns with glowing braziers, and the glowing **Teleporter Monolith** at chunk center (`radius = 1.4 u` core collider, `16 u` charge zone ring) so the Mega-Dragon Boss has generous fighting room.
  - **Standard Chunks (seeded distribution):**
    1. **Cartier / Oraș (~38%):** Cross or straight asphalt road strips with crosswalk stripes, 2–3 low stylized buildings (`w/d = 4.5–7.0 u`, `h = 3.0–4.2 u`, warm terracotta/ochre/cream facades with lit golden windows), 2–4 streetlamps, and **2–4 parked low-poly cars** (`2.6 × 1.3 u` AABB colliders, assorted colors, glowing headlights/taillights) positioned along road shoulders as kiting cover.
    2. **Templu / Ruine (~28%):** Warm sandstone paving, 4–6 classical columns (some whole, some broken low stumps), stone altar block, warm fire braziers, and **high chest spawn chance (`65%`, 1–2 chests)**.
    3. **Parc / Esplanadă (~34%):** Sun-warmed olive-gold grass ground, winding stone/dirt paths, 3–5 stylized low-poly trees (`trunk radius 0.5 u`, low foliage crown), park benches, rocks, occasional parked/abandoned car along a path edge, and **`30%` chest chance**.
    - **Co-op chest scaling (`generateChunk(seed, cx, cz, playerCount)`):** For `playerCount >= 2`, Temple and City chunks roll `+Math.floor(playerCount / 2)` additional candidate chest slots deterministically so 2–4 players have abundant loot without depleting the map.
- **Collision Representation (Pure Data & Passability Classes):**
  - Every chunk outputs `ChunkBlueprint`: `{ cx, cz, biome, colliders: Collider[], chests: ChestBlueprint[], props: PropBlueprint[] }`.
  - Colliders are 2D primitives (`{ kind: 'circle', x, z, r, heightClass }` or `{ kind: 'aabb', minX, maxX, minZ, maxZ, heightClass }`) where `heightClass` is `'low'` (cars, broken stumps, benches, boulders) or `'tall'` (buildings, intact columns, Teleporter monolith).
  - Minimum guaranteed passage gap **`≥ 4.2 u`** between any two solid colliders (validated at generation time by rejecting overlapping/too-close placements), ensuring even large Ice Tanks (`r = 1.05`) and Elite Mini-Bosses (`r = 1.25`) navigate cleanly without wedging.
  - Shared `resolveCircleWorld(x, z, radius, nearbyColliders, ignoreLow?: boolean)` pushes player/enemies smoothly out of colliders without corner snagging; **Mega-Dragon Boss** hovers slightly (`y = 0.8 + bob`, physics `r = 1.35`, `ignoreLow = true`) so it flies over low cover (cars, stumps) while colliding only with `'tall'` buildings/monoliths.
  - **Projectiles vs. cover:** Flat player/auto-weapon projectiles collide with all solid colliders (`low` and `tall`, so positioning around cars/buildings matters); enemy **lobbed fireballs** (Dragon de Foc & Mega-Dragon) follow a high parabolic arc to their red ground telegraph ring — clearing `'low'` cover cleanly so players dodge via movement/Dash, while `'tall'` buildings still block Dragon de Foc line-of-sight acquisition.

### 5.4 Player Character & Active Combat Kit
- **Model:** Port `createSosoaca` from `dragon-arena/src/dragons/humanModel.js` (tricolor coat, yellow torus scarf, blue lanyard + white badge, blonde hair, glasses, face mask, Nerf blaster in right hand, animated red-white megaphone in left hand, leg stride & body sway walk animation, hit-flash shake, `AAAAAAAA!` billboard sprite above head during Megafon).
- **Base Stats:**
  - `maxHp = 100`, `hpRegen = 0.6 / s`, `moveSpeed = 9.5 u/s`, `radius = 0.72 u`.
  - `invulnAfterHit = 0.45 s` (prevents instant multi-frame burst deaths when surrounded).
- **3 Active Abilities (RoR2 style):**
  1. **`LMB` — Foc Principal (Blaster):**
     - Hold or click to fire toward cursor.
     - Base: `3.6 shots/s`, `18 dmg`, `34 u/s` speed, `28 u` max range, `pierce = 0`, glowing bright yellow-orange dart projectile with trail.
     - Muzzle recoil + crisp `nerf` synth sound (throttled lightly at high attack speed so audio stays clean).
  2. **`RMB` (or `E`) — Megafonul (`AAAAAAAA!`):**
     - Base cooldown: `6.5 s`.
     - Lifts megaphone to mouth for `0.9 s`, shows pulsing `AAAAAAAA!` sprite, plays `sounds/shout.mp3`, spawns an expanding golden-crimson sonic ring (`radius = 7.5 u`).
     - Deals `45` base damage (scales with player level & stacks), applies heavy radial knockback (`14 u/s` impulse, halved on Tanks, `0.2×` on Boss), and `0.75 s` stun (visual spinning stars / hit flash).
  3. **`Space` or `Shift` — Dash:**
     - Base cooldown: `2.8 s`.
     - Bursts `25 u/s` for `0.20 s` in current movement vector (or toward cursor if standing still), grants `0.28 s` invulnerability frames, leaves golden dust puffs, plays `slide` SFX.

### 5.5 Enemy Roster (Alpha Dragon Hordes + Mega-Dragon Boss)
All enemy visuals are ported from `dragon-arena/src/dragons/dragonModel.js` (`forest`, `sand`, `ice`, `fire`), **refactored for horde performance**:
- All sub-part `BufferGeometry` instances (body, head, snout, wings, tail segments, legs, element crests) and `MeshToonMaterial` instances per element are **created once at module init and shared** across every dragon instance.
- Individual dragon meshes do **not** cast shadow-map shadows (except the Mega-Dragon Boss and Elite Mini-Bosses); instead, every dragon has a lightweight shared dark translucent ground shadow disc (`y = 0.04`) for crisp isometric grounding at near-zero GPU cost.
- Dragons are **pooled** (pre-allocated or recycled on death) up to a hard active cap of **120 live enemies** (if at cap, new waves prefer upgrading/spawning stronger types rather than exceeding cap).
- **4 Standard Archetypes + Boss:**

| Archetype | Element / Look | Base HP | Speed | Contact / Attack Dmg | Scale | Role & Drops |
|---|---|---:|---:|---:|---:|---|
| **Dragon Verde** | `forest` (green) | `32` | `4.6` | `9` | `0.85` | Slow relentless swarmer; spawns in packs of 3–6. Drops `10 XP`, `3 gold`. |
| **Dragon de Nisip** | `sand` (ochre) | `24` | `7.5` | `11` | `0.72` | Fast flanker; closes distance quickly. Drops `14 XP`, `4 gold`. |
| **Dragon de Gheață** | `ice` (cyan) | `135` | `3.3` | `18` | `1.35` | Bulky tank, `50%` knockback resist. Drops `35 XP`, `12 gold`. |
| **Dragon de Foc** | `fire` (red-orange) | `68` | `4.1` | `15` (fireball) | `1.0` | Stops at `11–14 u`, shows a bright red **ground telegraph ring** (`0.75 s`) before lobbing a dodgeable glowing fireball (`speed 15 u/s`, splash `1.8 u`). Drops `25 XP`, `9 gold`. |
| **Mega-Dragonul de Foc (Boss)** | `fire` + golden crown/horns | `1200 × diffScale` | `4.8` | `24` (melee) / `20` (volleys) | `2.4` | Spawned by Teleporter. Alternates 3 telegraphed attacks: (1) 5-fireball fan with ground rings, (2) fiery charge dash with lane telegraph, (3) summons 4 Green/Sand adds. Boss HP bar at top of HUD. |

- **Horde AI & Separation:**
  - Every enemy steers toward the player, slides smoothly around chunk colliders via `resolveCircleWorld`, and applies soft separation force against nearby enemies using a `4 u` spatial hash grid (O(n) per frame, zero O(n²) lag).
  - Enemies spawn off-screen just outside the camera frustum (`26–36 u` from player) on valid non-colliding ground; any non-boss enemy left `> 52 u` behind the player smoothly despawns/relocates ahead so the player is always in the action while exploring chunks.

### 5.6 Difficulty Director, Teleporter & Run Pacing (~4–5 min)
- **Escalating Difficulty Clock (RoR2 style):**
  - Difficulty tier badge advances with elapsed time:
    - `0:00–1:15` — **UȘOR** (Green swarmers; Sand unlocks at `0:40`)
    - `1:15–2:30` — **MEDIU** (Ice tanks unlock at `1:15`, Fire ranged at `1:50`; **Mini-Boss Elite Tank** spawns at `2:00` with guaranteed bonus chest/item drop)
    - `2:30–3:45` — **GREU** (mixed packs, faster spawn budget)
    - `3:45+` — **HAOS** (intense swarms)
  - Enemy HP scales smoothly with elapsed minutes: `hpScale = 1 + 0.22 * minutes + 0.04 * minutes²`.
- **Teleporter Boss Event:**
  - The Teleporter Temple exists from `t = 0` at `~75–100 u` from spawn, tracked by an edge-of-screen directional arrow (`Teleporter · 82m`).
  - Walking within `4 u` shows `[F] Activează Teleporterul (Cheamă Boss-ul)`.
  - Activating spawns **Mega-Dragonul de Foc** (`boom` SFX + dramatic screen shake) and raises a glowing `16 u` radius charge dome around the Teleporter.
  - Standing inside the dome charges it `0% → 100%` over `45 s` (pauses if you step outside to kite, never decays).
  - **Victory:** Both conditions met — Mega-Dragon defeated **AND** Teleporter `100%` charged.
  - **Defeat:** Player HP reaches `0`.
  - Both end screens display: outcome headline, run duration, difficulty reached, dragons defeated, level reached, collected item stacks, run seed, and two buttons: **Partidă nouă** (fresh seed) and **Reîncearcă același seed**.

### 5.7 Progression: XP Level-Ups, World Chests & 10 Stackable Items
- **XP Crystals & Level-Up:**
  - Slain enemies drop glowing turquoise/gold XP crystals (merged/capped cleanly if many lie on ground). Within pickup magnet radius (`base 4.5 u`), crystals accelerate into Șoșoacă.
  - Level curve: `xpNeeded(level) = Math.round(45 + (level - 1) * 30 + (level - 1)² * 7)` (fast first level-up around `15–20 s`).
  - Leveling up **pauses the simulation**, plays `powerup` SFX, and displays a **3-card choice overlay** (`1`, `2`, `3` hotkeys or click) drawing 3 distinct items from the 10-item pool.
- **World Chests (RoR2 style):**
  - Spawned in chunks (1 guaranteed near Spawn Plaza, `65%` in Temples, `30%` in City/Parks, scaled gently with `playerCount`).
  - Glowing golden chest with floating price badge calculated **per player** (`cost(player) = 25 + 15 * player.chestsOpened`), so teammates in Co-op never inflate each other's chest prices.
  - Approach within `3.5 u` and press `F` (when `player.gold >= cost(player)`) to pop the lid open (`score` SFX, particle burst), granting 1 random item from the 10-item pool to the opener with a crisp bottom-center toast banner (`+1 Amendament Multiplu (×2)`).
  - The `2:00` Elite Mini-Boss drops a **free bonus item for every active player** (`+1` random item per player, with toast).
- **The 10 Stackable Items (7 RoR2 Passives + 3 VS Auto-Weapons):**

| ID | Romanian Name | Category | Per-Stack Effect (Hyperbolic / Linear Safe Scaling) |
|---|---|---|---|
| `cadenta` | **Cafea de Parlament** | Passive | `+22%` primary fire rate (`rate = base * (1 + 0.22 * n)`) |
| `multishot` | **Amendament Multiplu** | Passive | `+1` extra projectile per shot in a symmetric fan (`6°` spacing, capped at `36°` total arc) |
| `pierce` | **Dosar cu Șină** | Passive | `+1` enemy pierce per projectile & `+15%` primary damage |
| `explosive` | **Moțiune Explozivă** | Passive | Primary hits trigger AoE explosion (`(0.35 + 0.15*(n-1))` of shot damage in `2.4 + 0.45*(n-1)` u radius) |
| `viteza` | **Girofar Turbo** | Passive | `+12%` move speed (capped at `+85%`) & `-12%` dash cooldown (floor `0.9 s`) |
| `megafon` | **Amplificator de Mitig** | Passive | `+22%` Megafon radius & damage, `-12%` Megafon cooldown (floor `2.2 s`) |
| `vitalitate` | **Imunitate Parlamentară** | Passive | `+25` max HP (and immediate `+25` heal), `+1.0 HP/s` regen, `+25%` XP magnet radius |
| `bancomat` | **Bancomatul lui ECinstit** | Auto-weapon | Fires `1 + Math.floor((n-1)/2)` homing golden coins every `max(0.55, 1.8 - 0.22*(n-1)) s` at nearest enemies (`22 + 8*(n-1)` dmg, `coin` SFX) |
| `tornada` | **Tornada de Nisip** | Auto-weapon | Maintains `min(4, n)` swirling sand vortices orbiting/sweeping at `5.5–7.5 u` around Șoșoacă, dealing `14 + 6*(n-1)` dmg every `0.4 s` + light knockback |
| `fluturi` | **Fluturii Haosului** | Auto-weapon | Every `max(1.4, 3.2 - 0.3*(n-1)) s` releases `2 + n` glowing homing butterflies seeking enemies (`26 + 8*(n-1)` dmg each) |

### 5.8 HUD, Screens, and Audio
- **Fonts:** Self-hosted `Luckiest Guy` (titles, level-up header, difficulty badge, `AAAAAAAA!`) and `Fredoka` (UI numbers, item descriptions, buttons), copied from `dragon-arena/fonts/`.
- **Screens:**
  1. **Title Overlay** over live orbiting Golden Hour 3D preview of Șoșoacă in the Spawn Plaza: game logo **POLITICIANS HEAVEN**, subtitle, Seed input (with shuffle button), concise controls legend (`WASD` · `Mouse + LMB` · `RMB Megafon` · `Space Dash` · `F Interacțiune`), and big **JOACĂ** CTA.
  2. **In-Game HUD:**
     - Top-left: Difficulty timer badge (`01:42 · MEDIU`), Level + XP bar, Gold (`💰`), Kills (`☠`).
     - Top-center: Boss HP bar + Teleporter charge bar (shown during Teleporter event).
     - Top-right: Seed pill, Sound toggle (`M`), Pause (`Esc`).
     - Screen-edge floating compass arrow pointing toward Teleporter with live distance (`84m`).
     - Contextual interaction prompt pill above bottom bar (`[F] Deschide cufăr — 25 aur` or `[F] Activează Teleporterul`).
     - Bottom-center: HP bar, 3 ability slots with live radial/fill cooldowns (`LMB`, `RMB`, `Space`), and compact horizontal item-stack bar with tooltips on hover.
  3. **Level-Up Modal:** Pauses simulation, shows 3 crisp cards with icon/color badge, item name, current stack count, and clear 1-line Romanian effect; selectable via click or keys `1` / `2` / `3`.
  4. **Pause & End-of-Run Modals:** Resume / Restart / New Seed / Retry Same Seed + full run summary.
- **Audio:** Port Web Audio synthesizer from `dragon-arena/src/audio.js` (`nerf`, `hitConfirm`, `boom`, `coin`, `tornado`, `powerup`, `heal`, `score`, `slide`, `win`, `fire`, `puff`) + load `public/sounds/shout.mp3` for the Megafon (with automatic synth fallback if sample unavailable).

### 5.9 Co-op Rules & Multi-Player Simulation Contract (Built in Stage 1, Networked in Stage 2)
To make Stage 2 (1–4 player Co-op over Node + Socket.IO) drop straight onto Stage 1 without refactoring:
- **Multi-player state from Day 1:** `RunState` stores `players: Record<string, PlayerState>` (never a singleton `player`) with pure `addPlayer` / `removePlayer` helpers (Stage 2 locks rooms at run start — no mid-run joins — and cleanly removes disconnected players while recalculating scaling & defeat checks). Each `PlayerState` carries `id`, `name`, `slot` (`0..3`), `accentColor` (distinct ground ring & nameplate tint: gold, cyan, coral, mint), `x`, `z`, `yaw`, `hp`, `maxHp`, `status` (`'alive' | 'downed'`), `reviveProgress` (`0..3.0 s`), `gold`, `chestsOpened`, `items: Record<ItemId, number>`, `pendingLevelUps: [ItemId, ItemId, ItemId][]`, cooldowns, `lastInputSeq`, and dash/invuln timers.
- **Step signature & serializable events:** `stepSimulation(state, inputsByPlayer: Record<string, PlayerInput>, dt): SimEvent[]` where `PlayerInput` includes `seq: number` (enabling Stage 2 client-side prediction & reconciliation with zero signature change). Simulation never touches Three.js or Web Audio; it returns plain serializable events (`sfx`, `vfx`, `damageNumber`, `toast`, `chestOpened`, `bossSpawned`) that local render consumes directly in Stage 1 and the server broadcasts in Stage 2.
- **Shared XP + No Last-Hit Fighting:** Team XP bar (`state.teamXp`, `state.teamLevel`) advances when any player picks up XP crystals; leveling up pushes a 3-card roll onto **every** player's `pendingLevelUps` queue. Every enemy kill grants its full gold bounty to **every** alive player (classic *RoR2* fairness); chests scale per-player (`25 + 15 * player.chestsOpened`) and award the opener.
- **Level-up & Pause behavior:** Controlled by `state.config.pauseOnLevelUp`: `true` in Solo (freezes simulation until card picked; `Esc` pauses simulation), `false` in Co-op (simulation keeps running, `pendingLevelUps[0]` shows as a non-blocking compact bottom card strip selectable with `1`/`2`/`3`, and `Esc` opens a local menu overlay without pausing the server).
- **Downed & Revive:** When `playerCount > 1`, hitting `0 HP` sets `status = 'downed'` (player cannot move/shoot, emits a visible beacon). An alive teammate standing within `3.0 u` fills `reviveProgress` over `3.0 s`, reviving them at `50%` HP with `2.0 s` invulnerability. Defeat triggers when all players are `downed` (in Solo `playerCount === 1`, `0 HP` ends the run immediately).
- **1–4 Player Scaling, Chunks & Teleporter:**
  - Enemy HP multiplier: `1 + 0.45 * (playerCount - 1)`
  - Spawn rate multiplier: `1 + 0.35 * (playerCount - 1)` (hard cap remains `120` active enemies; spawns distribute round-robin across `alive` players at `26–36 u` from the chosen player, and non-boss despawn checks distance `> 52 u` from the **nearest** active player so split teammates never starve each other).
  - Active simulation chunk set: union of `5×5` chunk windows around **all** players (both `alive` and `downed`, so a downed teammate's chunk stays simulated until revived); each client renders the `5×5` window around its local camera target.
  - Enemy AI steers toward the nearest `alive` player; **Teleporter activation** by any alive player (`F`) spawns the Mega-Dragon Boss and **gently warps any teammate farther than `22 u` from the Teleporter to the dome edge** (with `1.5 s` invulnerability + toast) so the team fights the Boss together; dome charges whenever any `alive` player stands inside (`+15%` speed per extra player inside).

### 5.10 Code Architecture & Testing Boundary
```
politicians-heaven/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   ├── fonts/          # fredoka + luckiest-guy woff2 (copied from dragon-arena)
│   └── sounds/         # shout.mp3 (copied from dragon-arena)
├── src/
│   ├── main.ts         # Bootstrap, fixed-timestep loop, wiring render + hud + audio
│   ├── style.css       # Golden Hour arcade HUD & modal styling
│   ├── game/           # PURE deterministic simulation (ZERO Three.js / DOM imports! Reused by Stage 2 server/)
│   │   ├── prng.ts           # Mulberry32 + chunk spatial hashing + seed normalization
│   │   ├── types.ts          # Shared interfaces (RunState, PlayerState, PlayerInput, SimEvent, ChunkBlueprint, ItemId)
│   │   ├── items.ts          # 10-item catalog + stackable stat computation + 3-card roller
│   │   ├── collision.ts      # Circle vs circle/AABB pushOut, segment hit, spatial hash grid
│   │   ├── worldGen.ts       # Deterministic 32x32 chunk blueprints (Plaza, Teleporter, City, Temple, Park)
│   │   ├── director.ts       # Difficulty tiers, 1-4 player scaling, spawn budgets, archetypes, Teleporter/Boss phases
│   │   ├── simulation.ts     # Pure stepSimulation(state, inputsByPlayer, dt) -> SimEvent[]
│   │   └── *.test.ts         # Comprehensive Vitest suite covering all pure modules (including multi-player & revive tests!)
│   └── render/         # Three.js presentation, procedural models, VFX, HUD & Audio
│       ├── materials.ts      # Shared toon gradient texture + reusable Golden Hour palette materials
│       ├── sosoacaModel.ts   # Ported createSosoaca + accent ring/tint + walk/megaphone animations + AAAAAAAA! sprite
│       ├── dragonModel.ts    # Ported createDragonModel refactored with shared geometries + Boss variant
│       ├── chunkRenderer.ts  # Builds & disposes Three.js chunk groups from ChunkBlueprint + building/car/temple props
│       ├── scene.ts          # Golden Hour sky dome, lighting, tracking shadow frustum, isometric camera, occlusion fade
│       ├── vfx.ts            # Projectiles, shockwave rings, ground telegraphs, particles, XP/gold pickups, damage popups
│       ├── audio.ts          # Ported Web Audio synth + shout.mp3 loader + mute state
│       └── hud.ts            # Title, HUD, compass arrow, level-up modal/bar, chest prompt, pause & end screens
├── server/             # (Stage 2) Node + Socket.IO authoritative co-op room server reusing src/game/
└── docs/superpowers/specs/2026-12-17-politicians-heaven-design.md
```

**Why this split matters:** Every tricky invariant — chunk determinism, minimum corridor gaps, circle-vs-building pushOut, spatial hash separation, item stack math, difficulty escalation, Teleporter win condition, chest cost scaling, boss attack phases, multi-player scaling, and downed/revive rules — runs headlessly in Vitest in milliseconds and powers Stage 2 co-op with zero rewrites!

---

## 6. Left to the Builder

The builder has full freedom on:
- Exact low-poly geometry dimensions/colors for city houses, cars, temple columns, braziers, trees, and chests (within the height `≤ 4.2 u` and Golden Hour aesthetic constraints).
- Exact particle counts, damage popup font sizes, and HUD CSS polish.
- Fine-tuning spawn rates, XP curves, and knockback impulses during live browser playtesting so the first 2 minutes feel punchy and the Mega-Dragon fight is tense but beatable.
- Optional `localStorage` best-run persistence (time/victories) if desired without adding any backend complexity.
