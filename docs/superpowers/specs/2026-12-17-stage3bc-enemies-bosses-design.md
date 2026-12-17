# Politicians Heaven — Stage 3B+3C Design Spec: Journalists, Winged Handcuffs & Complete Boss Rework

**Date:** 2026-12-17
**Status:** Ready for Plan & Implementation (Delivery Part 2 of 2 — builds on Stage 3A)
**Scope:** Complete removal of all alpha dragon enemies & dragon bosses; 5 Journalist archetypes; rare airborne kamikaze **Cătușe cu Aripi de Înger**; new themed Stage 1 & Stage 2 bosses; and Ion Iliescu Phase 2→1 promotion + brand-new special Phase 2 mechanics (Solo + Authoritative Co-op).

---

## 1. Goals & Invariants

1. **Zero Alpha Dragons Remaining:**
   - Replace every dragon enemy (`forest`, `sand`, `ice`, `fire`, `elite`) and both remaining dragon bosses (`boss`, `iceBoss`) with distinct, readable Romanian satirical rigs and mechanics. Delete `src/render/dragonModel.ts`.
   - Preserve `"bear"` (Territorial Carpathian Bear from Stage 3A) unchanged.
2. **Distinct Enemy Silhouettes & Combat Variety:**
   - Early waves open with Journalists of varied HP, speed, and attacks (melee mic-jab, fast paparazzi flash slow, ranged cameraman spotlight mortar, tanky TV anchor, elite editor-in-chief).
   - Rare **Cătușe cu Aripi de Înger** fly over low obstacles, arm a telegraphed `0.52 s` fuse when close, and explode AoE — rewarding either focus-fire (shattering them for bonus gold before detonation) or well-timed `Shift` dodges.
3. **Escalated Boss Climax (Especially Ion Iliescu):**
   - Stage 1 Boss: **Carul de Reportaj „Breaking News”** (`mediaBoss`).
   - Stage 2 Boss: **Instanța Supremă** (`justiceBoss`).
   - Stage 3 Final Boss: **Ion Iliescu — Nemuritorul** (`iliescu`) — old Phase 2 becomes the new **Phase 1** baseline, and **Phase 2 (`<= 50% HP`)** unleashes brand-new spectacle & difficulty: rotating **Clock-Hand Sweep Beams**, hostile **Temporal Slow Zones**, triple-ring charge shockwaves, and **Winged Handcuff** summons.
4. **Full Solo + Co-op Determinism:**
   - Every new enemy state (`fuseTimer` for handcuffs) and boss mechanic (`SweepBeamState`, `"temporal"` `GroundZoneKind`, new `FireballTelegraph` kinds) runs identically in `src/game/simulation.ts` and syncs compactly over `src/net/protocol.ts` (`PROTOCOL_VERSION = "0.4.0"`).
5. **Romanian Copy Rules:**
   - All user-facing Romanian strings use proper comma-below diacritics (`ș ț Ș Ț ă â î`) and zero legacy cedillas (`ş ţ Ş Ţ`).

---

## 2. Pillar 1 — Enemy Roster Rework (`src/game/types.ts`, `src/game/director.ts`, `src/game/simulation.ts`)

### 2.1 Complete `EnemyKind` Taxonomy

```ts
export type EnemyKind =
  | "reporter"      // replaces forest
  | "paparazzi"     // replaces sand
  | "anchor"        // replaces ice
  | "cameraman"     // replaces fire
  | "editor"        // replaces elite
  | "handcuff"      // NEW rare airborne kamikaze
  | "bear"          // kept from Stage 3A (territorial mountain bear)
  | "mediaBoss"     // replaces boss (Stage 1)
  | "justiceBoss"   // replaces iceBoss (Stage 2)
  | "iliescu";      // upgraded Stage 3 Final Boss
```

### 2.2 Archetype Table (`ENEMY_ARCHETYPES`)

| Kind | Display Name (RO) | Role / Attack | Base HP | Speed | Contact / Attack Dmg | Radius | Scale | XP / Gold | KB Resist | `ignoreLow` |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `reporter` | Reporter de Teren | Pack melee (spawns in pairs), foam-mic jab | 34 | 4.7 | 9 | 0.72 | 0.92 | 10 / 3 | 0 | `false` |
| `paparazzi` | Paparazzi | Fast flanker; periodic **Camera Flash** cone (`<= 7.2 u`, `3.6 s` CD, `8` dmg + `0.8 s` slow `22%`) | 26 | 7.3 | 11 | 0.62 | 0.84 | 14 / 4 | 0 | `false` |
| `anchor` | Moderator TV | Heavy studio bruiser with podium shield, high HP | 145 | 3.3 | 19 | 1.05 | 1.28 | 36 / 12 | 0.50 | `false` |
| `cameraman` | Cameraman TV | Ranged kiter (`8.5–13.5 u`); fires telegraphed `"news"` spotlight orbs (`2.5 s` CD, `16` dmg) | 74 | 4.0 | 16 | 0.85 | 1.02 | 26 / 9 | 0.15 | `false` |
| `editor` | Redactor-Șef | Spawns every `120 s`; heavy tank firing 3-orb `"news"` spread (`3.2 s` CD) | 480 | 4.1 | 23 | 1.25 | 1.60 | 115 / 45 | 0.65 | `false` |
| `handcuff` | Cătușe cu Aripi | Rare flying kamikaze; arms `0.52 s` fuse at `<= 3.1 u`, explodes `3.6 u` AoE (`28` dmg) | 42 | 6.4 | 28 | 0.68 | 1.00 | 28 / 10 | 0.10 | `true` |
| `bear` | Urs Carpatin | Territorial dumpster guard (from Stage 3A) | 185 | 6.2 | 20 | 0.95 | 1.25 | 45 / 22 | 0.55 | `false` |
| `mediaBoss` | Carul de Reportaj „Breaking News” | Stage 1 Boss (armored TV van) | 1250 | 4.8 | 24 | 1.45 | 2.30 | 320 / 125 | 0.80 | `true` |
| `justiceBoss` | Instanța Supremă | Stage 2 Boss (gavel & scales titan) | 1700 | 4.6 | 28 | 1.45 | 2.50 | 380 / 145 | 0.80 | `true` |
| `iliescu` | Ion Iliescu — Nemuritorul | Stage 3 Final Boss (escalated 2 phases) | 2500 | 4.5 | 32 | 1.35 | 2.40 | 650 / 260 | 0.85 | `true` |

### 2.3 Wave Director Schedule (`pickEnemyKind`)

- **Stage 1:**
  - `0–35 s`: `100%` `reporter` (clear thematic opening!)
  - `35–75 s`: `62%` `reporter`, `30%` `paparazzi`, `8%` `handcuff`
  - `75–115 s`: `42%` `reporter`, `26%` `paparazzi`, `22%` `anchor`, `10%` `handcuff`
  - `115 s+`: `30%` `reporter`, `22%` `paparazzi`, `18%` `anchor`, `19%` `cameraman`, `11%` `handcuff`
- **Stage 2+:**
  - `22%` `reporter`, `22%` `paparazzi`, `20%` `anchor`, `24%` `cameraman`, `12%` `handcuff`
- **Elite timer (`nextEliteAtSec = 120`, then `+= 180` matching existing cadence):** spawns `"editor"` at `2:00` and every `3:00` thereafter (replaces `"elite"`).
- **Editor ranged barrage (`editor`):** walks toward target while firing a `3`-orb `"news"` spread (`spread: 0.28 rad`, range `<= 16.5 u`, `cooldown: 3.2 s`, `radius: 1.9`, `damage: Math.round(e.damage * 0.75)`, `telegraphDuration: 0.72 s`, `flightDuration: 0.48 s`) when LOS is clear of `tall` colliders.

### 2.4 Kamikaze Winged Handcuffs Behavior (`handcuff`)

- Export `export const HANDCUFF_FUSE_DURATION = 0.52;` in `src/game/director.ts`.
- Add `fuseTimer: number` (`0` = chasing; `> 0` = counting down to detonation) and `fuseDuration: number` (`HANDCUFF_FUSE_DURATION`) on `EnemyState` (packed onto `NetEnemy` as optional `ft?: number` when `> 0`; `unpackEnemy` always restores `fuseDuration: HANDCUFF_FUSE_DURATION` so Co-op never divides by `0`).
- **Generic contact damage exclusion:** skip `e.kind === "handcuff"` in the generic melee contact damage block (`simulation.ts`) so handcuffs never deal double damage or grant `HIT_INVULN` right before exploding!
- **Chase phase (`fuseTimer === 0`):**
  - Flies directly toward nearest alive player (`ignoreLow = true` — also pass `ENEMY_ARCHETYPES[kind].ignoreLow` in wave `resolveCircleWorld` spawn positioning so handcuffs spawn cleanly above low obstacles, while still respecting `tall` buildings/pines).
  - When `distToPlayer <= 3.1`: sets `fuseTimer = HANDCUFF_FUSE_DURATION`, emits `{ kind: "sfx", sound: "handcuffFuse", x, z }`.
- **Armed fuse phase (`fuseTimer > 0`):**
  - Tick `fuseTimer` **outside** `if (e.stunTimer <= 0)` so stuns cannot freeze an armed fuse! While unstunned, moves at `0.30 * speed` toward target; knockback still pushes it away, creating clutch counterplay with Megafon / Vadim Nokia stun!
  - When `fuseTimer` hits `0`:
    - For every alive player within `3.6 u`: if `p.invulnTimer <= 0`, apply a `1.4 u` radial push via `moveCircleSubstepped` (matching Iliescu's push pattern — `PlayerState` has no `knockVx/Vz`) and deal `e.damage` (already stage-scaled by `spawnEnemy` — do NOT multiply by `dmgMult` twice!) via `damagePlayer`.
    - Emits `{ kind: "shockwave", x, z, radius: 3.6, color: "#ff5c4d" }`, `{ kind: "burst", x, z, color: "#ffd86b", count: 16, scale: 1.3 }`, `{ kind: "sfx", sound: "boom", x, z }`.
    - Sets `e.hp = 0` and splices directly **without** calling `handleEnemyDeath` (avoiding XP/gold/`totalKills`/`scutul_privilegiatilor` heal — players must shoot it down *before* detonation to earn its `28 XP` + `10 Gold`!).

### 2.5 Paparazzi Camera Flash Behavior (`paparazzi`)

- Runs toward nearest alive player at `7.3 u/s`.
- When `distToPlayer <= 7.2` and `e.attackCooldown <= 0`:
  - Checks LOS against `tall` colliders via `segmentHitsCollider`. If clear:
    - Sets `e.attackCooldown = 3.6`.
    - If `target.invulnTimer <= 0`, applies `slow (0.22, 0.8 s)` **before** calling `damagePlayer` (`Math.round(8 * dmgMult)`) so `damagePlayer`'s `HIT_INVULN` does not block the slow!
    - Emits `{ kind: "burst", x: e.x, z: e.z, color: "#ffffff", count: 10, scale: 1.2 }` and `{ kind: "sfx", sound: "flash", x: e.x, z: e.z }`.

---

## 3. Pillar 2 — Complete Boss Rework (`src/game/simulation.ts`, `src/game/director.ts`)

### 3.1 Stage Config (`getStageConfig`)

- `stage % 3 === 1`: `name: "Piața de Aur"`, `bossKind: "mediaBoss"`
- `stage % 3 === 2`: `name: "Gerul Reformei"`, `bossKind: "justiceBoss"`
- `stage % 3 === 0`: `name: "Sanctuarul Etern"`, `bossKind: "iliescu"`

### 3.2 Stage 1 Boss — `mediaBoss` (*Carul de Reportaj „Breaking News”*)

3-pattern cycle (`bossPatternIndex % 3`):
1. **Breaking News Volley (`pattern 0`):** 5-orb fan (`spread: 0.26 rad`) of `"news"` spotlight telegraphs (`radius: 2.2`, `20 * dmgMult`, `telegraph: 0.72 s`, `flight: 0.48 s`).
2. **Transmisiune Directă (`pattern 1`):** `0.65 s` rev telegraph (`shockwave #ff4d2e`) + `0.72 s` high-speed ram (`16.5 u/s`).
3. **Echipă de Teren (`pattern 2`):** summons `4` adds alternating `"reporter"` and `"paparazzi"`.

### 3.3 Stage 2 Boss — `justiceBoss` (*Instanța Supremă*)

3-pattern cycle (`bossPatternIndex % 3`):
1. **Mandate de Arestare (`pattern 0`):** 6-orb fan of `"gavel"` telegraphs (`radius: 2.2`, `19 * dmgMult`, applies `slow: { factor: 0.35, duration: 1.8 }`).
2. **Lovitura de Ciocan (`pattern 1`):** `0.65 s` charge telegraph + `8.5 u` freezing `"gavel"` shockwave burst (`24 * dmgMult`, `slow: 0.35 / 2.0 s`) + high-speed ram.
3. **Cătușe din Cer (`pattern 2`):** summons `2` **`handcuff`** + `2` **`anchor`** adds!

### 3.4 Stage 3 Final Boss — `iliescu` (*Ion Iliescu — Nemuritorul*, Escalated 2 Phases)

#### Phase 1 (`100% → 50% HP`) — Promoted Old Phase 2!
- Tempo baseline matches old Phase 2: `speedMult = 1.18`, `cdMult = 0.78`.
- 3-pattern cycle (`bossPatternIndex % 3`):
  1. **8-Orb Radial Clock Burst:** `8` evenly-spaced `"clock"` orbs (`radius: 2.25`, `22 * dmgMult`) around boss.
  2. **Double-Ring Eternal Charge:** `0.62 s` telegraph + `6.5 u` inner `"clock"` burst (`26 * dmgMult`) → `0.72 s` charge → on charge end, triggers BOTH `6.5 u` (`26 * dmgMult`) AND `10.5 u` (`28 * dmgMult`) `"clock"` bursts!
  3. **Garda Veche Summon:** summons `4` adds alternating `"cameraman"` and `"anchor"`.

#### Phase Transition (`hp <= maxHp * 0.5 && bossPhase === 1`)
- Checked inside `damageEnemy` **above** `if (enemy.hp <= 0)` so high burst damage from `51% → 0%` cannot skip Phase 2! Clamps `enemy.hp = Math.max(1, enemy.hp)`.
- Sets `bossPhase = 2`, `phaseTransitionTimer = 1.2`, `calloutTimer = 2.6`, `bossPatternIndex = 0`, `bossChargeTelegraph = 0`, `bossChargeTimer = 0`, `bossPhaseTimer = 0.8`.
- Emits crimson-gold shockwave (`radius: 12`, `#ff3b30`), burst (`#ffd166`), and `sfx: "iliescu"` + `"boom"`.
- Visual callout: Phase 1 displays `"NU MOR NICIODATĂ!"` (triggered with `calloutTimer = 2.4` on spawn in `activateTeleporter`); Phase 2 switches to `"TIMPUL ESTE AL MEU!"` (updating `iliescuModel.ts` transition progress divisor from `1.6` → `1.2` and cleanly disposing both callout sprite textures).

#### Phase 2 (`50% → 0% HP`) — Brand-New Special & Harder Phase!
- Escalated tempo: `speedMult = 1.32`, `cdMult = 0.66`.
- New **4-pattern cycle (`bossPatternIndex % 4`)**:
  1. **`pattern 0` — „Limbile Ceasului” (Rotating Clock-Hand Sweep Beams):**
     - Spawns `1` `SweepBeamState` anchored to Iliescu's position (`armCount: 2` opposing beams along `dirX = Math.sin(angle), dirZ = Math.cos(angle)` and `angle + Math.PI`, `length: 15.5 u`, `halfWidth: 0.85 u`, `telegraphDuration: 0.75 s`, `activeDuration: 1.85 s`, `angularSpeed: 1.15 rad/s` ≈ `122°` sweep, `damage: Math.round(24 * dmgMult)`, per-player hit ICD `0.45 s`).
     - Sets `e.bossPhaseTimer = 3.1` (exceeding the `2.60 s` total beam duration so no charge or second pattern overlaps the sweep); while a beam owned by Iliescu is active, Iliescu moves at `0.35 * speed` so the pivot stays readable.
     - Immediately removes any beam whose `ownerEnemyId` is dead/missing; clears `state.sweepBeams = []` in `createRunState` and `advanceStage`.
     - During telegraph, dashed crimson-gold laser preview lines warn players; during active sweep, rotating golden-crimson beams deal damage unless players sprint with the sweep or Dodge (`Shift`) through!
  2. **`pattern 1` — „Timp Înghețat” (Hostile Temporal Zones + 10-Orb Spiral):**
     - Drops `2` hostile `"temporal"` `GroundZoneState`s (`radius: 4.6 u`, `duration: 5.5 s`, `tickInterval: 0.65 s`, initial `tickTimer = 0.65 s` arming delay so there is zero unavoidable spawn-frame damage, `damagePerTick: Math.round(8 * dmgMult)`, `slowFactor: 0.40`, `ownerId: "enemy"`). When `alivePlayers.length >= 2`, targets 2 distinct alive players; when `alivePlayers.length === 1`, places zone 1 at `(target.x + dirX * 3.5, target.z + dirZ * 3.5)` and zone 2 at `(target.x - dirZ * 5.0, target.z + dirX * 5.0)` so the two `4.6 u` zones never stack identically!
     - Simultaneously launches a `10`-orb spiral `"clock"` volley (`d = 7..18 u`, `radius: 2.2`, `22 * dmgMult`).
  3. **`pattern 2` — „Șarja Eternă” (Triple-Ring Staggered Charge):**
     - `0.52 s` telegraph + `0.72 s` charge at `16.5 * 1.32 u/s`.
     - On charge completion, emits **3 staggered concentric `"clock"` bursts**: `5.5 u` (`delay: 0.45 s`), `9.5 u` (`delay: 0.72 s`), `13.5 u` (`delay: 1.00 s`) — readable dodgeable ripple!
  4. **`pattern 3` — „Escorta Nemuririi” (Winged Handcuffs + Cameramen):**
     - Summons `3` **`handcuff`** + `2` **`cameraman`** around the boss (`r = 5.0 u`).

---

## 4. Shared Simulation & Protocol Extensions

### 4.1 New `SweepBeamState` & Hostile Ground Zones (`src/game/types.ts`, `src/game/zones.ts`, `src/net/protocol.ts`, `src/net/sync.ts`)

```ts
export type GroundZoneKind = "whiskey" | "holy" | "toxic" | "temporal";

export interface SweepBeamState {
  id: number;
  ownerEnemyId: number;
  x: number;
  z: number;
  angle: number;          // current angle (rad), dir = (sin(angle), cos(angle))
  angularSpeed: number;   // rad/s during active phase
  armCount: 2;
  length: number;
  halfWidth: number;
  damage: number;
  elapsed: number;
  telegraphDuration: number;
  activeDuration: number;
  playerHitCooldowns: Record<string, number>;
}
```

- `RunState` gains `sweepBeams: SweepBeamState[]` (initialized `[]` in `createRunState` and cleared `[]` in `advanceStage`).
- `tickGroundZones` (`src/game/zones.ts`): extend `ZoneHooks` with `damagePlayerTemporal(player, amount)` and `slowPlayer(player, factor, duration)`. Branch `if (z.kind === "temporal")`: targets alive players inside `z.radius` — applies `slowFactor: 0.40` (`0.75 s` refresh) and deals `damagePerTick` respecting `p.invulnTimer > 0` (so Dodge i-frames work) **without** setting full `HIT_INVULN = 0.45 s` (preventing players from face-tanking boss attacks via temporal zone i-frame cycling!).
- `FireballTelegraph.kind`: narrowed cleanly to `"news" | "gavel" | "clock"` (zero dead dragon kinds!).
- `PROTOCOL_VERSION = "0.4.0"`:
  - `NetEnemy`: add optional `ft?: number` (`fuseTimer` when `> 0`; `unpackEnemy` always populates `fuseDuration: HANDCUFF_FUSE_DURATION`).
  - `NetSweepBeam`: `{ id, x, z, a, w, l, hw, e, td, ad }` (includes `w: angularSpeed`!) packed in `NetSnapshot.sweepBeams`, unpacked in `UnpackedSnapshotEntities`, applied in `applySnapshot`, and smoothly advanced (`elapsed += dt`, `angle += angularSpeed * dt` during active phase) inside `stepCoopInterpolation` (`src/net/sync.ts`) so Co-op clients render silky 60 Hz beam sweeps!
  - `NetFireball.k`: `"news" | "gavel" | "clock"`.
  - `SoundName`: add `"handcuffFuse"` and `"flash"` (and add both to `DISTANT_CULL_SOUNDS` in `src/main.ts`).
- **Stale Dragon Copy & Branch Cleanup:**
  - Replace all remaining `"dragon"` copy in `src/game/items.ts` (`plic`, `bancomat`, `microfon`, `coruptia`), `src/render/hud.ts` (boss bar default placeholder), and `src/game/simulation.ts` (elite spawn/kill toasts).
  - Update every hardcoded old `EnemyKind` branch in `src/game/simulation.ts` (`attackCooldown`, death burst colors, elite bonus/stun-cap/despawn, teleporter toast accent, fireball impact colors/SFX, `packSize` `"reporter"`, and wave spawn `resolveCircleWorld` `ignoreLow`).

---

## 5. Pillar 3 — 3D Rigs & VFX (`src/render/`)

1. **`src/render/journalistModels.ts` (replaces `dragonModel.ts`):**
   - Modular low-poly toon figurine builder for all 5 journalist classes (`reporter`, `paparazzi`, `anchor`, `cameraman`, `editor`), reusing `SHARED_GEO` / `SHARED_MAT` so hundreds of enemies allocate zero GPU buffers:
     - `reporter`: trench coat (`#c9ad82`), red press lanyard badge, outstretched arm holding black mic with bright press cube (`#e63946`).
     - `paparazzi`: dark charcoal hoodie (`#2b2d42`), cap, chunky DSLR camera + glowing white flash ring.
     - `anchor`: broad navy suit (`#1d3557`), golden tie, carrying a mini studio desk/podium shield with glowing `LIVE` red bar.
     - `cameraman`: vest (`#3d405b`), shoulder-mounted ENG broadcast camera with lens barrel & blinking red REC dot.
     - `editor`: towering burgundy/gold blazer (`#6d1a36`), dual boom mics, spinning golden press crown ring.
2. **`src/render/handcuffModel.ts`:**
   - Twin metallic steel torus rings (`#c4ced9`) linked by short dark chain links, flanked by two articulated feathered white-gold angel wings (`#fff7e0`) that flap rapidly (`sin(elapsed * 14)`), topped by a glowing golden halo.
   - When `e.fuseTimer > 0`: rapid red-gold strobe pulse + expanding `3.6 u` ground warning ring right under the cuffs so detonation radius is unmistakable!
3. **`src/render/bossModels.ts`:**
   - `mediaBoss`: armored TV broadcast van (`#22304a` body + `#e63946` Breaking News stripes, glowing amber headlights, spinning parabolic roof satellite dish, flashing red/blue roof beacons).
   - `justiceBoss`: towering dark-marble & gold Judge Titan (floating dark robe body, golden blindfolded helm, balanced golden scales shoulder arms, colossal glowing cyan-gold gavel that slams during charges).
4. **`src/render/iliescuModel.ts` (update):**
   - Add Phase 2 dynamic callout swap (`"NU MOR NICIODATĂ!"` in Phase 1 → `"TIMPUL ESTE AL MEU!"` in Phase 2), faster rotating clockwork floor ring, and pulsing crimson-gold aura in Phase 2.
5. **`src/render/vfx.ts` (update):**
   - Render `"news"` (warm studio-gold/red orbs), `"gavel"` (icy-blue judicial shock rings), and `"clock"` telegraphs.
   - Render `"temporal"` ground zones (pulsing crimson-gold clock disc + rotating outer ring).
   - Render `SweepBeamState` (thin pulsing telegraph lines during `elapsed < telegraphDuration`, blazing crimson-gold laser beams during active sweep).
6. **`src/render/audio.ts` (update):**
   - Add synth SFX for `"handcuffFuse"` (rising metallic alarm beep) and `"flash"` (crisp camera shutter + capacitor pop).
7. **Delete `src/render/dragonModel.ts`** and remove every stale dragon reference across `src/`.

---

## 6. Verification Plan (Part 2)

- **Unit Tests (Vitest):**
  - `src/game/director.test.ts`: zero dragon kinds exist; `0–35 s` spawns `reporter`; `handcuff` appears after `35 s`; Stage 1/2/3 bosses map to `mediaBoss` / `justiceBoss` / `iliescu`.
  - `src/game/simulation.test.ts`:
    - `paparazzi` camera flash applies slow & respects `tall` collider LOS.
    - `cameraman` fires `"news"` ranged orbs; `editor` fires 3-orb spreads.
    - `handcuff` ignores low obstacles, arms `0.52 s` fuse within `3.1 u`, deals `3.6 u` AoE explosion & self-destructs with 0 XP/gold when fuse expires, OR grants XP/gold with no explosion if killed before fuse expires.
    - `mediaBoss` & `justiceBoss` execute all 3 patterns (`justiceBoss` summons `handcuff` + `anchor`).
    - `iliescu` starts Phase 1 with 8-orb bursts & double-ring charge, transitions cleanly at `<= 50% HP` into Phase 2, and executes all 4 Phase 2 patterns (including `SweepBeamState` damage + per-player ICD, `"temporal"` hostile zone slow/DPS, triple-ring staggered bursts, and `handcuff` summons).
  - `src/net/protocol.test.ts`: `NetEnemy.ft`, `NetSnapshot.sweepBeams`, `GroundZoneKind = "temporal"`, and `PROTOCOL_VERSION === "0.4.0"` round-trip cleanly.
  - `src/copy.test.ts`: zero cedillas, zero leftover `"Dragon"` strings in active UI/director copy.
- **Browser Visual Verification & Live Deploy:**
  - Verify all 5 Journalist rigs, Winged Handcuffs fuse ring & explosion, Stage 1/2/3 bosses, and Iliescu Phase 2 rotating clock-hand beams in Solo + 2-tab Co-op, then deploy client (`cumsevoteaza`) + server (`BC250`)!
