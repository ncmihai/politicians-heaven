# Politicians Heaven (Stage 1.5 — Roster, Leveled Builds & 3-Stage Boss Loop) — Design Specification

**Date:** 2026-12-17
**Status:** Ready for owner approval (builder-check passed)
**Repository:** `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven`
**Builds on:** [2026-12-17-politicians-heaven-design.md](./2026-12-17-politicians-heaven-design.md) (Stage 1 Alpha v0.1, completed and playable Solo on a co-op-ready deterministic core, with dual Izometric / 3rd-Person camera, Auto-Foc, Dodge Roll with i-frames, Esc pause, threat edge-bleed, and 16 items).

---

## 1. Intent and Why

Before networking 1–4 player Co-op in Stage 2, **Stage 1.5** upgrades **Politicians Heaven** into a high-replayability roguelike with a full 4-character squad, distinct build identities, and a memorable multi-boss run arc:

1. **4 Distinct Playable Characters (Co-op squad ready):** Expand beyond Șoșoacă by adding **Vadim Tudor**, **Traian Băsescu**, and **Gigi Becali** — each modeled as a stylized low-poly 3D toon figurine inspired by the owner's 3 reference photos, with a unique combat role, primary weapon (`LMB`/Auto-Foc), active special (`RMB`/`E`), floating comic callout, and drop-in `.mp3` voice slot (with automatic distinct Web Audio synth fallback).
2. **Build Direction via Leveled Items & Duo Synergies (*20 Minutes Till Dawn* + *Hades*):** Replace the current flat, infinite-stack 16-item pool with capped slots (`4` weapons + `4` passives), `Lv 1–5` progression featuring milestone spikes at `Lv 3` and `Lv 5`, weighted rolls favoring owned items, and **6 rare Duo Synergies** unlocked when two paired items both reach `Lv ≥ 2` (led by **Corupția + Plicul cu Șpagă → Mită Sistemică**).
3. **3-Stage Boss Loop (*Risk of Rain 2* pacing + 3 big bosses):** Extend the single-stage Teleporter run into a 3-stage cycle with escalating visual themes and 3 distinct Teleporter bosses — **Mega-Dragonul de Foc** (Stage 1), **Mega-Dragonul de Gheață** (Stage 2), and **Ion Iliescu — Nemuritorul** (Stage 3, two-phase final boss) — followed by **Victory** and an optional **Infinite Loop (Stage 4+)**.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Immediate squad variety:** Title screen provides a 4-card character selector with live orbiting 3D preview; swapping characters switches the model, base stats, primary projectile, `RMB`/`E` special, HUD slot icons/labels, callout text, and audio slot.
2. **Meaningful build decisions:** Players commit to up to `4` weapons + `4` passives (`Lv 1–5` each), see exact next-level gains + `Lv 3`/`Lv 5` milestone callouts on upgrade cards, and pursue 6 mechanic-changing **Duo Synergies** (without ever overflowing slots via chests, Mini-Boss drops, or stacked level-ups).
3. **Satisfying 3-boss arc:** Players still control run pace via the Teleporter (rush ~8–10 min for all 3 stages or farm 15–20+ min), transition smoothly across 3 visually distinct stage themes while preserving their full build, earn a stage-clear bonus upgrade, fight **Ion Iliescu** across 2 phases on Stage 3, and optionally loop endlessly (`Stage 4+`).
4. **Zero regression to Stage 2 Co-op readiness:** All new state (`characterId`, `synergies`, `groundZones`, `stage`, `baseSeed`, `nextEliteAtSec`, `bossPhase`, `slowTimer`) lives cleanly inside pure, serializable `RunState` in `src/game/` (zero Three.js or DOM imports).

### Non-Goals
- **Networking / Co-op lobby:** Remains in Stage 2 (this spec only ensures support heals, `characterId`, `groundZones`, `pendingLevelUps`, and `advanceStage` stay 100% multi-player-safe).
- **Fixed 20:00 countdown mode:** Not added in Stage 1.5; the 3-stage RoR2 Teleporter loop is the sole run mode for now (a separate 20:00 survival mode can follow later).
- **Full branching left/right skill trees per item (80+ nodes):** Replaced with compact `Lv 1–5` curves + `Lv 3`/`Lv 5` milestones + 6 Duo Synergies.
- **Replacing the 4 standard dragon swarmer enemies:** Only the Stage 2 & Stage 3 *bosses* change; standard enemies remain the 4 dragon archetypes + Elite Mini-Bosses.
- **Scraping/downloading copyrighted third-party voice clips:** No YouTube/TV ripping. The game ships drop-in `/sounds/*.mp3` slots with automatic distinct Web Audio synth fallbacks; the owner drops optional `.mp3` files into `public/sounds/`.

### Anti-Goals
- **Slot/level cap bypass:** Chests, Mini-Boss bonuses, or rapid multi-level-ups must never grant a 5th weapon, 5th passive, `Lv 6` item, or duplicate Duo Synergy.
- **Soft-lock on maxed builds:** Deep in Stage 3 / Loop 4+, leveling up or opening a chest when all `4+4` slots are `Lv 5` and all eligible Duos are owned must always produce a valid reward (*Fond de Rezervă*) and never leave `state.phase === "levelup"` stuck.
- **Stage 3 boss premature Victory:** Ion Iliescu hitting `0 HP` in Phase 1 must trigger Phase 2 revival, **not** `bossDefeated = true` or `phase = "victory"`.
- **Cigarette branding or GPU leaks:** No commercial cigarette trademark/packaging (`KENT`) on the Ion Iliescu model. Switching characters on Title screen or advancing stages must dispose per-rig geometries/textures cleanly and cap `groundZones` to prevent FPS drops.
- **404 console spam or broken audio:** Optional drop-in `.mp3` files not yet present in `public/sounds/` must never be `fetch()`ed at runtime (eliminating browser `404` console errors completely). A tiny Vite virtual manifest (`virtual:sound-manifest` in `vite.config.ts`) scans `public/sounds/*.mp3` at dev/build time so `SoundEngine` only fetches existing files and falls back straight to synth for the rest (adding a `.mp3` in dev reloads automatically; production `dist/` picks up new files on rebuild).

---

## 3. Constraints

- **Stack:** Vite 6, TypeScript (strict), Three.js `0.160.0`, Vitest — no new runtime dependencies.
- **Pure simulation boundary:** `src/game/` remains strictly free of Three.js, DOM, and Web Audio imports.
- **Language & diacritics:** All Romanian UI copy uses comma-below diacritics (`ș`, `ț`, `Ș`, `Ț`, `ă`, `â`, `î`), verified by `src/copy.test.ts`.
- **Self-contained assets:** Zero external CDN fetches. Existing `public/sounds/shout.mp3` and `public/fonts/*.woff2` stay untouched.
- **Verification gates:** `npm run typecheck`, `npm test`, and `npm run build` must all pass with exit code `0`, plus live browser verification (character selector, level-up `Lv` + slot counts, no console/WebGL errors).

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **A. Modular, delivered in full *(Selected)*** | Add clean pure data/logic modules (`src/game/characters.ts`, `src/game/synergies.ts`), unified `groundZones` & `stage` progression in `simulation.ts`, and `src/render/characterModels.ts` + `src/render/iliescuModel.ts` with a shared `CharacterRig` animation loop. Ship all 3 pillars together in Stage 1.5. | Touches/adds ~12 files, but keeps `simulation.ts` readable, thoroughly unit-tested, and directly ready for Stage 2 Co-op with zero refactoring. |
| **B. Minimal-file inline expansion** | Append character tables into `items.ts`, branch with `if/else` in `simulation.ts`, and stuff all 4 character models + Iliescu into `sosoacaModel.ts`. | Fewer new files, but bloats `simulation.ts` (already 1,550+ lines) and `sosoacaModel.ts`, making future characters and Stage 2 Co-op painful to maintain. |
| **C. Same modular architecture split into `1.5a` + `1.5b`** | Ship characters + leveled items/Duos first (`1.5a`), pause for playtest, then ship 3-stage loop + Iliescu (`1.5b`). | Earlier hands-on feedback on item balance, at the cost of an extra planning/review cycle. |

**Owner decision:** **Approach A** (modular, delivered in full).

---

## 5. Detailed Design

### 5.1 Playable Characters (`src/game/characters.ts`)

Add `export type CharacterId = "sosoaca" | "vadim" | "basescu" | "becali";` and `characterId: CharacterId` on `PlayerState`.
- `createRunState(rawSeed, initialPlayers, config)` accepts `{ id: string; name: string; characterId?: CharacterId }[]` (defaults to `"sosoaca"`).
- `addPlayer(state, id, name, characterId: CharacterId = "sosoaca")`.

| ID | Name | Role | Base Stats | Primary Weapon (`LMB` / Auto) | Special (`RMB` / `E`) | Callout & `.mp3` Slot |
|---|---|---|---|---|---|---|
| `sosoaca` | **Șoșoacă** | `Tank · Support` | `130 HP`, `9.0 spd`, `0.88×` dmg taken, `1.0×` gold, `1.1×` magnet | **Botniță de Câine** *(owner-approved default over masks)* — spinning leather muzzle (`3.0/s`, `17 dmg`, `28 u/s`, range `24 u`, `knockback: 4.5`) | **Megafonul** (`6.5 s` CD, radius `7.8 u`) — `360°` sonic wave (`44 dmg`, `knockback: 14`, `stun: 0.85 s`) + **heals `+14 HP`** to self and alive teammates inside radius | `AAAAAAAA!` (`/sounds/shout.mp3` — bundled) |
| `becali` | **Gigi Becali** | `Holy · Paladin` | `115 HP`, `9.3 spd`, `0.95×` dmg taken, `1.2×` gold, `1.0×` magnet | **Cruciulițe Sfințite** — glowing golden cross bolts (`3.2/s`, `19 dmg`, `31 u/s`, range `26 u`, mini Holy splash `radius: 1.8 u`, `0.45×` dmg on impact) | **Băi Hahalelor!** (`7.5 s` CD, radius `6.2 u`) — instant golden shockwave (`32 dmg`, `knockback: 9`), **`+16 HP`** instant heal to self & teammates inside radius, pulls all XP drops within `16 u`, and spawns a **`"holy"` ground zone** (`6.2 u`, `4.0 s`) | `BĂI HAHALELOR!` (`/sounds/becali.mp3` drop-in) |
| `vadim` | **Vadim Tudor** | `Bruiser · Control` | `120 HP`, `9.2 spd`, `0.95×` dmg taken, `1.0×` gold, `1.0×` magnet | **Nokia 1330 Negru** — tumbling indestructible black brick phone (`2.6/s`, `25 dmg`, `29 u/s`, range `25 u`, `knockback: 6.5`, `stun: 0.2 s` on hit) | **Tirada de Studio** (`6.8 s` CD, range `11.5 u`, `76°` forward cone toward `aim`) — heavy red-gold blast (`68 dmg`, `knockback: 13`, `stun: 0.9 s`) | `MEDICAMENTEEE!` (`/sounds/vadim.mp3` drop-in) |
| `basescu` | **Traian Băsescu** | `Sniper · Burst` | `90 HP`, `10.0 spd`, `1.0×` dmg taken, `1.0×` gold, `1.0×` magnet, `+15%` primary dmg | **Pahare de Whiskey** — fast crystal glass projectile (`2.5/s`, `30 dmg`, `42 u/s`, range `34 u`, **`+1` base pierce**) | **Două Cuburi!** (`7.2 s` CD) — lobs a giant whiskey mortar toward `aim` (clamped `3–18 u`, `0.52 s` flight) bursting for `58 dmg` (`radius: 4.4 u`) and spawning a **`"whiskey"` ground zone** (`4.4 u`, `4.2 s`) | `DOUĂ CUBURI!` (`/sounds/basescu.mp3` drop-in) |

**Notes:**
- Passive `megafon` (*Amplificator de Miting*) now scales **any** character's Special (`RMB`/`E`): radius/range, damage, and cooldown (`floor = 0.35 × baseCooldown`).
- All 4 primary weapons scale cleanly with `cadenta`, `multishot`, `pierce`, and `explosive` (Becali's mini Holy splash stacks cleanly with `explosive` by taking `Math.max` radius and adding bonus ratio).
- **Primary stun anti-stunlock rule *(our call)*:** Bosses (`isBossKind`) are **immune** to primary-weapon stun (`Nokia 1330`), elites take half (`0.1 s`), and `EnemyState.primaryStunCooldown` (`0.9 s` per enemy) prevents permanent stunlocking at `cadenta` Lv 5. Active Specials (`Megafonul`, `Tirada de Studio`) still stun regulars for their full duration and bosses for `0.25 s`.
- `PlayerInput.megaphone` and `megaphoneCooldown`/`megaphoneAnimTimer` retain their field names in `types.ts` for zero unnecessary churn in existing callers/tests; they represent the active character's Special (`RMB`/`E`).

### 5.2 Stylized 3D Character Models (`src/render/characterModels.ts`)

Rename/generalize `SosoacaRig` → `CharacterRig` (keeping `sosoacaModel.ts` as the Șoșoacă builder & re-exporting shared primitive helpers or moving `updateCharacterRig` / `disposeCharacterRig` into `characterModels.ts`). The written descriptions below were extracted directly from the owner's 3 uploaded reference photos and are **authoritative** for implementation (no external image files are bundled in the repo):
- **Șoșoacă:** Unchanged silhouette (tricolor coat, yellow torus scarf, blue lanyard + badge, blonde hair, glasses, muzzle, megaphone in left hand, `AAAAAAAA!` sprite), swapping the right-hand Nerf blaster for a small held **leather muzzle** prop (or keeping her compact blaster-sling — builder call: hold a spare muzzle on the right hand to match the new primary weapon!).
- **Vadim Tudor** *(from reference photo 1)*: Sturdy black tailored suit torso with tiny gold lapel pin, crisp white dress shirt V-insert, white-and-blue diagonal striped tie, sleek wide wrap-around black sunglasses across the face, swept-back salt-and-pepper grey hair, black **Nokia 1330** brick phone (tiny glowing cyan-green screen + keypad) in right hand, retro broadcast microphone/dossier in left hand (raised during Special), `MEDICAMENTEEE!` sprite.
- **Traian Băsescu** *(from reference photo 2)*: Crisp white short-sleeve sea-captain uniform shirt with two chest pockets, small gold chest pin, black epaulettes with 4 gold bars on both shoulders, tanned skin, dark navy trousers, white peaked captain's cap with black band, gold anchor emblem & gold-braided visor, short grey hair under cap, **crystal whiskey glass** (amber fill + 2 pale-blue ice cubes) in right hand and a raised larger decanter/glass in left hand during Special, `DOUĂ CUBURI!` sprite.
- **Gigi Becali** *(from reference photo 3)*: All-black coat/sweatshirt with a bold **gold stitched geometric cross** on the chest (simplified `IC XC / NI KA` style — crisp emissive-gold bars, no unreadable tiny text), dark trousers, knitted black beanie cap, oversized square dark sunglasses with thick gold top brow-bar, short grey-white beard/stubble, glowing **gold cross** held in right hand, open raised left hand/aura prop during Special, `BĂI HAHALELOR!` sprite.
- **`main.ts` sync:** Store `characterId` on each spawned rig (or key `playerRigs` by `pid` and rebuild+dispose if `rig.characterId !== p.characterId`). `disposeCharacterRig` disposes all non-`SHARED_GEO` geometries, non-shared per-rig materials (only `accentRing` + `shoutMark` sprite texture/material; share toon materials via `toon()` cache!).
- **Primary projectile visuals (`src/render/vfx.ts`):** Extend `ProjectileKind` with `"muzzle" | "nokia" | "whiskey" | "cross"` (keeping `"nerf"` optional or mapped if any test emits it — better: replace primary spawn with the character's `ProjectileKind` and render distinct low-poly spinning meshes using `SHARED_GEO` + module-level `toon()` materials so zero per-projectile allocations leak!).

### 5.3 Leveled Items (`Lv 1–5`), Capped Slots & 6 Duo Synergies (`src/game/items.ts`, `src/game/synergies.ts`)

#### Constants & Contracts
- `MAX_WEAPON_SLOTS = 4`
- `MAX_PASSIVE_SLOTS = 4`
- `MAX_ITEM_LEVEL = 5`
- `export type SynergyId = "mita_sistemica" | "breaking_news" | "cont_offshore" | "furtuna_electorala" | "banchet_de_criza" | "scutul_privilegiatilor";`
- `export type UpgradeChoice = { kind: "item"; itemId: ItemId } | { kind: "synergy"; synergyId: SynergyId } | { kind: "reserve" };`
- Add `synergies: SynergyId[]` (plain array for easy JSON/Socket.IO serialization) and `pendingLevelUps: UpgradeChoice[][]` on `PlayerState`.
- Add helper counters: `countOwnedByCategory(items, category)` and `isUpgradeEligible(player, choice)`.

#### `Lv 1–5` Scaling & Milestone Spikes (`Lv 3` & `Lv 5`)
Keep all 16 existing items (`7` passives + `9` weapons). Each item exposes `describeLevel(itemId, nextLevel): { summary: string; milestone?: string }` so the level-up card clearly displays `NOU · Lv 1`, `Lv 1 → Lv 2`, …, `Lv 4 → Lv 5 · MAX`, with a highlighted gold milestone line at `Lv 3` and `Lv 5`:
- **Passives (`7`):**
  - `cadenta` (*Cafea de Parlament*): `+20%` fire rate/lv; **`Lv 3`**: `+8%` projectile speed; **`Lv 5`**: `+35%` bonus fire rate & `+10%` primary dmg.
  - `multishot` (*Amendament Multiplu*): `+1` projectile/lv (`Lv 1..5` → `+1..+5`, capped arc `38°`); **`Lv 3`**: slightly tighter spread; **`Lv 5`**: `+1` extra bonus projectile (`+6` total!).
  - `pierce` (*Dosar cu Șină*): `+1` pierce & `+15%` primary dmg/lv (all pierced hits remain 100% damage with no falloff, preserving Băsescu's innate pierce); **`Lv 3`**: `+12%` projectile speed; **`Lv 5`** *(our call, replacing no-op)*: `+1` extra bonus pierce (`+6` total) & `+25%` primary dmg.
  - `explosive` (*Moțiune Explozivă*): AoE explosion on primary hit (`r = 2.4 + 0.45*(n-1)`, ratio `0.35 + 0.15*(n-1)`); **`Lv 3`**: `+0.4 u` radius; **`Lv 5`**: `+0.30` ratio & adds knockback `4.0`.
  - `viteza` (*Girofar Turbo*): `+11%` move speed/lv; dodge CD `1.65 * (1 - 0.08 * n)` for `Lv 1..4` (`1.52, 1.39, 1.25, 1.12 s`); **`Lv 3`**: `+0.06 s` extra dodge i-frames; **`Lv 5`** *(our call, reachable jump)*: dodge CD drops directly to **`0.85 s`** & `+12%` bonus move speed (capped at `1.85×`).
  - `megafon` (*Amplificator de Miting*): `+20%` Special radius & dmg/lv; Special CD `baseCd * (1 - 0.10 * n)` for `Lv 1..4` (`0.90×, 0.80×, 0.70×, 0.60×`); **`Lv 3`**: `+25%` Special stun & heal; **`Lv 5`** *(our call, reachable jump)*: Special CD drops directly to **`0.42×` base** & `+30%` Special dmg.
  - `vitalitate` (*Imunitate Parlamentară*): `+25` max HP, `+25` instant heal, `+1.0 HP/s` regen, `+22%` magnet/lv; **`Lv 3`**: `+1.0 HP/s` extra regen; **`Lv 5`**: `+40` extra max HP & instant full heal!
- **Weapons (`9`):**
  - Each retains its Stage 1 identity across `Lv 1–5`, capped at `Lv 5`, with a punchy **`Lv 3`** upgrade (e.g. extra projectile / target / orbiter / speed) and **`Lv 5`** capstone (e.g. `plic` fires `3` rapid piercing envelopes; `ordonanta` fires `7`-sheet wide fan with stronger push; `valiza` reaches `5` fast-spinning briefcases; `tornada` reaches `4` vortices with wider `2.5 u` sweep; `bancomat` fires `4` rapid coins; `fluturi` releases `8` butterflies; `microfon` strikes `6` targets with longer `0.75 s` stun; `sarma` lobs `3` pots with `5.2 u` radius; `coruptia` hits `6.8 u` radius with `0.24 s` tick & `7.2` knockback).

#### 6 Duo Synergies (`src/game/synergies.ts`)
Unlocked in the roll pool once a player owns **both** prerequisite items at `Lv ≥ 2` and does not already own the synergy (each Duo can be picked once; **does not consume** a weapon or passive slot):

| ID | Romanian Name | Requires (`Lv ≥ 2` each) | Gameplay Effect |
|---|---|---|---|
| `mita_sistemica` | **Mită Sistemică** | `coruptia` + `plic` | When a `plic` hits an enemy that is inside `coruptia` (or has `corruptedTimer > 0`), spawn a `"toxic"` ground zone (`r = 2.6 u`, `3.0 s`, tick `0.45 s`, `22 * lvlMult` dmg) at the enemy (per-player cooldown `0.4 s`). |
| `breaking_news` | **Breaking News de Noapte** | `ordonanta` + `microfon` | Every 3rd `ordonanta` cast immediately fires `2` `microfon` sky beams (`0.8×` microfon dmg + `0.5 s` stun) at the nearest enemies within `18 u`. |
| `cont_offshore` | **Cont Offshore** | `valiza` + `bancomat` | When an orbiting `valiza` hits an enemy, launch `1` homing `coin` (`0.9×` bancomat dmg) toward the nearest enemy (per-player cooldown `0.35 s`). |
| `furtuna_electorala` | **Furtună Electorală** | `tornada` + `fluturi` | Every `2.6 s`, each active `tornada` owned by the player releases `2` homing `butterfly` projectiles (`0.85×` fluturi dmg). |
| `banchet_de_criza` | **Banchet de Criză** | `sarma` + `explosive` | `sarma` impact radius `+35%` and detonates `3` secondary mini-bursts around the crater (`2.2 u` offset, `r = 2.2 u`, `0.55×` sarma dmg each). |
| `scutul_privilegiatilor` | **Scutul Privilegiaților** | `coruptia` + `vitalitate` | `coruptia` radius `+18%`; killing an enemy inside `coruptia` (or while `corruptedTimer > 0`) restores `+2 HP` (capped at `6 HP/s` via `player.coruptiaHealBudget`); `coruptia` deals `+25%` dmg while player HP `> 75%`. |

#### Weighted Rolling, Chests & Stale-Queue Safety
- `rollUpgradeChoices(rng: () => number, player: PlayerState): UpgradeChoice[]` (returns `1..3` distinct choices, normally `3`):
  - Candidate weights: owned eligible items (`lv < 5`) = `2.4`; new items (only if that category has `< 4` owned) = `1.0`; eligible unowned Duo Synergies = `3.8` (at most **1** Duo card per 3-card roll).
  - Weighted sampling without replacement up to 3 cards.
  - If `< 3` eligible candidates exist, append `{ kind: "reserve" }` (**Fond de Rezervă**: `+40 HP` heal, `+5` max HP, `+35 aur`) — repeat only if zero other candidates remain, actually simpler: append **at most one** `{ kind: "reserve" }` when `< 3` eligible exist, so the modal shows `1–3` crisp non-duplicate cards (and `Digit1..Digit3` safely check `choices[idx]`).
- **Chests & Mini-Boss bonus:** Roll `1` choice from the same eligible pool for that player (so chests never bypass `4+4` slots or `Lv 5` cap, and CAN grant an eligible Duo!). If no item/synergy is eligible, grant `{ kind: "reserve" }`.
- **Stale stacked level-ups:** In `chooseUpgrade`, after applying `choices[cardIndex]` and shifting `pendingLevelUps`, if `pendingLevelUps[0]` exists and contains any choice that is now ineligible (e.g. the previous pick just filled the 4th weapon slot, hit `Lv 5`, or unlocked a Duo), replace `pendingLevelUps[0]` with a fresh `rollUpgradeChoices` so queued level-ups can never overflow caps.
- **Note on `pendingLevelUps` UI signature in `hud.ts`:** Include `pendingLevelUps.length` + serialized `UpgradeChoice` keys + current item levels so back-to-back level-ups always re-render cleanly.

### 5.4 Ground Zones & Status Effects (`src/game/types.ts`, `src/game/simulation.ts`, `src/render/vfx.ts`)

Add `GroundZoneState` on `RunState.groundZones` (`MAX_GROUND_ZONES = 16`, evict oldest on overflow):
```ts
export type GroundZoneKind = "whiskey" | "holy" | "toxic";
export interface GroundZoneState {
  id: number;
  ownerId: string;
  kind: GroundZoneKind;
  x: number;
  z: number;
  radius: number;
  remaining: number;
  duration: number;
  tickTimer: number;
  tickInterval: number;
  damagePerTick: number;
  slowFactor: number; // 0..0.7
  healPerTick: number;
}
```
- **Zone effect formulas & stacking *(our call)*:**
  - `"whiskey"` (Băsescu `Două Cuburi!`): radius `4.4 * specialRadiusMult`, duration `4.2 s`, `tickInterval: 0.45 s`, `damagePerTick: 18 * specialDmgMult` (includes `lvlMult` + `megafon`), `slowFactor: 0.55` (`slowTimer = 0.8 s`), `healPerTick: 0`.
  - `"holy"` (Becali `Băi Hahalelor!`): radius `6.2 * specialRadiusMult`, duration `4.0 s`, `tickInterval: 0.50 s`, `damagePerTick: 16 * specialDmgMult`, `slowFactor: 0`, `healPerTick: 3 * specialHealMult` (heals every alive player inside each tick, in addition to the `+16 * specialHealMult` instant cast burst).
  - `"toxic"` (*Mită Sistemică* Duo): radius `2.6 u`, duration `3.0 s`, `tickInterval: 0.45 s`, `damagePerTick: 22 * lvlMult`, `slowFactor: 0`, `healPerTick: 0`.
  - **Overlapping zones:** DoT and heal ticks stack per zone; slow takes `Math.max(entity.slowFactor, zone.slowFactor)` (clamped `≤ 0.7`) so speed never drops to `0`.
- Extend `PlayerMortarState` with `kind: "sarma" | "whiskey"` (optional default `"sarma"`) so Băsescu's `Două Cuburi!` reuses the exact mortar arc, ground ring, and impact pipeline, spawning a `"whiskey"` zone on landing!
- Add `slowTimer`, `slowFactor`, `primaryStunCooldown`, `corruptedTimer`, `bossPhase` (`1 | 2`), `phaseTransitionTimer`, `calloutTimer` on `EnemyState`.
- Add `slowTimer`, `slowFactor`, `coruptiaHealBudget`, `ordonantaCastCount`, `mitaCooldown`, `offshoreCooldown`, `furtunaCooldown`, `synergies` on `PlayerState`.
- Add `stunDuration` and `splashRadius` / `splashRatio` (optional fields) on `ProjectileState` so Vadim's Nokia mini-stun and Becali's Holy mini-splash stay data-driven.
- Add `cone` visual event `{ kind: "cone"; x: number; z: number; yaw: number; angleRad: number; radius: number; color: string }` to `SimEvent` for Vadim's *Tirada de Studio*!

### 5.5 3-Stage Boss Loop & Ion Iliescu Final Boss (`src/game/director.ts`, `src/game/simulation.ts`, `src/render/`)

#### Stage Metadata & Themes (`getStageConfig(stage: number)`)
Add `stage: number` (starts at `1`), `baseSeedLabel: string`, and `nextEliteAtSec: number` (starts at `120`, incremented by `180` after each elite spawn) to `RunState`. Extend `RunPhase` with `"stageclear"`.

| `stage % 3` | Stage Name | Sky / Fog / Light Palette (`GameScene.setStageTheme`) | Teleporter Boss (`EnemyKind`) |
|---|---|---|---|
| `1` *(1, 4, …)* | **Piața de Aur** | Golden Hour (top `#2b1d4a`, mid `#c85b3c`, horizon `#f6b666`, fog `#df8c5b`, sun `#ffd599`) | `boss` — **Mega-Dragonul de Foc** (`1200` base HP) |
| `2` *(2, 5, …)* | **Gerul Reformei** | Arctic Dusk (top `#10203a`, mid `#366899`, horizon `#9ad8f5`, fog `#6fa8c9`, sun `#e2f4ff`) | `iceBoss` — **Mega-Dragonul de Gheață** (`1650` base HP, `scale: 2.5`) |
| `0` *(3, 6, …)* | **Sanctuarul Etern** | Crimson-Gold Eclipse (top `#220a18`, mid `#8c1d2c`, horizon `#ff9e3d`, fog `#b84a32`, sun `#ffbd59`) | `iliescu` — **Ion Iliescu — Nemuritorul** (`2200` base HP + **Phase 2**, `scale: 2.4`) |

- **Stage HP, spawn & damage scaling *(our call on damage formula)*:** In addition to elapsed-time `hpScale`, multiply enemy HP by `1 + 0.35 * (stage - 1)`, spawn rate by `1 + 0.14 * (stage - 1)` (cap stays `MAX_LIVE_ENEMIES = 120`), and all enemy damage (contact, `FireballTelegraph` volleys, and boss telegraph bursts) by `stageDmgMult = 1 + 0.22 * (stage - 1)`. Base boss contact damages: `boss` = `24`, `iceBoss` = `28`, `iliescu` = `32` (Phase 1) / `36` (Phase 2). On `stage >= 2`, `pickEnemyKind` unlocks `sand`/`ice`/`fire` immediately with higher weights.
- **Boss AoE representation *(our call)*:** All new boss novas and shockwave bursts reuse `FireballTelegraph` (with optional `kind?: "fire" | "ice" | "clock"` and `instantBurst?: boolean` or `flightDuration: 0` for ground-centered delayed-telegraph filled circles) + visual-only `shockwave` `SimEvent` on detonation — no new expanding-ring hazard array is required in `RunState`.
- **Stage 2 Boss (`iceBoss`):** Reuses `dragonModel.ts` (`ice` mesh + golden/cyan frost crown + cyan boss aura). Patterns: (0) 6-orb frost fan (`kind: "ice"`, `18 * stageDmgMult` dmg, applies player slow `0.35` for `1.8 s`), (1) chilling radial nova (delayed `0.7 s` ground telegraph circle, `r = 8.5 u` centered on boss, `24 * stageDmgMult` dmg + player slow `0.35` for `2.0 s`, followed by brief charge), (2) summons 4 `ice`/`sand` adds.
- **Stage 3 Final Boss (`iliescu` — *Ion Iliescu — Nemuritorul*):**
  - **Model (`src/render/iliescuModel.ts`):** Giant stylized low-poly toon figurine (`scale 2.4`) — dark charcoal tailored suit, crisp white shirt collar, burgundy tie, white swept hair around crown, warm round face, thin wireframe glasses, serene wide smile, dark shoes, glowing **rotating golden clockwork halo + ring aura** (plus `12` small clock-tick markers around the ground ring), and floating `ÎNCĂ UN MANDAT!` callout sprite shown during Phase 2 revival (no cigarette packaging or trademarks).
  - **2-Phase Mechanic:**
    - Starts at `bossPhase = 1`. Patterns: (0) 6-orb golden-crimson radial/fan telegraph volley (`kind: "clock"`, `22 * stageDmgMult` dmg), (1) sweeping charge that drops a delayed `0.65 s` circular telegraph burst (`r = 6.5 u`, `26 * stageDmgMult` dmg) at charge start and another at charge end, (2) summons 4 mixed `fire`/`ice` guards.
    - When `hp <= 0` in `bossPhase === 1`: do **not** call `handleEnemyDeath`. Set `bossPhase = 2`, `hp = Math.round(maxHp * 0.85)`, `phaseTransitionTimer = 1.6` (invulnerable & stationary during rise), `calloutTimer = 2.8`, emit `iliescu` SFX, golden shockwave (`r = 14 u`), screen shake `1.0`, gentle radial knockback to nearby players (`10 u/s`), and toast `"Ion Iliescu: «Măi, dragă! Încă un mandat!»"`.
    - While `bossPhase === 2`: speed `×1.18`, attack cooldown `×0.76`, Pattern 0 fires `8` clock-orbs, Pattern 1 still charges with start/end bursts plus a wider follow-up circular telegraph burst (`r = 10.5 u`, `0.7 s` delay, `28 * stageDmgMult` dmg) centered where the charge ends, Pattern 2 summons `5` guards.
    - Only when `hp <= 0` in `bossPhase === 2` does `handleEnemyDeath` mark `teleporter.bossDefeated = true`.
  - **Helper:** Add `isBossKind(kind)` everywhere (`boss`, `iceBoss`, `iliescu`) — including `handleEnemyDeath`, Teleporter defensive dead check, despawn exclusion, HUD boss bar, and `dragonModel`/`iliescuModel` routing in `main.ts`.
- **Stage Transition (`advanceStage(state)`):**
  - When `teleporter.bossDefeated && teleporter.charge >= 1`:
    - If `state.stage % 3 === 0` → `state.phase = "victory"` (HUD shows **VICTORIE!** + **`Loop Infinit (Etapa N+1)`** + `Partidă nouă` + `Reîncearcă același seed`).
    - Else → `state.phase = "stageclear"` (HUD shows **ETAPA N COMPLETĂ!** + **`Treci la Etapa N+1`**).
  - `export function advanceStage(state: RunState): SimEvent[]`:
    - Increments `state.stage += 1`, computes `state.seed = normalizeSeed(`${state.baseSeedLabel}:s${state.stage}`)`.
    - Clears transient world arrays (`enemies`, `projectiles`, `fireballs`, `mortars`, `groundZones`, `drops`, `activeChunks`, `chests`, `openedChestIds`).
    - Resets `teleporter` to the new stage's `getTeleporterWorldPos(state.seed)`.
    - Moves all players back to Spawn Plaza (slightly fanned around `(0, 0)`), sets `status = "alive"`, `hp = maxHp`, `invulnTimer = 2.0`, `slowTimer = 0`, adds `+40 aur`, pushes **1 bonus upgrade choice roll** onto each player's `pendingLevelUps`, and preserves `items`, `synergies`, `gold`, `chestsOpened`, `kills`, `teamXp`, `teamLevel`, `xpToNext`, `totalKills`, `elapsed`.
    - Re-anchors active `tornadoes` & `briefcases` around `(0, 0)`, calls `syncActiveChunks(state)`, and sets `state.phase = state.config.pauseOnLevelUp ? "levelup" : "playing"` (so in Solo you pick your stage-clear bonus card right as the new plaza appears!).
    - In `main.ts`, `onAdvanceStage()` calls `advanceStage(state)`, clears `enemyRigs` & `vfx.clear()`, resets `chunkRenderer`, calls `gameScene.setStageTheme(state.stage)` and `gameScene.resetCamera(0, 0)`, and plays `score` SFX.

### 5.6 Audio (`src/render/audio.ts`)

Extend `SoundName` with `"vadim" | "basescu" | "becali" | "iliescu" | "holy" | "glass"`.
- Sample map for drop-in `.mp3` files in `public/sounds/`:
  - `shout` → `/sounds/shout.mp3` *(already bundled)*
  - `vadim` → `/sounds/vadim.mp3`
  - `basescu` → `/sounds/basescu.mp3`
  - `becali` → `/sounds/becali.mp3`
  - `iliescu` → `/sounds/iliescu.mp3`
- **Manifest-gated preload *(our call, zero 404 console errors)*:** Add a tiny Vite plugin in `vite.config.ts` exporting `virtual:sound-manifest` (`export const AVAILABLE_SOUNDS: readonly string[] = [...]`, scanning `public/sounds/*.mp3` and watching the folder in dev; declared in `src/vite-env.d.ts`, with a Vitest alias/mock if needed). `SoundEngine` only `fetch()`es samples listed in `AVAILABLE_SOUNDS` (plus checks `Content-Type` starts with `audio/`), so missing optional `.mp3` files fall back straight to synth with **zero** browser 404 console errors.
- Provide distinct, expressive Web Audio synth fallbacks for `vadim` (angry descending sawtooth brass rant), `basescu` (clinking high sine ice cubes + warm low chuckle chord), `becali` (bright radiant major-fifth bell/organ choir chord), `iliescu` (deep ominous clock-chime toll + dramatic low boom), `holy` (shimmering high bell ping), and `glass` (crisp crystalline shatter).
- Maintain a clear `public/sounds/README.txt` (or note in reply) listing the 4 drop-in `.mp3` filenames.

### 5.7 Title Screen & HUD (`src/render/hud.ts`, `src/style.css`, `src/main.ts`)

- **Title screen:** Add a 4-card **character selector** (`Șoșoacă`, `Vadim Tudor`, `Traian Băsescu`, `Gigi Becali`) with role tag, icon/accent border, primary weapon + special names. Selecting a card triggers `onSelectCharacter(characterId)` which swaps the local preview player's `characterId` so the live orbiting 3D preview updates immediately.
- **In-game HUD:**
  - Top-left: `Etapa 1/3 · Piața de Aur` (or `Etapa 4 · LOOP`) pill next to difficulty clock.
  - Top-center: Boss bar uses dynamic boss name (`Mega-Dragonul de Foc`, `Mega-Dragonul de Gheață`, `Ion Iliescu — Nemuritorul`) and shows a glowing `FAZA 2` pill during Phase 2.
  - Bottom-left/center: Split item strip into **Arme (`X/4`)**, **Pasive (`X/4`)**, and **Duo** pills (each showing icon + `Lv k` or gold `MAX` badge, tooltip on hover with exact current effect).
  - Bottom skill slots: Update primary & Special (`RMB`) icons and short labels dynamically per character.
  - Level-up modal: Supports `1–3` cards (`item`, `synergy`, or `reserve`). Shows `NOU · Lv 1`, `Lv 1 → Lv 2`, …, `Lv 4 → Lv 5 · MAX`, exact next-level text, highlighted **`Lv 3` / `Lv 5` milestone** pill when applicable, and distinct glowing gold-violet **`DUO · SINERGIE`** styling (listing the two paired item icons) for Duo cards.
  - Pause, Stage Clear & Victory/Defeat modals: add a **`Meniu / Personaje`** button *(our call)* returning cleanly to `"title"` so players can swap characters mid-session without reloading, while `Partidă nouă` starts a fresh seed immediately keeping the currently selected character. Stage Clear shows **`Treci la Etapa N+1 (+1 upgrade & full HP)`**; Victory adds **`Loop Infinit (Etapa N+1)`** alongside `Partidă nouă`, `Reîncearcă același seed`, and `Meniu / Personaje`.

### 5.8 File Layout Summary

- **New pure game modules:**
  - `src/game/characters.ts` + `src/game/characters.test.ts`
  - `src/game/synergies.ts`
- **Updated pure game modules:**
  - `src/game/types.ts`
  - `src/game/items.ts` + `src/game/items.test.ts`
  - `src/game/director.ts` + `src/game/director.test.ts`
  - `src/game/simulation.ts` + `src/game/simulation.test.ts`
- **New renderer modules:**
  - `src/render/characterModels.ts` (factory for all 4 characters + shared `updateCharacterRig` & `disposeCharacterRig`)
  - `src/render/iliescuModel.ts` (Ion Iliescu boss rig + clockwork halo + `updateIliescuRig` + `disposeIliescuRig`)
- **Updated config & renderer/UI modules:**
  - `vite.config.ts` & `src/vite-env.d.ts` (`virtual:sound-manifest` plugin scanning `public/sounds/*.mp3`)
  - `src/render/sosoacaModel.ts` (keep `createSosoacaModel`, align right-hand muzzle prop & `CharacterRig` contract)
  - `src/render/dragonModel.ts` (support `iceBoss` with cyan frost crown & aura + clean `disposeDragonRig` safety)
  - `src/render/vfx.ts` (4 primary projectile meshes, `groundZones` rings/puddles, `cone` slash VFX, `ice`/`clock` fireball tint, `whiskey` mortar visual)
  - `src/render/scene.ts` (`setStageTheme(stage)` updating sky uniforms, fog, hemisphere & directional light colors)
  - `src/render/audio.ts` (drop-in sample map + 6 new synth sounds)
  - `src/render/hud.ts`, `src/style.css`, `src/main.ts`

---

## 6. Left to the Builder

- Exact vertex offsets, proportions, and CSS padding/colors of the 4-character selector cards, Duo card border shimmer, `Arme (X/4)` / `Pasive (X/4)` pills, and `groundZones` shaders/puffs.
- Exact `Lv 1..5` wording for each of the 16 items' `describeLevel` strings (so long as they accurately reflect the numeric values in `computePlayerStats` and use comma-below Romanian diacritics).
- Exact proportions/geometry details of the 3 new character figurines, held props (muzzle, Nokia 1330, whiskey glass, golden cross), and Ion Iliescu's clockwork halo/smile, while staying visually faithful to the 3 reference photos and the blocky toon aesthetic of `createSosoacaModel`.
- Fine-tuning boss attack cooldowns and Phase 2 orb spacing during verification so Stage 1–3 feel escalating, readable, and fair.
