# Politicians Heaven Stage 1.5 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 3 playable characters (Vadim Tudor, Traian Băsescu, Gigi Becali) next to Șoșoacă, `Lv 1–5` capped items with 6 Duo Synergies, and a 3-stage Teleporter boss loop ending in Ion Iliescu (2 phases) with an optional infinite loop.

**Architecture:** Pure data/logic modules (`characters.ts`, `synergies.ts`, `zones.ts`) plus targeted changes to `items.ts`, `director.ts`, `simulation.ts` keep `src/game/` free of Three.js/DOM and Co-op-ready. Renderer gets one character-rig factory (`characterModels.ts`), an Iliescu boss rig, stage themes and HUD upgrades. All new state lives in serializable `RunState`.

**Tech Stack:** Vite 6, TypeScript strict, Three.js 0.160.0, Vitest. No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-17-politicians-heaven-stage1-5-design.md` (executors read it together with this plan; section numbers below refer to it).

## Global Constraints

- `src/game/` never imports `three`, DOM, or Web Audio.
- Romanian copy uses comma-below diacritics (`ș ț Ș Ț ă â î`); `src/copy.test.ts` must stay green (no `ş ţ Ş Ţ`).
- Zero external CDN fetches; optional `.mp3` files are fetched only if listed in `virtual:sound-manifest` (no 404 console errors).
- `MAX_WEAPON_SLOTS = 4`, `MAX_PASSIVE_SLOTS = 4`, `MAX_ITEM_LEVEL = 5`, `MAX_LIVE_ENEMIES = 120`, `MAX_GROUND_ZONES = 16`.
- `PlayerInput.megaphone`, `megaphoneCooldown`, `megaphoneAnimTimer` keep their names and mean "the active character's Special".
- **No git commits or pushes** (repo has no commits; owner has not asked). Each task ends with a verification checkpoint instead: `npm run typecheck && npm test`.
- Do not touch `BC250:~/projects/dragon-arena`, `cumsevoteaza`, `jocuri_cumvoteaza`. Leave the Vite dev server (`http://127.0.0.1:5174/`) running.
- Task order matters: each task compiles and passes tests before the next starts (temporary compatibility shims are called out per task).

## Review Focus

1. **Stale queued level-ups:** two level-ups queued, first pick fills the 4th weapon slot / reaches `Lv 5` → second queued roll must be re-rolled, never offer an ineligible card (Task 3 test).
2. **Fully maxed build:** all `4+4` at `Lv 5` + all Duos owned → level-up and chests grant `reserve`, `phase` returns to `"playing"` (Task 3 test).
3. **Iliescu Phase 1 death:** `hp <= 0` in `bossPhase 1` must revive into Phase 2, never set `bossDefeated` or `phase = "victory"` (Task 8 test).
4. **Stage transition:** `advanceStage` keeps items/synergies/gold/level, revives downed players, clears transient arrays and `groundZones`, and stage 3 ends in `victory` not `stageclear` (Task 9 tests).
5. **Boss stunlock:** Nokia primary stun never stuns bosses and obeys `primaryStunCooldown` on others at `cadenta Lv 5` (Task 4 test).
6. **Missing optional sounds:** building/running with no `vadim.mp3` etc. performs zero fetches for them (Task 12 manifest test).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/game/types.ts` (modify) | New ids/unions (`CharacterId`, `SynergyId`, `UpgradeChoice`, `GroundZoneState`), new state fields, `SimEvent` `cone`, `SoundName` additions |
| `src/game/characters.ts` (create) | `CHARACTERS` table: base stats, primary weapon spec, Special spec, callout text |
| `src/game/items.ts` (modify) | Slot caps, per-level curves, `describeLevel`, weighted `rollUpgradeChoices`, `isChoiceEligible`, `applyChoiceToItems` |
| `src/game/synergies.ts` (create) | `SYNERGIES` table, `eligibleSynergies`, `hasSynergy` |
| `src/game/zones.ts` (create) | `spawnGroundZone`, `tickGroundZones` (whiskey/holy/toxic) with injected damage/heal hooks |
| `src/game/director.ts` (modify) | `iceBoss`/`iliescu` archetypes, `isBossKind`, `getStageConfig`, stage multipliers, stage-aware `pickEnemyKind` |
| `src/game/simulation.ts` (modify) | Character-aware primary/Special, status effects, leveled grants, synergy hooks, boss AI, `advanceStage` |
| `src/render/characterModels.ts` (create) | `createCharacterRig(characterId, accent)`, `updateCharacterRig`, `disposeCharacterRig` for all 4 |
| `src/render/iliescuModel.ts` (create) | Ion Iliescu rig (clockwork halo, Phase 2 callout) |
| `src/render/sosoacaModel.ts`, `dragonModel.ts`, `vfx.ts`, `scene.ts`, `audio.ts`, `hud.ts`, `style.css`, `main.ts` (modify) | Rendering, themes, audio, HUD, wiring |
| `vite.config.ts`, `src/vite-env.d.ts` (modify) | `virtual:sound-manifest` plugin |

---

### Task 1: Types and character roster

**Files:**
- Modify: `src/game/types.ts`, `src/game/simulation.ts` (`makePlayer`, `createRunState`, `addPlayer`)
- Create: `src/game/characters.ts`, `src/game/characters.test.ts`
- Test: `src/game/characters.test.ts`, `src/game/simulation.test.ts`

**Interfaces:**
- Produces (types.ts): `CharacterId`, `SynergyId`, `UpgradeChoice`, `GroundZoneKind`, `GroundZoneState` (spec §5.4), `ProjectileKind += "muzzle" | "nokia" | "whiskey" | "cross"`, `EnemyKind += "iceBoss" | "iliescu"`, `RunPhase += "stageclear"`, `SoundName += "vadim" | "basescu" | "becali" | "iliescu" | "holy" | "glass"`, `SimEvent += { kind: "cone"; x; z; yaw; angleRad; radius; color }`.
- Produces (state fields, all initialised in `makePlayer`/`spawnEnemy`/`createRunState`): `PlayerState.characterId`, `synergies: SynergyId[]`, `bonusMaxHp`, `slowTimer`, `slowFactor`, `coruptiaHealBudget`, `ordonantaCastCount`, `mitaCooldown`, `offshoreCooldown`, `furtunaCooldown`; `EnemyState.slowTimer`, `slowFactor`, `primaryStunCooldown`, `corruptedTimer`, `bossPhase: 1 | 2`, `phaseTransitionTimer`, `calloutTimer`; `ProjectileState.stunDuration?`, `splashRadius?`, `splashRatio?`; `FireballTelegraph.kind?: "fire" | "ice" | "clock"`, `slow?: { factor: number; duration: number }`; `PlayerMortarState.kind?: "sarma" | "whiskey"`; `RunState.stage` (1), `baseSeedLabel`, `nextEliteAtSec` (120, replaces `eliteSpawned`), `groundZones: GroundZoneState[]`; `PlayerState.pendingLevelUps: UpgradeChoice[][]`.
- Produces (characters.ts):
  ```ts
  export interface PrimarySpec { name: string; kind: ProjectileKind; rate: number; damage: number; speed: number; range: number; radius: number; knockback: number; stun: number; basePierce: number; splashRadius: number; splashRatio: number }
  export type SpecialKind = "wave" | "cone" | "holy" | "whiskey";
  export interface SpecialSpec { name: string; kind: SpecialKind; cooldown: number; radius: number; damage: number; knockback: number; stun: number; heal: number; angleRad: number; sound: SoundName; callout: string }
  export interface CharacterDef { id: CharacterId; name: string; role: string; icon: string; accent: string; maxHp: number; moveSpeed: number; damageTakenMult: number; goldMult: number; magnetMult: number; primaryDamageMult: number; primary: PrimarySpec; special: SpecialSpec }
  export const CHARACTERS: Record<CharacterId, CharacterDef>; export const CHARACTER_ORDER: readonly CharacterId[]; // ["sosoaca","vadim","basescu","becali"]
  ```
- Changes signatures: `createRunState(rawSeed, initialPlayers: { id; name; characterId?: CharacterId }[], config?)`, `addPlayer(state, id, name, characterId: CharacterId = "sosoaca")`.

- [ ] **Step 1: Write failing tests** in `characters.test.ts`: `CHARACTER_ORDER` equals the 4 ids; for each id `CHARACTERS[id].maxHp/moveSpeed` equal spec §5.1 (`130/9.0`, `120/9.2`, `90/10.0`, `115/9.3`); `basescu.primary.basePierce === 1` and `primaryDamageMult === 1.15`; `sosoaca.special.heal === 14`, `becali.special.heal === 16`, `vadim.special.stun === 0.9`. In `simulation.test.ts`: `createRunState("1", [{id:"p1",name:"A",characterId:"becali"}]).players.p1` has `characterId "becali"`, `hp === 115`, `maxHp === 115`; default is `"sosoaca"` with `hp 130`; `state.stage === 1`, `state.nextEliteAtSec === 120`, `state.groundZones` empty.
- [ ] **Step 2: Run** `npx vitest run src/game/characters.test.ts src/game/simulation.test.ts` — Expected: FAIL (module/fields missing).
- [ ] **Step 3: Implement** the `types.ts` additions and `CHARACTERS` with the exact stats from spec §5.1 (primary: Sosoaca `muzzle 3.0/s 17dmg 28spd range24 knockback4.5`; Becali `cross 3.2/s 19 31 range26 splashRadius1.8 splashRatio0.45`; Vadim `nokia 2.6/s 25 29 range25 knockback6.5 stun0.2`; Basescu `whiskey 2.5/s 30 42 range34 basePierce1`; Specials per spec table incl. cooldown/radius/damage/knockback/stun/heal/angle `76°` for Vadim, callouts `AAAAAAAA!`, `BĂI HAHALELOR!`, `MEDICAMENTEEE!`, `DOUĂ CUBURI!`, sounds `shout/becali/vadim/basescu`). Special for Băsescu: `radius 4.4`, `damage 58`, `cooldown 7.2`; Becali `radius 6.2 damage 32 knockback 9 cooldown 7.5`; Vadim `radius 11.5 damage 68 knockback 13 cooldown 6.8`; Șoșoacă `radius 7.8 damage 44 knockback 14 stun 0.85 cooldown 6.5`.
- [ ] **Step 4: Implement** `makePlayer(id, name, slot, characterId)` (hp/maxHp from character, new fields zeroed, `pendingLevelUps: []`), thread `characterId` through `createRunState`/`addPlayer`; replace `eliteSpawned` with `nextEliteAtSec` (elite block in step 5 of `stepSimulation`: `state.elapsed >= state.nextEliteAtSec` then `nextEliteAtSec += 180`; update the existing elite test). Give every existing `ProjectileState`/`spawnEnemy` push the new required fields. Temporary shim: leave `pendingLevelUps` items as `UpgradeChoice` but keep `rollUpgradeChoices` callers compiling by wrapping legacy ids as `{kind:"item", itemId}` until Task 3.
- [ ] **Step 5: Run** `npm run typecheck && npm test` — Expected: all green.

---

### Task 2: Leveled items (`Lv 1–5`), slot caps, per-level text

**Files:**
- Modify: `src/game/items.ts`, `src/game/items.test.ts`
- Test: `src/game/items.test.ts`

**Interfaces:**
- Consumes: `UpgradeChoice`, `PlayerState`, `CharacterId`, `CHARACTERS` (Task 1).
- Produces:
  ```ts
  export const MAX_WEAPON_SLOTS = 4, MAX_PASSIVE_SLOTS = 4, MAX_ITEM_LEVEL = 5;
  export function computePlayerStats(items: Record<ItemId, number>, teamLevel: number, characterId?: CharacterId): ComputedPlayerStats; // characterId defaults "sosoaca"
  export function countOwned(items: Record<ItemId, number>, category: "passive" | "weapon"): number;
  export function isItemEligible(items: Record<ItemId, number>, itemId: ItemId): boolean; // lv<5 and (owned or slot free)
  export function describeLevel(itemId: ItemId, nextLevel: number): { summary: string; milestone?: string };
  ```
- `ComputedPlayerStats` gains: `projectileSpeedMult`, `primaryRate` (replaces `fireRate`; per-character base), `dodgeInvulnBonus`, `specialStunMult`, `specialHealMult`, `tornadoRadius`, `microfonStun`, `coruptiaKnockback`, `specialCooldown/specialRadius/specialDamage` (new names; keep `megaphoneCooldown/Radius/Damage` as aliases so Task 1 callers still compile), `maxHp`/`moveSpeed`/`magnetRadius`/`primaryDamage`/`pierce` now include the character base (`basePierce`, multipliers).

- [ ] **Step 1: Write failing tests** (values from spec §5.3, with the review decisions): `pierce` Lv5 → `pierce === 6` and `primaryDamage` `1.4×` base (`+0.15*5` plus `+0.25`... assert `primaryDamage(Lv5)/primaryDamage(Lv0) ≈ 2.0`); `megafon` Lv4 cooldown `0.60 × base`, Lv5 `0.42 × base`; `viteza` Lv4 dodge `1.12 s`, Lv5 `0.85 s`; `multishot` Lv5 `projectileCount === 7`, arc ≤ 38°; `valiza` counts `[0,2,2,3,4,5]`, `tornada` `[0,1,2,2,3,4]`, `bancomat` `[0,1,1,2,2,4]`, `fluturi` `[0,3,4,5,6,8]` by level; `coruptia` Lv5 `radius 6.8, interval 0.24, knockback 7.2`; `sarma` Lv5 `radius 5.2`; `microfon` Lv5 stun `0.75`; `vitalitate` Lv5 `maxHp` base`+25*4+40`; items beyond level 5 are clamped. Character base: `computePlayerStats(emptyItemBag(), 1, "basescu").primaryDamage === 30*1.15`, `.pierce === 1`, `.maxHp === 90`, `.moveSpeed === 10`. `isItemEligible`: false for a 5th weapon, a 5th passive, and any `Lv 5` item; true for owned item at `Lv 4`. `describeLevel("coruptia", 3).milestone` is defined; `describeLevel("cadenta", 2).milestone` is undefined; every one of the 16 items returns non-empty `summary` for levels `1..5` and no string contains `ş ţ Ş Ţ`.
- [ ] **Step 2: Run** `npx vitest run src/game/items.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the curves with per-level lookup arrays where the spec's counts are non-linear, and the formulas in spec §5.3 / review decisions: passives — `cadenta` rate `+20%/lv`, Lv3 `+8%` projectile speed, Lv5 `+35%` extra rate and `+10%` dmg; `multishot` count `1+n` (Lv5 → 7), step `6°` (`5°` from Lv3), arc cap 38°; `pierce` `+1`/lv and `+15%` dmg/lv, Lv3 `+12%` speed, Lv5 extra `+1` pierce and `+25%` dmg; `explosive` as Stage 1 plus Lv3 `+0.4` radius, Lv5 `+0.30` ratio and knockback 4; `viteza` `+11%` speed/lv, dodge `1.65*(1-0.08n)` Lv1–4, Lv3 `+0.06 s` i-frames, Lv5 dodge `0.85` and extra `+12%` speed (cap `1.85×`); `megafon` `+20%` radius/dmg per lv, cooldown `base*(1-0.10n)` Lv1–4, Lv3 `+25%` stun/heal, Lv5 cooldown `0.42×` and `+30%` dmg; `vitalitate` `+25` HP, `+1.0` regen, `+22%` magnet per lv, Lv3 `+1.0` regen, Lv5 `+40` HP. Weapons — keep Stage 1 formulas for damage/interval and apply the lookup arrays above; `plic` count `[0,1,1,2,2,3]`, `ordonanta` count `min(7,3+n-1)`, `microfon` targets `min(6,1+n)`, `sarma` count `[0,1,1,2,2,3]`, `coruptia` radius `3.6+0.55(n-1)` (Lv5 6.8), tornado radius `2.3` (Lv5 `2.5`).
- [ ] **Step 4: Implement** `countOwned`, `isItemEligible`, `describeLevel` (exact numbers must match `computePlayerStats`; Lv3/Lv5 milestone line in Romanian).
- [ ] **Step 5: Run** `npm run typecheck && npm test` — Expected: green (fix any simulation reference to renamed stats via the alias fields).

---

### Task 3: Synergies, weighted rolls, leveled grants, stale-queue safety

**Files:**
- Create: `src/game/synergies.ts`, `src/game/synergies.test.ts`
- Modify: `src/game/items.ts` (roll), `src/game/simulation.ts` (`grantItem`, `chooseUpgrade`, `awardTeamXp`, chest and elite grants), `src/game/simulation.test.ts`
- Test: `synergies.test.ts`, `items.test.ts`, `simulation.test.ts`

**Interfaces:**
- Produces (synergies.ts):
  ```ts
  export interface SynergyDef { id: SynergyId; name: string; icon: string; accent: string; requires: [ItemId, ItemId]; description: string }
  export const SYNERGIES: readonly SynergyDef[]; // 6 entries, spec §5.3 table
  export function eligibleSynergies(items: Record<ItemId, number>, owned: readonly SynergyId[]): SynergyId[]; // both requires at Lv >= 2 and not owned
  export function hasSynergy(owned: readonly SynergyId[], id: SynergyId): boolean;
  ```
- Produces (items.ts): `rollUpgradeChoices(rng: () => number, player: Pick<PlayerState, "items" | "synergies">): UpgradeChoice[]` (1–3 distinct, at most one `synergy`, at most one `reserve`, `reserve` only when fewer than 3 eligible); `isChoiceEligible(player, choice): boolean`; `rollSingleChoice(rng, player): UpgradeChoice` (chests/elite; falls back to `reserve`).
- Produces (simulation.ts): `grantChoice(state, player, choice, events?)` — item: `+1` level and `maxHp` recompute (`vitalitate` heal as before, Lv5 full heal); synergy: pushes id to `player.synergies`; reserve: `+40 HP` (clamped to `maxHp`), `+5` permanent max HP through the new `PlayerState.bonusMaxHp` field (included in `computePlayerStats` callers: `p.maxHp = stats.maxHp + p.bonusMaxHp`), and `+35` gold. `chooseUpgrade(state, playerId, cardIndex)` re-rolls `pendingLevelUps[0]` if any of its cards became ineligible after the pick.
- Weights (spec §5.3): owned eligible `2.4`, new item `1.0`, eligible synergy `3.8`.

- [ ] **Step 1: Write failing tests.** `synergies.test.ts`: `SYNERGIES.length === 6`; `eligibleSynergies` requires both items at `Lv ≥ 2` (Lv1+Lv2 → none; `coruptia 2 + plic 2` → `["mita_sistemica"]`) and excludes already-owned ids. `items.test.ts`: with 4 owned weapons a roll never contains a 5th-weapon `item` card; with a deterministic rng all returned cards are `isChoiceEligible`; a player with everything maxed and all synergies owned gets exactly `[{kind:"reserve"}]`. `simulation.test.ts`: (Review Focus 1) player holds 3 weapons, `pendingLevelUps = [[w4cardA, w4cardB, passiveX],[w4cardC, w4cardD, passiveX]]`; picking `w4cardA` (fills slot 4) leaves `pendingLevelUps[0]` with no ineligible card; (Review Focus 2) maxed player at `phase "levelup"` with one pending `[reserve]` → `chooseUpgrade(...,0)` returns `true`, `phase === "playing"`, hp/gold applied; chest open for a maxed player grants `reserve` (gold `+35`), never throws.
- [ ] **Step 2: Run** `npx vitest run src/game` — Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `synergies.ts` with the 6 definitions (names/requires from spec §5.3: `mita_sistemica` coruptia+plic, `breaking_news` ordonanta+microfon, `cont_offshore` valiza+bancomat, `furtuna_electorala` tornada+fluturi, `banchet_de_criza` sarma+explosive, `scutul_privilegiatilor` coruptia+vitalitate).
- [ ] **Step 4: Implement** weighted sampling without replacement in `rollUpgradeChoices` plus `isChoiceEligible`/`rollSingleChoice`; update every call site (`awardTeamXp` uses `rollUpgradeChoices(rng, player)` per player, chest and elite use `rollSingleChoice` then `grantChoice`; emit the existing `chestOpened` event with `itemId` for item choices, and a toast for synergy/reserve).
- [ ] **Step 5: Implement** `grantChoice`/`chooseUpgrade` re-roll as described; `HudCallbacks.onPickCard` path is unchanged.
- [ ] **Step 6: Run** `npm run typecheck && npm test` — Expected: green (renderer `hud.ts` still reads `pendingLevelUps` as item ids: add the minimal compile fix `choice.kind === "item" ? choice.itemId : …` and finish the real card UI in Task 13).

---

### Task 4: Character-aware primary weapons and primary stun rules

**Files:**
- Modify: `src/game/simulation.ts` (primary fire block, projectile hit block, `damagePlayer`, gold gain, magnet), `src/game/simulation.test.ts`
- Test: `src/game/simulation.test.ts`

**Interfaces:**
- Consumes: `CHARACTERS`, `computePlayerStats(items, teamLevel, characterId)` (`primaryRate`, `primaryDamage`, `projectileSpeedMult`).
- Produces: primary projectiles use `CHARACTERS[p.characterId].primary` (`kind`, `speed*projectileSpeedMult`, `range`, `radius`, `knockback`, `stunDuration`, `splashRadius`/`splashRatio`); `Nokia` stun rule in the hit block: only if `proj.stunDuration > 0`, enemy not `isBossKind`, `e.primaryStunCooldown <= 0` → `stunTimer = max(stunTimer, e.kind === "elite" ? 0.1 : proj.stunDuration)`, `primaryStunCooldown = 0.9`; `damagePlayer` multiplies by `CHARACTERS[characterId].damageTakenMult`; gold bounty and gold drops multiply by `goldMult`; magnet radius already includes `magnetMult` from stats.
- `isBossKind` is provided by Task 7; until then use a local `const BOSS_KINDS` check inside this task and replace with the import in Task 7.

- [ ] **Step 1: Write failing tests:** for each character, one `fire: true` tick spawns a projectile with the character's `kind`, `damage ≈ stats.primaryDamage`, `pierceLeft === basePierce (+item pierce)`; Becali's hit adds splash damage to a neighbour within `1.8` using `splashRatio` (`max` with `explosive` radius); Vadim hit on a `forest` dragon sets `stunTimer ≈ 0.2` and a second hit within `0.9 s` does not extend it; **Review Focus 5:** the same hit on a `boss` leaves `stunTimer === 0`; a contact hit of damage `20` costs Șoșoacă `round(20*0.88)=18` HP and Băsescu `20` HP (`damageTakenMult`); Becali kill bounty is `round(gold*1.2)`.
- [ ] **Step 2: Run** `npx vitest run src/game/simulation.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the changes in the listed blocks (`PRIMARY_SPEED/PRIMARY_RANGE` constants are removed; the old `"nerf"` sfx becomes `sfx` sound by character: `nerf` for Șoșoacă/Băsescu/Vadim, `puff`-free `holy` for Becali is fine to keep as `nerf` until Task 12).
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: green (existing tests that assert `kind === "nerf"` must assert `"muzzle"`).

---

### Task 5: Ground zones, slow status, and the four Specials

**Files:**
- Create: `src/game/zones.ts`, `src/game/zones.test.ts`
- Modify: `src/game/simulation.ts` (Special block, mortar impact, enemy/player movement), `src/game/simulation.test.ts`
- Test: `zones.test.ts`, `simulation.test.ts`

**Interfaces:**
- Produces (zones.ts):
  ```ts
  export const MAX_GROUND_ZONES = 16;
  export interface ZoneInit { ownerId: string; kind: GroundZoneKind; x: number; z: number; radius: number; duration: number; tickInterval: number; damagePerTick: number; slowFactor: number; healPerTick: number }
  export function spawnGroundZone(state: RunState, init: ZoneInit): GroundZoneState; // evicts oldest above MAX_GROUND_ZONES
  export interface ZoneHooks { damageEnemy(e: EnemyState, amount: number, ownerId: string): void; healPlayer(p: PlayerState, amount: number): void }
  export function tickGroundZones(state: RunState, dt: number, hooks: ZoneHooks): void; // damage/heal per tick, sets enemy.slowTimer=0.8 and slowFactor=max(existing, zone.slowFactor, clamped 0.7), removes expired
  ```
- Produces (simulation.ts): the `megaphone` input now dispatches on `CHARACTERS[p.characterId].special.kind`:
  - `wave` (Șoșoacă): existing 360° blast using `stats.specialRadius/Damage/Cooldown`, stun `special.stun*specialStunMult` (boss `0.25`), plus heal `special.heal*specialHealMult` to self and alive allies inside radius.
  - `holy` (Becali): shockwave `32` dmg/knockback `9`, heal burst, pulls XP drops within `16 u` to the caster (set `drop.x/z` toward player), `spawnGroundZone` kind `holy` (`radius 6.2*specialRadiusMult`, `4.0 s`, tick `0.50`, `16*specialDmgMult`, `healPerTick 3*specialHealMult`).
  - `cone` (Vadim): emits `cone` event; enemies within `special.radius` and `±38°` of `p.yaw` take damage, knockback `13`, stun `0.9` (boss `0.25`), and `corruptedTimer` untouched.
  - `whiskey` (Băsescu): pushes a `PlayerMortarState` `kind "whiskey"` toward the aim point clamped to `3–18 u`, `flightDuration 0.52`; on impact deals `58*specialDmgMult` in `radius 4.4*specialRadiusMult` and spawns the `whiskey` zone (`4.2 s`, tick `0.45`, `18*specialDmgMult`, `slowFactor 0.55`).
- Slow: in the player movement block multiply `moveSpeed` by `1 - p.slowFactor` while `p.slowTimer > 0`; same for enemies `steer`/`knock` velocities (`1 - e.slowFactor`); decrement timers each tick.

- [ ] **Step 1: Write failing tests.** `zones.test.ts`: `spawnGroundZone` beyond 16 evicts the oldest; a `whiskey` zone ticks every `0.45 s` for the configured damage and sets `slowFactor 0.55`; two overlapping zones with slow `0.55` and `0.3` give `0.55` (max, never above `0.7`); `holy` heals an alive player inside by `healPerTick` and ignores one outside; zones expire after `duration`. `simulation.test.ts`: Șoșoacă Special heals a teammate inside radius by `14` (cap `maxHp`) and not one outside; Vadim cone hits an enemy `6 u` ahead and misses one `6 u` behind; Becali Special moves an XP drop `10 u` away closer to the player and creates exactly one `holy` zone; Băsescu Special creates a mortar, and after `0.52 s` of ticks a `whiskey` zone exists and enemies inside have `slowTimer > 0`; Special cooldown uses `stats.specialCooldown` (with `megafon Lv5` it is `0.42×` base).
- [ ] **Step 2: Run** `npx vitest run src/game` — Expected: FAIL.
- [ ] **Step 3: Implement** `zones.ts` per the interface (pure, deterministic) and call `tickGroundZones` from `stepSimulation` after the mortar block with hooks bound to `damageEnemy`/`healPlayer` (new helper that clamps to `maxHp` and emits `damageNumber`-free heal toast-free `sfx heal` at most once per tick per zone).
- [ ] **Step 4: Implement** the Special dispatch, mortar `kind` handling in the mortar impact block, and slow handling for players/enemies; keep all `megaphone*` field names.
- [ ] **Step 5: Run** `npm run typecheck && npm test` — Expected: green.

---

### Task 6: Duo Synergy effects

**Files:**
- Modify: `src/game/simulation.ts` (hooks), `src/game/simulation.test.ts`
- Test: `src/game/simulation.test.ts`

**Interfaces:**
- Consumes: `hasSynergy`, `spawnGroundZone`, `grantChoice` (synergy picks), player cooldown fields from Task 1.
- Hooks (spec §5.3 table, values verbatim):
  - `mita_sistemica`: in the projectile hit block, a `plic` hit on an enemy with `corruptedTimer > 0` (set to `0.6` by every `coruptia` tick) spawns a `toxic` zone (`2.6 u`, `3.0 s`, tick `0.45`, `22*lvlMult`) with `mitaCooldown 0.4`.
  - `breaking_news`: every 3rd `ordonanta` cast (`ordonantaCastCount`) fires 2 microfon beams (`0.8×` microfon dmg, stun `0.5`) at the nearest enemies within `18 u`.
  - `cont_offshore`: a `valiza` hit launches 1 homing `coin` (`0.9×` bancomat damage, or `0.9×` valiza damage if no bancomat stats) with `offshoreCooldown 0.35`.
  - `furtuna_electorala`: every `2.6 s` (`furtunaCooldown`) each owned tornado releases 2 homing `butterfly` projectiles (`0.85×` fluturi dmg).
  - `banchet_de_criza`: sarma impact radius `×1.35` and 3 secondary bursts at `2.2 u` offsets (`r 2.2`, `0.55×` sarma dmg).
  - `scutul_privilegiatilor`: coruptia radius `×1.18`, `+25%` coruptia dmg while `hp > 0.75*maxHp`, kill inside the cloud (or `corruptedTimer > 0`) heals `+2` limited by `coruptiaHealBudget` (refills `6 HP/s`, cap 6).

- [ ] **Step 1: Write failing tests**, one per synergy, each building a player with both items at `Lv 2` (and the synergy in `player.synergies`) and asserting: the same scenario **without** the synergy produces none of the extra effect (`groundZones.length 0`, no extra projectiles, etc.), and **with** it produces the effect (`toxic` zone exists; third `ordonanta` cast emits two `beam` events; `valiza` hit adds one `coin` projectile; after `2.6 s` two `butterfly` projectiles per tornado; sarma impact damages an enemy `2.2 u` from the crater; scutul heals `≤ 6` HP in one second when many enemies die).
- [ ] **Step 2: Run** `npx vitest run src/game/simulation.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the six hooks inside the existing weapon/impact blocks, ticking the three new cooldown fields with the other cooldowns.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: green.

---

### Task 7: Stage config, new boss archetypes, boss AI and Iliescu Phase 2

**Files:**
- Modify: `src/game/director.ts`, `src/game/director.test.ts`, `src/game/simulation.ts`, `src/game/simulation.test.ts`
- Test: `director.test.ts`, `simulation.test.ts`

**Interfaces:**
- Produces (director.ts):
  ```ts
  export function isBossKind(kind: EnemyKind): boolean; // boss | iceBoss | iliescu
  export interface StageConfig { stage: number; name: string; bossKind: "boss" | "iceBoss" | "iliescu"; sky: { top: string; mid: string; horizon: string }; fog: string; sun: string; hemiSky: string; hemiGround: string }
  export function getStageConfig(stage: number): StageConfig; // stage % 3: 1 Piața de Aur/boss, 2 Gerul Reformei/iceBoss, 0 Sanctuarul Etern/iliescu (palettes spec §5.5)
  export function getStageMultipliers(stage: number): { hpMult: number; spawnMult: number; dmgMult: number }; // 1+0.35(s-1), 1+0.14(s-1), 1+0.22(s-1)
  export function pickEnemyKind(rng, elapsedSec, stage?: number): EnemyKind; // stage >= 2 unlocks sand/ice/fire immediately
  ```
  Archetypes: `iceBoss` (`baseHp 1650`, scale `2.5`, damage `28`, speed `4.6`, radius `1.4`, `ignoreLow true`, resist `0.8`, xp/gold `350/140`), `iliescu` (`baseHp 2200`, scale `2.4`, damage `32`, speed `4.4`, radius `1.35`, resist `0.85`, xp/gold `600/250`).
- `spawnEnemy` multiplies HP by `getStageMultipliers(state.stage).hpMult` and `damage` by `dmgMult`; the director spawn rate multiplies by `spawnMult`. `activateTeleporter` spawns `getStageConfig(state.stage).bossKind`. All `e.kind === "boss"` checks (despawn exclusion, stun caps, `handleEnemyDeath`, Teleporter defensive check, Task 4 local list) switch to `isBossKind`.
- Boss AI: generalise the existing boss branch into `updateBossAi(state, e, ctx)` (ctx = `{ dirX, dirZ, distToPlayer, colliders, events }`) selecting patterns by `e.kind`: `boss` unchanged (fireball damage now `20*dmgMult`); `iceBoss` (spec §5.5: 6-orb `ice` fan `18*dmgMult` with `slow {0.35,1.8}`; nova = `FireballTelegraph` `flightDuration 0`, `telegraphDuration 0.7`, centred on boss, `radius 8.5`, `24*dmgMult`, `slow {0.35,2.0}`; summon 4 `ice`/`sand`); `iliescu` (clock fan 6 orbs phase 1 / 8 phase 2 `22*dmgMult`; charge with telegraphed circular bursts at start and end `r 6.5` `26*dmgMult`, phase 2 adds a `r 10.5`, `28*dmgMult` burst at the end; summon 4 (phase 2: 5) mixed `fire`/`ice`). Fireball landing applies `fb.slow` to players (`slowTimer/slowFactor`) and uses event colour by `fb.kind` (`ice #8fd3ff`, `clock #ffd166`, `fire` unchanged).
- Phase 2: in `damageEnemy`, when an `iliescu` in `bossPhase 1` would reach `hp <= 0`: do not call `handleEnemyDeath`; set `bossPhase 2`, `hp = round(maxHp*0.85)`, `phaseTransitionTimer 1.6`, `calloutTimer 2.8`, emit `sfx iliescu`, `shockwave r14 #ffd166`, `shake 1.0`, toast `Ion Iliescu: «Măi, dragă! Încă un mandat!»`, radial knockback `10` on players within `14 u`. While `phaseTransitionTimer > 0` the boss is invulnerable (damage ignored) and stationary; Phase 2 speed `×1.18`, attack timers `×0.76`.

- [ ] **Step 1: Write failing tests.** `director.test.ts`: `isBossKind` truth table; `getStageConfig(1/2/3/4/6).bossKind` is `boss/iceBoss/iliescu/boss/iliescu`; names and `sky.top` equal spec §5.5 values; `getStageMultipliers(3)` equals `{1.7, 1.28, 1.44}`; `pickEnemyKind(rng, 5, 2)` can return a non-`forest` kind while `(rng, 5, 1)` is always `forest`. `simulation.test.ts`: activating the Teleporter on stage 2/3 states spawns `iceBoss`/`iliescu` (build states by setting `state.stage`); **Review Focus 3:** damaging an `iliescu` to `0` in phase 1 leaves `bossDefeated false`, `phase "playing"`, `bossPhase 2`, `hp === round(maxHp*0.85)`, then extra damage during `phaseTransitionTimer` is ignored; killing it in phase 2 sets `bossDefeated true`; `iceBoss` nova creates a `FireballTelegraph` with `flightDuration 0` and `radius 8.5`, and landing on a player sets `slowFactor 0.35`.
- [ ] **Step 2: Run** `npx vitest run src/game` — Expected: FAIL.
- [ ] **Step 3: Implement** director additions, `spawnEnemy` scaling, `updateBossAi`, Phase 2, `isBossKind` swap, fireball `kind/slow` handling.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: green.

---

### Task 8: Stage clear, `advanceStage`, victory and loop

**Files:**
- Modify: `src/game/simulation.ts`, `src/game/simulation.test.ts`
- Test: `src/game/simulation.test.ts`

**Interfaces:**
- Produces: `export function advanceStage(state: RunState): SimEvent[]` (spec §5.5): requires `phase` `"stageclear"` or `"victory"`; `stage += 1`; `seed = normalizeSeed(`${baseSeedLabel}:s${stage}`)`; `seedLabel` unchanged; resets `teleporter` via `getTeleporterChunkCoord/WorldPos(seed)`; clears `enemies, projectiles, fireballs, mortars, groundZones, drops, activeChunks, chests, openedChestIds`; players get `x/z` fanned near `(0,0)` (reuse `makePlayer` offsets), `status "alive"`, `hp = maxHp`, `invulnTimer 2.0`, `slowTimer 0`, `gold += 40`, one `rollSingleChoice`-based card set via `rollUpgradeChoices` pushed to `pendingLevelUps`; keeps `items, synergies, gold, chestsOpened, kills, teamXp, teamLevel, xpToNext, totalKills, elapsed`; re-anchors `tornadoes/briefcases` by removing them (they respawn next tick); `nextEliteAtSec = elapsed + 120`; `phase = config.pauseOnLevelUp ? "levelup" : "playing"`; returns a toast event `Etapa N · <stage name>`.
- Changes the Victory block (step 8): when `bossDefeated && charge >= 1`: `state.stage % 3 === 0` → `phase "victory"` + `win` sfx; else `phase "stageclear"` + `win` sfx + toast `ETAPA N COMPLETĂ!`. `stepSimulation` returns early for `stageclear` like other non-playing phases (no card input).
- `createRunState` sets `baseSeedLabel = seedLabel`.

- [ ] **Step 1: Write failing tests:** stage-1 boss defeated + charge `1` → `phase "stageclear"`; stage-3 → `"victory"`; stage-4 (loop) boss defeated → `"stageclear"`, stage 6 → `"victory"`. **Review Focus 4:** build a state with items/synergies/gold/level, a downed player and arrays populated; `advanceStage` keeps the build, resets the downed player to alive full HP, empties all transient arrays and `groundZones`, changes `seed`, moves the teleporter, makes the player pending a card in solo (`phase "levelup"`), `stage === 2`; calling it from `phase "playing"` is a no-op returning `[]`.
- [ ] **Step 2: Run** `npx vitest run src/game/simulation.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `advanceStage` and the victory/stageclear switch.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — Expected: green. This ends the pure-simulation work: `npm test` should now cover all of spec §5.1, §5.3, §5.4, §5.5 logic.

---

### Task 9: Character rigs (all four) and rig lifecycle

**Files:**
- Create: `src/render/characterModels.ts`
- Modify: `src/render/sosoacaModel.ts` (export its builder body + helpers; keep `createSosoacaModel`, remove nothing), `src/main.ts` (`syncEntities`), `src/render/vfx.ts` (shout text via rig)
- Test: typecheck/build + live browser check (Task 14); add `src/render/characterModels.test.ts` only for pure helpers if any (none required).

**Interfaces:**
- Produces:
  ```ts
  export interface CharacterRig extends SosoacaRig { characterId: CharacterId }
  export function createCharacterRig(characterId: CharacterId, accentColor: string): CharacterRig;
  export function updateCharacterRig(rig: CharacterRig, player: PlayerState, dt: number, elapsed: number): void; // walk, dash roll, i-frame ring, special pose, callout sprite = CHARACTERS[id].special.callout
  export function disposeCharacterRig(rig: CharacterRig): void; // same disposal rules as disposeSosoacaRig
  ```
- `sosoacaModel.ts` exports `buildSosoaca(accent)` (existing body) + `mesh/sphere/limb` helpers; Șoșoacă's right-hand prop becomes a small held leather muzzle (reuse `muzzleMesh`) instead of the Nerf blaster.
- Figurines follow spec §5.2 descriptions (Vadim: black suit, gold lapel pin, white shirt, white-blue striped tie, wide black wrap sunglasses, swept grey hair, black Nokia 1330 with glowing screen; Băsescu: white short-sleeve captain shirt, black epaulettes with 4 gold bars, white peaked cap with gold anchor, whiskey glass with ice, raised decanter during Special; Becali: black coat with emissive gold cross, black beanie, square dark glasses with gold brow bar, grey beard, gold cross in hand). Share toon materials through module-level constants (no per-rig material leaks except `accentRing` and the callout sprite).

- [ ] **Step 1: Implement** the three builders + shared update/dispose; `updateCharacterRig` is the current `updateSosoacaRig` generalised (held-prop swap for the Special pose per character).
- [ ] **Step 2: Wire `main.ts`:** `playerRigs: Map<string, CharacterRig>`; rebuild (dispose old, add new) whenever `rig.characterId !== p.characterId`; `LOCAL_PLAYER_ID` run state is created with `selectedCharacter` (module variable, default `"sosoaca"`), `clearRigs` uses `disposeCharacterRig`.
- [ ] **Step 3: Run** `npm run typecheck && npm run build` — Expected: both exit `0`.

---

### Task 10: VFX for new projectiles, zones, cone, ice/clock orbs

**Files:**
- Modify: `src/render/vfx.ts`
- Test: typecheck/build + live check (Task 14)

**Interfaces:**
- Consumes: `ProjectileKind` additions, `state.groundZones`, `SimEvent` `cone`, `FireballTelegraph.kind`, `PlayerMortarState.kind`.
- Produces: `PROJ_MAT` entries and per-kind scale/rotation in the projectile block: `muzzle` (spinning dark-brown muzzle disc), `nokia` (dark box `0.5×0.14×0.28` tumbling with a bright cyan-green emissive screen face), `whiskey` (amber glass box with pale-blue cube, fast), `cross` (gold cross = two emissive boxes, spinning); a `groundZoneVisuals: Map<number, THREE.Group>` synced from `state.groundZones` (disc + ring, colours `whiskey #ffb347`, `holy #fff2a8`, `toxic #8be04e`, pulsing, removed when the zone disappears, disposed in `clear()`); a `cone` event renders a translucent sector (`CircleGeometry` with `thetaLength = angleRad`, fades `0.35 s`); mortar visual uses an amber glass pot for `kind "whiskey"`; fireball ring/orb colours switch on `fb.kind` (`ice #8fd3ff`, `clock #ffd166`).
- All meshes use shared module-level geometries/materials; per-effect transient materials are disposed like existing shockwaves.

- [ ] **Step 1: Implement** the above.
- [ ] **Step 2: Run** `npm run typecheck && npm run build` — Expected: both exit `0`.

---

### Task 11: Boss rigs, Iliescu model, stage themes

**Files:**
- Create: `src/render/iliescuModel.ts`
- Modify: `src/render/dragonModel.ts`, `src/render/scene.ts`, `src/main.ts`
- Test: typecheck/build + live check

**Interfaces:**
- Produces:
  ```ts
  export interface IliescuRig { root: THREE.Group; halo: THREE.Mesh; callout: THREE.Sprite; ground: THREE.Mesh }
  export function createIliescuRig(): IliescuRig;
  export function updateIliescuRig(rig: IliescuRig, enemy: EnemyState, elapsed: number): void; // halo spins, phase-2 red tint + callout while calloutTimer > 0, transition rise
  export function disposeIliescuRig(rig: IliescuRig): void;
  GameScene.setStageTheme(stage: number): void; // applies getStageConfig(stage): sky uniforms, scene.fog.color, hemisphere + sun colours
  ```
- `dragonModel.ts`: `createDragonRig("iceBoss")` = `ice` palette with golden/cyan frost crown and cyan aura (reuse boss-crown code with new materials), `updateDragonRig` treats `iceBoss` like `boss` for hover/flap; the sky uniform objects in `scene.ts` become fields so `setStageTheme` can mutate them.
- Iliescu model per spec §5.5 (charcoal suit, white collar, burgundy tie, white hair, round warm face, thin wireframe glasses, wide smile, rotating golden clockwork halo + 12 clock ticks on the ground ring). No cigarette packaging or brand text anywhere.
- `main.ts`: enemy rig map holds `DragonRig | IliescuRig` keyed by id (dispatch on `e.kind`, dispose via the matching function), `onAdvanceStage` handler (Task 13 button) calls `advanceStage(state)`, `vfx.clear()`, `chunkRenderer.reset()`, clears enemy rigs, `gameScene.setStageTheme(state.stage)`, `gameScene.resetCamera(0, 0)`, `audio.play("score")`; `resetWorld` also calls `setStageTheme(1)`.

- [ ] **Step 1: Implement** the model, theme method and `main.ts` wiring.
- [ ] **Step 2: Run** `npm run typecheck && npm run build` — Expected: both exit `0`.

---

### Task 12: Audio — sound manifest, new sounds, per-character voice

**Files:**
- Modify: `vite.config.ts`, `src/vite-env.d.ts`, `src/render/audio.ts`, `src/main.ts`, `vitest` config if an alias is needed
- Create: `public/sounds/README.txt`, `src/render/audio.test.ts`
- Test: `src/render/audio.test.ts`

**Interfaces:**
- Produces: Vite plugin exposing `virtual:sound-manifest` → `export const AVAILABLE_SOUNDS: readonly string[]` (file names of `public/sounds/*.mp3`, e.g. `["shout.mp3"]`), watching the folder in dev; `declare module "virtual:sound-manifest"` in `vite-env.d.ts`; a Vitest alias or `vi.mock` so tests can import `audio.ts`.
- `audio.ts`: `SAMPLE_FILES: Partial<Record<SoundName, string>>` (`shout`, `vadim`, `basescu`, `becali`, `iliescu`) — `unlock()` fetches only those whose file is in `AVAILABLE_SOUNDS` and whose response `Content-Type` starts with `audio/`; `play(name)` uses the buffer if loaded else the synth; new synth cases `vadim` (descending sawtooth brass rant), `basescu` (clinking high sines + low warm chord), `becali` (radiant major-fifth bell chord), `iliescu` (deep clock toll + boom), `holy` (bell ping), `glass` (crystal shatter). `SoundEngine.getStatus()` gains `samples: Record<string, "loaded" | "synth">`.
- `main.ts` plays `CHARACTERS[id].special.sound` through the existing `sfx` events (the simulation already emits it, Task 5).
- `README.txt` lists the four optional drop-in files (`vadim.mp3`, `basescu.mp3`, `becali.mp3`, `iliescu.mp3`).

- [ ] **Step 1: Write failing test** `audio.test.ts` (**Review Focus 6**): with `AVAILABLE_SOUNDS = ["shout.mp3"]` mocked and a stubbed `fetch`/`AudioContext`, `unlock()` calls `fetch` exactly once, for `/sounds/shout.mp3`, and never for `vadim.mp3`/`basescu.mp3`/`becali.mp3`/`iliescu.mp3`; `playNow("vadim")` falls back to synth without throwing.
- [ ] **Step 2: Run** `npx vitest run src/render/audio.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** plugin, typings, `audio.ts` changes, README.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run build` — Expected: green; `dist/` contains no references to missing mp3 names beyond the manifest array.

---

### Task 13: HUD — selector, level cards, slots, stage UI, modals

**Files:**
- Modify: `src/render/hud.ts`, `src/style.css`, `src/main.ts`
- Test: typecheck/build + live check; extend `src/copy.test.ts` automatically covers new strings

**Interfaces:**
- `HudCallbacks` gains: `onSelectCharacter(id: CharacterId)`, `onAdvanceStage()`, `onMenu()`.
- Title: 4 character cards (role tag, icon/accent, primary + special names) built from `CHARACTERS`; selecting calls `onSelectCharacter` (main swaps `selectedCharacter`, rebuilds the title-preview run so the 3D preview updates); `onStart` keeps the selected character.
- HUD: stage pill `Etapa N/3 · <name>` (`Etapa N · LOOP` when `stage > 3`); boss bar name from `ENEMY_ARCHETYPES[boss.kind].name` and a `FAZA 2` pill when `bossPhase === 2`; skill slots show `CHARACTERS[id].primary.name` / `special.name` with their icons; item strip split into `Arme (X/4)`, `Pasive (X/4)` and `Duo` chips showing `Lv k` (gold `MAX` at 5) with tooltips from `describeLevel`.
- Level-up modal renders `UpgradeChoice` cards (`item`: `NOU · Lv 1` / `Lv a → Lv b` / `· MAX`, summary + gold milestone pill from `describeLevel`; `synergy`: gold-violet `DUO · SINERGIE` style with both icons; `reserve`: `Fond de Rezervă`, `+40 HP, +5 HP maxim, +35 aur`); 1–3 cards; signature includes `pendingLevelUps.length` and each card key plus current item levels.
- New modals: Stage Clear (`ETAPA N COMPLETĂ!`, stats, button `Treci la Etapa N+1 (+1 upgrade & HP complet)` → `onAdvanceStage`); Victory adds `Loop Infinit (Etapa N+1)` (→ `onAdvanceStage`); Pause, Stage Clear, Victory/Defeat get `Meniu / Personaje` (→ `onMenu`: main calls `resetWorld(currentSeed, "title")`).
- `main.ts`: key handling accepts `Digit1..3` only for indices that exist in `pendingLevelUps[0]`; `Escape` does nothing during `stageclear`.

- [ ] **Step 1: Implement** the above and the CSS (card selector, Duo shimmer, slot pills, stage pill, `FAZA 2` pill).
- [ ] **Step 2: Run** `npm run typecheck && npm test && npm run build` — Expected: green (`copy.test.ts` proves no cedillas).

---

### Task 14: Whole-feature verification and live playtest

**Files:**
- Modify: `docs/superpowers/plans/2026-12-17-politicians-heaven-stage1-5.md` (tick boxes only)
- Test: full suite + live browser

- [ ] **Step 1: Run** `npm run typecheck && npm test && npm run build` — Expected: all exit `0`; report test file/test counts.
- [ ] **Step 2: Live check** (`browser` subagent on `http://127.0.0.1:5174/`, Vite HMR already running, reload once): for each of the 4 characters from the Title selector: start a run, confirm the correct model/name labels in HUD, fire (auto), use Special (`E`), no console/WebGL errors, `data-audio-state="running"`.
- [ ] **Step 3: Live check:** level up until a `Lv` card and slot pills (`Arme x/4`) appear; Duo cards are not reachable on demand without debug flags (none may be added to production code), so their logic is covered by the Task 3/6 unit tests and their card markup by reading the rendered DOM builder; note this explicitly in the report.
- [ ] **Step 4: Live check:** activate the Teleporter, confirm boss bar name and the `Etapa` pill; (optional shortcut: temporarily start the app on stage 2/3 by loading a seed whose Teleporter is close — do not add debug flags to production code).
- [ ] **Step 5: Request one fresh whole-branch reviewer** (`research` subagent, most capable model) to read the spec + diff and report Critical/Important issues (GPU/memory leaks in rig/zone disposal, stale-queue/soft-lock, phase-2 victory bug, Co-op serialisability of new state). Fix findings, re-run Step 1.
- [ ] **Step 6: Report to the owner** in Romanian with verified counts, the optional `.mp3` drop-in filenames, and the remaining deferred items (Stage 2 Co-op, 20:00 mode, deploy).
