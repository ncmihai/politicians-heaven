# Politicians Heaven (Stage 2 — Co-op 1–4 Multiplayer & Menu/Codex UI Redesign) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver authoritative 1–4 player Co-op multiplayer (`server/` using Node + `ws` on port `3010`, targeting `heaven.ncmihai.dev`, with **zero** pause in multiplayer) alongside a full UI redesign (unobstructed Main Menu, Single Player 3D `←`/`→` character showcase, Multiplayer room browser & lobby, persistent Setări modal, and *20 Minutes Till Dawn*-style Iteme/Codex modal).

**Architecture:** The existing deterministic `src/game/simulation.ts` runs untouched at `60 Hz` inside a pure, socket-abstracted `server/roomManager.ts` wrapped by a thin Node + `ws` entrypoint (`server/index.ts`, with `perMessageDeflate` level `1`). Compact render-only DTO snapshots (`src/net/protocol.ts`) broadcast at `20 Hz` (single shared `JSON.stringify` per room; zero `activeChunks` over the wire), while the browser connects lazily via native `WebSocket` (`src/net/roomClient.ts`), regenerates `5×5` chunks deterministically using locked `worldPlayerCount`, and runs local movement prediction + remote interpolation (`src/net/sync.ts`). Menu screens, settings, and Codex live in a dedicated `src/render/menuUi.ts`, leaving `src/render/hud.ts` focused on in-game HUD, non-blocking Co-op level-up strip, live Co-op pause overlay, and revive indicators.

**Tech Stack:** Vite 6, TypeScript (strict + `noUncheckedIndexedAccess`), Three.js `0.160.0`, Vitest 3, Node 22, `ws` (+ `@types/ws`, `tsx`, `esbuild` bundled with Vite). Zero new runtime dependencies in the browser bundle.

**Spec:** `docs/superpowers/specs/2026-12-17-politicians-heaven-stage2-design.md` (read alongside this plan).

## Global Constraints

- **Repo & commit boundary:** All edits live inside `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven`. Do **not** touch `cumsevoteaza` (CSP `connect-src` update is deferred to the deploy step per spec §5.8), `jocuri_cumvoteaza`, or `BC250:~/projects/dragon-arena`. Do **not** run `git commit` or `git push` until the owner explicitly asks.
- **Dependencies:** Add only `ws` (`dependencies`) and `@types/ws`, `tsx` (`devDependencies`). Never import `ws` or `node:*` inside `src/game/`, `src/net/`, `src/render/`, or `src/main.ts`.
- **Simulation purity:** `src/game/` stays strictly free of `three`, DOM, Web Audio, `ws`, and `node:*` imports.
- **Zero pause in Multiplayer:** No `ClientMessage` may pause an active multiplayer run; pressing `Esc` (or unlocking pointer lock in TPS) in Co-op toggles only `localPauseOpen` while `state.phase` and the server keep running.
- **Subpath safety:** Preserve `base: "./"` in `vite.config.ts`, relative `sounds/${filename}` in `src/render/audio.ts`, and relative `../fonts/*.woff2` in `src/style.css`.
- **Diacritics & XSS:** Romanian copy uses comma-below diacritics (`ș`, `ț`, `Ș`, `Ț`, `ă`, `â`, `î`), zero legacy cedillas (`ş`, `ţ`, `Ş`, `Ţ`). All user-supplied strings (`playerName`, `roomName`, `seed`, `hostName`, member names, error text) are sanitized server-side and rendered strictly via `textContent`.
- **Typecheck coverage:** `npm run typecheck` runs both `tsc --noEmit` and `tsc -p tsconfig.server.json --noEmit` (where `tsconfig.server.json` includes `["server", "src/game", "src/net/protocol.ts"]`, excludes `["**/*.test.ts"]`, and sets `types: ["node"]`).
- **Keep `dist-server` gitignored** and keep the existing Vite dev server (`127.0.0.1:5174`) undisturbed during testing.

## Review Focus

1. **Corrupted / hostile `localStorage` and storage exceptions:** `loadSettings` returns valid `DEFAULT_SETTINGS` on invalid JSON, `NaN`, out-of-range numbers (`masterVolume: 99`, `mouseSensitivity: -2`), unknown `defaultCamera`, control chars or `>16`-char `playerName`, and never throws when `getItem`/`setItem` raises `SecurityError`/`QuotaExceededError` *(pinned in Task 2)*.
2. **Mid-run disconnect must not shift chunk chest slots/IDs:** Dropping from 4 players to 1 keeps `RunState.worldPlayerCount` locked across both the current stage and `advanceStage`, matching deterministic `generateChunk(seed, cx, cz, worldPlayerCount)` on the client *(pinned in Task 1)*.
3. **Edge-triggered input loss & malformed / rate-limited frames:** `dash`, `megaphone`, `interact`, or `pickCardIndex` sent on one input packet and cleared on a second packet arriving before the next `60 Hz` tick stays latched until `tickAll` consumes it (then clears); malformed JSON, `NaN`/`Infinity`, invalid `pickCardIndex`, or `>75` inputs/sec never crash `RoomManager` or corrupt `RunState` *(pinned in Task 4)*.
4. **Host disconnect while Lobby or Victory/Defeat/StageClear is open + XSS names:** Disconnecting the host promotes the next remaining member immediately (enabling their host actions in `HudController` even when the end modal is already open); HTML/script payloads and control chars in player/room/seed names never inject markup *(pinned in Tasks 4, 9, and 10)*.
5. **Out-of-order snapshots, reconciliation snap vs. blend & opened chest sync:** `applySnapshot` ignores stale `snapshot.tick <= sync.lastTick` on the same stage, discards acknowledged inputs (`seq <= lastInputSeq`), smoothly blends small errors while snapping immediately on stage change or error `≥ 3.0 u`, snaps remote entities jumping `> 8.0 u`, and preserves `openedChestIds` on deterministically regenerated `5×5` chunks *(pinned in Task 6)*.

---

### Task 1: Dependencies, Server Build/Typecheck Config & `worldPlayerCount` Invariant

**Files:**
- Modify: `package.json:7-23`
- Create: `tsconfig.server.json`
- Modify: `.gitignore:1-5`
- Modify: `src/copy.test.ts:17-29`
- Modify: `src/game/types.ts:341-355`
- Modify: `src/game/simulation.ts:41-50,130-145,200-215`
- Test: `src/game/simulation.test.ts`

**Interfaces:**
- Produces:
  - `RunState.worldPlayerCount: number` (in `src/game/types.ts`)
  - `export const PLAYER_RADIUS = 0.72` (in `src/game/simulation.ts`)
  - `export const DASH_SPEED = 19.5` (in `src/game/simulation.ts`)
  - `export const REVIVE_DURATION = 3.0` (in `src/game/simulation.ts`)
  - `package.json` scripts: `dev:server`, `build:server`, `start:server`, `typecheck`

- [x] **Step 1: Install server dependencies and configure `package.json`, `tsconfig.server.json`, `.gitignore`**

Run: `npm install ws && npm install -D @types/ws tsx`
Update `package.json` scripts:
- `"typecheck": "tsc --noEmit && tsc -p tsconfig.server.json --noEmit"`
- `"dev:server": "tsx watch server/index.ts"`
- `"build:server": "esbuild server/index.ts --bundle --platform=node --format=esm --target=node22 --packages=external --outfile=dist-server/index.mjs"`
- `"start:server": "node dist-server/index.mjs"`
Add `dist-server` under `dist` in `.gitignore`.
Create `tsconfig.server.json` extending `./tsconfig.json` with `compilerOptions: { "lib": ["ES2022"], "types": ["node"], "noEmit": true }`, `include: ["server", "src/game", "src/net/protocol.ts"]`, `exclude: ["**/*.test.ts"]`.
Update `src/copy.test.ts` to also walk `server/` when `existsSync(path.join(root, "server"))` is true.

- [x] **Step 2: Write the failing test in `src/game/simulation.test.ts` (Review Focus 2)**

Add a `describe("worldPlayerCount lock", ...)` test:
```ts
it("locks worldPlayerCount across mid-run disconnects and advanceStage so chunk chest layouts stay identical", () => {
  const roster = [
    { id: "p1", name: "A" },
    { id: "p2", name: "B" },
    { id: "p3", name: "C" },
    { id: "p4", name: "D" },
  ];
  const s = createRunState("lock-seed", roster);
  expect(s.worldPlayerCount).toBe(4);
  removePlayer(s, "p2");
  removePlayer(s, "p3");
  removePlayer(s, "p4");
  expect(s.worldPlayerCount).toBe(4);
  // Move p1 to a fresh far chunk and confirm generated chests match playerCount=4, not 1
  s.players.p1!.x = 320;
  s.players.p1!.z = 320;
  stepSimulation(s, { p1: { seq: 1, moveX: 0, moveZ: 0, aimX: 320, aimZ: 321, fire: false, megaphone: false, dash: false, interact: false } }, 1 / 60);
  const key = "10,10";
  expect(s.activeChunks[key]!.chests).toEqual(generateChunk(s.seed, 10, 10, 4).chests);
  s.phase = "stageclear";
  advanceStage(s);
  expect(s.worldPlayerCount).toBe(4);
});
```

- [x] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/game/simulation.test.ts`
Expected: FAIL (`worldPlayerCount` is `undefined`).

- [x] **Step 4: Implement `worldPlayerCount` and export physics constants**

In `src/game/types.ts`, add `worldPlayerCount: number;` to `RunState` right after `baseSeedLabel`.
In `src/game/simulation.ts`:
- Export `PLAYER_RADIUS`, `DASH_SPEED`, and `REVIVE_DURATION`.
- In `createRunState`, set `worldPlayerCount: Math.max(1, playerOrder.length)`.
- In `syncActiveChunks`, replace `const playerCount = Math.max(1, state.playerOrder.length);` with `const playerCount = Math.max(1, state.worldPlayerCount);`.
- Confirm `advanceStage` leaves `state.worldPlayerCount` unchanged.

- [x] **Step 5: Verify**

Run: `npx vitest run src/game/simulation.test.ts src/copy.test.ts && npm run typecheck`
Expected: PASS, 0 TS errors (both `tsconfig.json` and `tsconfig.server.json`).

---

### Task 2: Persistent Game Settings (`src/game/settings.ts`)

**Files:**
- Create: `src/game/settings.ts`
- Create: `src/game/settings.test.ts`

**Interfaces:**
- Produces:
  - `export const SETTINGS_STORAGE_KEY = "ph_settings_v1"`
  - `export interface GameSettings { masterVolume: number; muted: boolean; defaultCamera: "iso" | "tps"; mouseSensitivity: number; defaultAutoFire: boolean; threatBleed: boolean; screenShake: boolean; playerName: string }`
  - `export const DEFAULT_SETTINGS: Readonly<GameSettings>` (`masterVolume: 0.78`, `muted: false`, `defaultCamera: "iso"`, `mouseSensitivity: 1.0`, `defaultAutoFire: true`, `threatBleed: true`, `screenShake: true`, `playerName: "Candidat"`)
  - `export interface SettingsStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }` *(DOM-free so `tsconfig.server.json` compiles `src/game/` without `lib: ["DOM"]`)*
  - `export function sanitizePlayerName(raw: unknown, fallback?: string): string`
  - `export function sanitizeSettings(raw: unknown): GameSettings`
  - `export function loadSettings(storage?: Pick<SettingsStorage, "getItem"> | null): GameSettings`
  - `export function saveSettings(settings: GameSettings, storage?: Pick<SettingsStorage, "setItem"> | null): boolean`

- [x] **Step 1: Write the failing test in `src/game/settings.test.ts` (Review Focus 1)**

Test assertions:
- `sanitizeSettings(null)` and `sanitizeSettings({})` equal `DEFAULT_SETTINGS`.
- `sanitizeSettings({ masterVolume: 99, mouseSensitivity: -2, defaultCamera: "vr", muted: "yes", defaultAutoFire: 0, playerName: "  Ion\u0000\n   Popescu123456789 " })` yields `masterVolume: 1`, `mouseSensitivity: 0.5`, `defaultCamera: "iso"`, `muted: false`, `defaultAutoFire: true`, `playerName: "Ion Popescu12345"` (length 16).
- `sanitizeSettings({ masterVolume: Number.NaN, mouseSensitivity: Number.POSITIVE_INFINITY, playerName: "\t\u0007  " })` yields `masterVolume: 0.78`, `mouseSensitivity: 1.0`, `playerName: "Candidat"`.
- `loadSettings({ getItem: () => "{bad json" })` returns `DEFAULT_SETTINGS`.
- `loadSettings({ getItem: () => { throw new Error("SecurityError"); } })` returns `DEFAULT_SETTINGS` without throwing.
- `saveSettings(DEFAULT_SETTINGS, { setItem: () => { throw new Error("QuotaExceededError"); } })` returns `false` without throwing; a writable stub persists under `SETTINGS_STORAGE_KEY` and round-trips via `loadSettings`.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/game/settings.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `src/game/settings.ts`**

Pure module (zero `three`/`node:*`; default `storage` resolves via `typeof globalThis !== "undefined" && "localStorage" in globalThis ? globalThis.localStorage : null` inside `try/catch`). `sanitizePlayerName` strips `[\u0000-\u001f\u007f]`, collapses whitespace to single spaces, trims, slices to `16` chars, and falls back to `"Candidat"` when empty. `sanitizeSettings` checks `typeof === "number" && Number.isFinite(v)` before clamping (`masterVolume` `0..1`, `mouseSensitivity` `0.5..2.0`), checks strict `=== "iso" || === "tps"`, and strict `typeof === "boolean"`.

- [x] **Step 4: Verify**

Run: `npx vitest run src/game/settings.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 3: Compact Wire Protocol & Snapshot Packing (`src/net/protocol.ts`)

**Files:**
- Create: `src/net/protocol.ts`
- Create: `src/net/protocol.test.ts`

**Interfaces:**
- Consumes: `src/game/types.ts` (`CharacterId`, `EnemyKind`, `EnemyState`, `FireballTelegraph`, `GroundZoneKind`, `GroundZoneState`, `ItemId`, `PlayerInput`, `PlayerMortarState`, `PlayerState`, `PlayerStatus`, `ProjectileKind`, `ProjectileState`, `RunPhase`, `RunState`, `SimEvent`, `SynergyId`, `TeleporterState`, `UpgradeChoice`, `BriefcaseState`, `TornadoState`, `DropState`), `src/game/items.ts` (`emptyItemBag`)
- Produces:
  - `export const PROTOCOL_VERSION = "0.2.0"`
  - `export interface RoomSummary { code: string; name: string; hostName: string; playerCount: number; maxPlayers: 4 }`
  - `export interface LobbyMember { id: string; name: string; characterId: CharacterId; slot: 0 | 1 | 2 | 3; accentColor: string; ready: boolean; isHost: boolean }`
  - `export interface LobbySnapshot { code: string; name: string; hostId: string; isPublic: boolean; seed: string; status: "lobby" | "playing"; members: LobbyMember[] }`
  - Slim DTOs (`NetPlayer`, `NetEnemy`, `NetProjectile`, `NetDrop`, `NetBriefcase`, `NetTornado`, `NetMortar`, `NetFireball`, `NetGroundZone`, `NetSnapshot`) with short keys matching every field read by `characterModels.ts`, `sosoacaModel.ts`, `dragonModel.ts`, `iliescuModel.ts`, `vfx.ts`, `hud.ts`, `main.ts`, and `sync.ts`:
    - `NetEnemy`: `id, k (kind), x, z, vx, vz, y (yaw), hp, mh (maxHp), r (radius), s (scale)` + optional nonzero/boss fields `hf (hitFlashTimer), st (stunTimer), sl (slowTimer), co (corruptedTimer), bp (bossPhase if 2), pt (phaseTransitionTimer), ct (calloutTimer), bg (bossChargeTimer), bt (bossChargeTelegraph)`.
    - `NetDrop`: `id, k ("xp" | "gold"), x, z, v (value)` (note `vfx.ts:355` reads `d.value >= 30`).
    - `NetProjectile`: `id, k (kind), x, z, vx, vz`.
    - `NetBriefcase`: `id, o (ownerId), a (angle), x, z`.
    - `NetTornado`: `id, o (ownerId), x, z, a (angle)`.
    - `NetMortar`: `id, k? ("sarma" | "whiskey"), sx, sz, tx, tz, r, e (elapsed), fd (flightDuration)`.
    - `NetFireball`: `id, k? ("fire" | "ice" | "clock"), sx, sz, tx, tz, r, e (elapsed), td (telegraphDuration), fd (flightDuration), b? (1 if fromBoss)`.
    - `NetGroundZone`: `id, k (GroundZoneKind), x, z, r, rem (remaining), dur (duration)`.
    - `NetPlayer`: `id, n (name), c (characterId), sl (slot), ac (accentColor), x, z, vx, vz, y (yaw), hp, mh (maxHp), bm (bonusMaxHp), st (status), rp (reviveProgress), g (gold), co (chestsOpened), ki (kills), it (Partial<Record<ItemId, number>> omitting 0s), sy (SynergyId[]), pl (UpgradeChoice[][]), fc, mc, ma, dc, dt, dx, dz, iv, hf, slt, slf, seq (lastInputSeq)`.
    - `NetSnapshot`: `seed, seedLabel, baseSeedLabel, worldPlayerCount, stage, phase, elapsed, tick, hostId, playerOrder, players: NetPlayer[], teamXp, teamLevel, xpToNext, totalKills, enemies: NetEnemy[], projectiles: NetProjectile[], fireballs: NetFireball[], tornadoes: NetTornado[], briefcases: NetBriefcase[], mortars: NetMortar[], groundZones: NetGroundZone[], drops: NetDrop[], openedChestIds: string[], teleporter: TeleporterState`.
  - `export type ClientMessage` and `export type ServerMessage` (exact union from spec §5.5; **no** pause message).
  - `export function round2(v: number): number`
  - `export function packSnapshot(state: RunState, hostId: string): NetSnapshot`
  - `export function unpackPlayer(np: NetPlayer): PlayerState`
  - `export function unpackEnemy(ne: NetEnemy): EnemyState`
  - `export function unpackSnapshotEntities(snap: NetSnapshot): Pick<RunState, "players" | "enemies" | "projectiles" | "fireballs" | "tornadoes" | "briefcases" | "mortars" | "groundZones" | "drops" | "openedChestIds">`

- [x] **Step 1: Write the failing test in `src/net/protocol.test.ts`**

Test assertions:
- `round2(1.236)` → `1.24`, `round2(-0.001)` → `0` (avoid `-0`).
- `packSnapshot` omits `activeChunks`, `rngState`, `chests`, `hitEnemyIds`, `hitCooldowns`, and zero-level item keys; preserves `worldPlayerCount`, `openedChestIds`, `enemy.calloutTimer`, `enemy.bossPhase`, `drop.value`, `fireball.kind`, `mortar.kind`, and rounds coordinates to 2 decimals.
- `unpackPlayer` and `unpackSnapshotEntities` reconstruct full `PlayerState` (all 16 `ItemId` keys populated via `emptyItemBag()`, defaulting omitted cooldowns to `0`) and `EnemyState` / `ProjectileState` / `DropState` / `FireballTelegraph` / `PlayerMortarState` / `GroundZoneState` with exact rendered values.
- **Bandwidth budget regression test:** construct a `RunState` with 4 players, `120` enemies (distinct coords/ids), `180` drops, `40` projectiles, `6` briefcases, `4` fireballs, `4` mortars, `4` ground zones; assert `Buffer.byteLength(json) <= 28_000` and `deflateRawSync(json, { level: 1 }).byteLength <= 7_500` (using `node:zlib` in the test only).

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/net/protocol.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `src/net/protocol.ts`**

Pure TypeScript (zero `node:*`, zero `three`, zero DOM). In `round2`, return `const r = Math.round(v * 100) / 100; return r === 0 ? 0 : r;`. Omit optional zero/false fields (`hf`, `st`, `sl`, `co`, `bp`, `pt`, `ct`, `bg`, `bt`, `b`) from `NetEnemy`/`NetFireball` to keep raw JSON compact.

- [x] **Step 4: Verify**

Run: `npx vitest run src/net/protocol.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 4: Pure Authoritative Room Manager (`server/roomManager.ts`)

**Files:**
- Create: `server/roomManager.ts`
- Create: `server/roomManager.test.ts`

**Interfaces:**
- Consumes: `src/game/characters.ts` (`CHARACTERS`), `src/game/simulation.ts` (`PLAYER_ACCENT_COLORS`, `advanceStage`, `createRunState`, `removePlayer`, `stepSimulation`), `src/game/settings.ts` (`sanitizePlayerName`), `src/game/types.ts` (`CharacterId`, `PlayerInput`, `RunState`, `SimEvent`), `src/net/protocol.ts` (`ClientMessage`, `LobbySnapshot`, `PROTOCOL_VERSION`, `RoomSummary`, `ServerMessage`, `packSnapshot`)
- Produces:
  - `export const MAX_ROOMS = 24`
  - `export const MAX_PLAYERS = 4`
  - `export const TICK_HZ = 60`
  - `export const SNAPSHOT_EVERY_N_TICKS = 3`
  - `export const MAX_INPUTS_PER_SEC = 75`
  - `export const IDLE_LOBBY_TIMEOUT_MS = 10 * 60 * 1000`
  - `export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"`
  - `export interface ClientSocket { send(data: string): void; close(code?: number, reason?: string): void }`
  - `export class RoomManager` with methods:
    - `constructor(rng?: () => number)`
    - `handleConnect(socket: ClientSocket, nowMs?: number): string` (returns assigned client id; sends `welcome`)
    - `handleRawMessage(clientId: string, raw: string, nowMs?: number): void`
    - `handleDisconnect(clientId: string, nowMs?: number): void`
    - `tickAll(nowMs: number): void`
    - `getStats(): { rooms: number; players: number }`

- [x] **Step 1: Write the failing test in `server/roomManager.test.ts` (Review Focus 3 & 4)**

Use a tiny `makeFakeSocket()` helper recording `sent: string[]` (parsed as `ServerMessage[]`). Cover:
- Connect sends `{ type: "welcome", serverVersion: PROTOCOL_VERSION }`.
- `create_room` (public vs private), `list_rooms` exposes only public lobbies (not private, not `"playing"`), sanitizes HTML/control chars and truncates names (`playerName` 16, `roomName` 24).
- `join_room` uppercases code (`"abcd"` → `"ABCD"`), rejects unknown (`"Cod inexistent"`), full (`MAX_PLAYERS = 4`, `"Camera e plină"`), and already-started (`"Meciul a început deja"`).
- `MAX_ROOMS = 24` enforced (25th `create_room` emits `error`).
- `set_character`, `set_ready`, `set_seed` (guest rejected/ignored), `start_game`:
  - Solo host (`1/1`) can start immediately and receives `game_started` (`snapshot.worldPlayerCount === 1`, `pauseOnLevelUp: false`).
  - With 2 players, `start_game` before guest is ready emits `error`; after guest `set_ready: true`, both receive `game_started` (`worldPlayerCount === 2`).
- **Edge-triggered latching & rate limit (Review Focus 3):**
  - Sending `{ dash: true, megaphone: true, interact: true, pickCardIndex: 1 }` followed immediately by `{ dash: false, megaphone: false, interact: false }` before `tickAll` latches those flags so `tickAll` consumes them (assert `player.dashTimer > 0` after 1 tick) and clears them on the subsequent tick.
  - Malformed JSON (`"{nope"`), unknown message `type: "pause"`, `NaN`/`Infinity` `moveX`/`aimX`, `pickCardIndex: 9`, and 100 input packets in 100 ms (excess above `75` dropped) do not throw or produce `NaN` in `snapshot`.
- **Snapshot cadence & shared serialization:** 3 calls to `tickAll` emit `snapshot` once on tick 3 (and the exact same JSON string is sent to all room sockets); a `phase` or `stage` transition pushes `snapshot` immediately even on tick 1.
- **`host_action`:** `advance_stage` (when `stageclear`/`victory`), `restart_same_seed`, `new_run`, `return_lobby` (resets guests' `ready` to `false`, broadcasts `room_state`, re-lists public room); guest `host_action` is ignored.
- **Disconnect & host transfer (Review Focus 4):**
  - Host disconnecting in lobby promotes guest to `hostId` (`isHost: true`, `ready: true`) and broadcasts updated `room_state` + `room_list` (not sent to sockets inside `"playing"` rooms).
  - Host disconnecting during `"playing"` removes them from `RunState`, promotes guest to `hostId`, and allows the new host to run `host_action`.
  - Last member disconnecting deletes the room.
- **Idle lobby eviction:** Lobby untouched for `> IDLE_LOBBY_TIMEOUT_MS` is removed by `tickAll` and emits `error` to remaining members.
- **`ping` → `pong`** echoes `t`.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/roomManager.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `server/roomManager.ts`**

Keep input handling deterministic and exception-safe. Sanitize `roomName` with `sanitizePlayerName` helper generalized to `sanitizeLabel(raw, maxLen, fallback)` (reuse `sanitizePlayerName` for `playerName`!). Track `inputWindowStartMs` + `inputCount` per client; reset every `1000 ms`, dropping inputs beyond `MAX_INPUTS_PER_SEC` (still allowing `ping`/`leave_room`). On `start_game` / `restart_same_seed` / `new_run`, construct `createRunState(seed, roster, { pauseOnLevelUp: false })` and broadcast a single `JSON.stringify({ type: "game_started", ... })` (per-socket only because `youId` differs, only once per match start). On `tickAll`, accumulate `SimEvent[]`, serialize `snapshot` once via `JSON.stringify`, and send the identical string to all room sockets. Broadcast `room_list` to connected clients whose `roomCode` is `null` or refers to a `"lobby"` room (never `"playing"`).

- [x] **Step 4: Verify**

Run: `npx vitest run server/roomManager.test.ts src/copy.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 5: Node WebSocket Server Entrypoint & BC250 Deploy Files

**Files:**
- Create: `server/index.ts`
- Create: `server/index.test.ts`
- Create: `server/deploy/politicians-heaven.service`
- Create: `server/deploy/README.md`

**Interfaces:**
- Consumes: `server/roomManager.ts` (`RoomManager`, `TICK_HZ`)
- Produces:
  - `export interface GameServerOptions { host?: string; port?: number; allowedOrigins?: string[] }`
  - `export interface RunningGameServer { port: number; close(): Promise<void> }`
  - `export function startGameServer(opts?: GameServerOptions): Promise<RunningGameServer>`
  - `export const DEFAULT_ALLOWED_ORIGINS: readonly string[]`
  - Auto-starts when invoked as the CLI entrypoint (reading `PORT` default `3010`, `HOST` default `127.0.0.1`, `ALLOWED_ORIGINS` CSV).

- [x] **Step 1: Write the failing test in `server/index.test.ts`**

Using `WebSocket` from `ws` and `fetch` against `startGameServer({ host: "127.0.0.1", port: 0, allowedOrigins: ["http://127.0.0.1:5174"] })` (always closing in `afterEach`):
- `GET http://127.0.0.1:${port}/health` returns `200` with `{ ok: true, rooms: 0, players: 0 }` and numeric `uptimeSec`.
- Connecting with allowed `Origin: http://127.0.0.1:5174` receives `welcome`, increments `/health` `players` to `1`, and `ping` returns `pong`.
- Connecting with disallowed `Origin: https://evil.example` is rejected (connection `error` / non-101 handshake).
- `close()` shuts down cleanly with zero hanging timers.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/index.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `server/index.ts` and `server/deploy/{politicians-heaven.service,README.md}`**

In `server/index.ts`:
- `DEFAULT_ALLOWED_ORIGINS = ["https://cumvoteaza.ncmihai.dev", "https://heaven.ncmihai.dev", "http://localhost:5174", "http://127.0.0.1:5174", "http://localhost:4173", "http://127.0.0.1:4173", "http://localhost:3000"]`.
- `http.createServer` serving `GET /health` (`200`, `application/json`, `Cache-Control: no-store`) and `404` otherwise.
- `new WebSocketServer({ server, maxPayload: 4096, perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 1 } }, verifyClient })` — allow when `!origin` (same-host CLI/health tools) or `allowedSet.has(origin)`.
- `30_000 ms` ping/pong reaper using an `isAlive` `WeakMap<WebSocket, boolean>`.
- Drift-compensating fixed-timestep accumulator (`stepMs = 1000 / TICK_HZ`, `setInterval(..., 8)` or `Math.floor(stepMs)` using `performance.now()` delta, executing at most `3` `manager.tickAll(now)` ticks per wake-up so stalls never spiral).
- In entrypoint block (`process.argv[1]` matching `fileURLToPath(import.meta.url)`), wire `SIGINT`/`SIGTERM` to `close()`.
In `server/deploy/politicians-heaven.service`: user-level `systemd` unit (`~/.config/systemd/user/politicians-heaven.service`, `WorkingDirectory=%h/projects/politicians-heaven`, `Environment=NODE_ENV=production`, `Environment=HOST=127.0.0.1`, `Environment=PORT=3010`, `ExecStart=/usr/bin/node dist-server/index.mjs` with comment to check `which node` if using `nvm`, `Restart=always`, `RestartSec=2`, `NoNewPrivileges=true`, no `ProtectHome=true`, `[Install] WantedBy=default.target`).
In `server/deploy/README.md`: step-by-step setup on BC250 (`ncm`, `npm ci && npm run build:server`, `XDG_RUNTIME_DIR=/run/user/1000 systemctl --user enable --now politicians-heaven.service`, `loginctl enable-linger ncm`, `curl http://127.0.0.1:3010/health`, `PORTS.md` entry `3010`), plus **both** `/etc/cloudflared/config.yml` ingress rule (`hostname: heaven.ncmihai.dev` → `service: http://127.0.0.1:3010`) and Cloudflare Zero Trust Dashboard Public Hostname instructions, plus update commands.

- [x] **Step 4: Verify**

Run: `npx vitest run server/index.test.ts && npm run build:server && npm run typecheck`
Expected: PASS, `dist-server/index.mjs` created cleanly, 0 TS errors.

---

### Task 6: Client Snapshot Sync, Prediction & Interpolation (`src/net/sync.ts`)

**Files:**
- Create: `src/net/sync.ts`
- Create: `src/net/sync.test.ts`

**Interfaces:**
- Consumes: `src/game/collision.ts` (`moveCircleSubstepped`), `src/game/items.ts` (`computePlayerStats`), `src/game/simulation.ts` (`DASH_SPEED`, `PLAYER_RADIUS`), `src/game/types.ts` (`Collider`, `PlayerInput`, `RunState`), `src/game/worldGen.ts` (`chunkKey`, `generateChunk`, `worldToChunk`), `src/net/protocol.ts` (`NetSnapshot`, `unpackSnapshotEntities`)
- Produces:
  - `export interface CoopSyncState { lastTick: number; lastStage: number; pendingInputs: PlayerInput[]; authX: number; authZ: number; errX: number; errZ: number; remoteTargets: Map<string, { x: number; z: number; yaw: number }>; enemyTargets: Map<number, { x: number; z: number; yaw: number }> }`
  - `export function createCoopSyncState(): CoopSyncState`
  - `export function resetCoopSync(sync: CoopSyncState): void`
  - `export function recordLocalInput(sync: CoopSyncState, input: PlayerInput): void` (caps buffer at `90` entries)
  - `export function applySnapshot(state: RunState, sync: CoopSyncState, snapshot: NetSnapshot, localPlayerId: string): { accepted: boolean; stageChanged: boolean; pendingDropped: boolean }`
  - `export function stepCoopPrediction(state: RunState, sync: CoopSyncState, dt: number, localPlayerId: string, input: PlayerInput): void`
  - `export function stepCoopInterpolation(state: RunState, sync: CoopSyncState, dt: number, localPlayerId: string): void`

- [x] **Step 1: Write the failing test in `src/net/sync.test.ts` (Review Focus 5)**

Test assertions:
- `applySnapshot` rejects stale `snapshot.tick <= sync.lastTick` on the same stage (`accepted: false`).
- `applySnapshot` rebuilds `5×5` (`25`) `activeChunks` deterministically around the local player using `snapshot.worldPlayerCount`, preserves cached chunks on subsequent snapshots, unloads chunks outside `5×5`, and marks chests in `snapshot.openedChestIds` as `opened: true`.
- Reconciliation: record 3 forward inputs (`seq 1, 2, 3`); apply snapshot with `lastInputSeq: 1` → `pendingInputs` drops `seq 1`, keeps `2, 3`; replays `2, 3` from server position; for error `< 3.0 u`, records smooth `(errX, errZ)` offset which shrinks toward `0` over `stepCoopInterpolation`; for error `≥ 3.0 u` or `stageChanged: true`, snaps `(errX, errZ)` to `(0, 0)` immediately (`stageChanged: true` clears `pendingInputs` and `activeChunks`).
- Remote players & enemies: moves `≤ 8.0 u` interpolate smoothly toward target via `1 - Math.exp(-15 * dt)`; jumps `> 8.0 u` snap immediately.
- Projectiles advance by `(vx * dt, vz * dt)`, mortars & fireballs advance `elapsed` by `dt` during `stepCoopInterpolation`.
- `pendingDropped` is `true` when `local.pendingLevelUps.length` shrinks on the same stage.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/net/sync.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `src/net/sync.ts`**

Reuse `moveCircleSubstepped` + `computePlayerStats` + `PLAYER_RADIUS` + `DASH_SPEED` + `DASH_DURATION` inside a shared internal `predictPlayerMove(p, input, dt, stats, colliders)` helper (used by both `stepCoopPrediction` and `applySnapshot` replay, matching `simulation.ts:996-1032` normalization, dash trigger/velocity, `slowTimer`, and alive check). Keep `sync.authX/authZ` as the un-offset predicted position so `errX/errZ` visual smoothing (`Math.exp(-14 * dt)`) never drifts the prediction anchor; write `local.x = sync.authX + sync.errX`, `local.z = sync.authZ + sync.errZ` for rendering/HUD. Use shortest-angle delta for `yaw` interpolation. Collect local `Collider[]` from `state.activeChunks` (3×3 or 5×5 around local player).

- [x] **Step 4: Verify**

Run: `npx vitest run src/net/sync.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 7: Lazy Browser WebSocket Client (`src/net/roomClient.ts`)

**Files:**
- Create: `src/net/roomClient.ts`
- Create: `src/net/roomClient.test.ts`

**Interfaces:**
- Consumes: `src/net/protocol.ts` (`ClientMessage`, `ServerMessage`)
- Produces:
  - `export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "offline"`
  - `export interface RoomClientCallbacks { onMessage: (msg: ServerMessage) => void; onStatusChange: (status: ConnectionStatus, latencyMs: number | null) => void; onUnexpectedClose?: () => void }`
  - `export function resolveServerUrl(envUrl?: string, isDev?: boolean): string` (`envUrl?.trim() || (isDev ? "ws://127.0.0.1:3010" : "wss://heaven.ncmihai.dev")`)
  - `export function formatHostLabel(url: string): string` (returns `new URL(url).host`, fallback `url`)
  - `export class RoomClient` with `constructor(cb: RoomClientCallbacks, url?: string, wsCtor?: typeof WebSocket)`, `connect()`, `disconnect()`, `retry()`, `send(msg: ClientMessage): boolean`, `getStatus(): ConnectionStatus`, `getHostLabel(): string`, `getLatencyMs(): number | null`

- [x] **Step 1: Write the failing test in `src/net/roomClient.test.ts`**

Using a fake `WebSocket` constructor and `vi.useFakeTimers()`:
- `resolveServerUrl("", true)` → `"ws://127.0.0.1:3010"`, `resolveServerUrl("", false)` → `"wss://heaven.ncmihai.dev"`, `resolveServerUrl("wss://custom.dev ", false)` → `"wss://custom.dev"`.
- `formatHostLabel("ws://127.0.0.1:3010")` → `"127.0.0.1:3010"`, `formatHostLabel("wss://heaven.ncmihai.dev")` → `"heaven.ncmihai.dev"`.
- Constructing `RoomClient` does **not** open a socket until `connect()` is called.
- On open, transitions `"connecting"` → `"connected"`, sends `list_rooms`, starts `10_000 ms` `ping` timer, updates `latencyMs` on `pong`, ignores malformed incoming JSON.
- On repeated unexpected closes while never succeeding, retries after `1500 ms`, `3000 ms`, `6000 ms`, then enters `"offline"` (stops retrying); `retry()` resets attempts and reconnects.
- `disconnect()` closes socket intentionally (no reconnect, no `onUnexpectedClose`, status `"disconnected"`).

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/net/roomClient.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `src/net/roomClient.ts`**

Zero external deps; default `url` calls `resolveServerUrl(import.meta.env.VITE_MP_SERVER_URL, import.meta.env.DEV)`. Add small jitter only when not using exact base delays? Keep exact `[1500, 3000, 6000]` delays so reconnect timing is predictable and tests are deterministic. Reset backoff attempt counter to `0` on `onopen`. Fire `onUnexpectedClose` once when a `"connected"` socket closes unexpectedly.

- [x] **Step 4: Verify**

Run: `npx vitest run src/net/roomClient.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 8: Renderer Extensions (`audio.ts`, `scene.ts`, `characterModels.ts`)

**Files:**
- Modify: `src/render/audio.ts:33-85,161-175`
- Modify: `src/render/audio.test.ts`
- Modify: `src/render/scene.ts:85-95,159-165,237-248`
- Modify: `src/render/characterModels.ts:15-27,298-318`

**Interfaces:**
- Consumes: `src/game/simulation.ts` (`REVIVE_DURATION`), `src/render/materials.ts` (`SHARED_GEO`, `makeTextSprite`)
- Produces:
  - `SoundEngine.setVolume(v: number): void` (clamps `0..1`, updates master gain silently when `!muted`)
  - `SoundEngine.setMuted(muted: boolean): void` (updates master gain silently, **no** chime)
  - `SoundEngine.getVolume(): number`
  - `GameScene.setScreenShakeEnabled(enabled: boolean): void` (clears `shakeTrauma = 0` when `false`)
  - `GameScene.updateMenuCamera(elapsed: number, mode: "main" | "showcase"): void`
  - `CharacterRig.nameplate?: THREE.Sprite`, `reviveBeam: THREE.Mesh`, `reviveRing: THREE.Mesh`
  - `createCharacterRig(characterId: CharacterId, accentColor: string, nameplateText?: string): CharacterRig`

- [x] **Step 1: Add failing tests to `src/render/audio.test.ts`**

Test assertions:
- `engine.setVolume(0.4)` and `engine.setMuted(true)` before `unlock()` apply `gain.value === 0` on `unlock()`; `engine.setMuted(false)` sets gain to `0.4` via `setTargetAtTime` and does **not** increment `playedCount` (no chime).
- `engine.setVolume(2)` clamps to `1`, `engine.setVolume(-1)` clamps to `0`.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/render/audio.test.ts`
Expected: FAIL (`setVolume` is not a function).

- [x] **Step 3: Implement `audio.ts`, `scene.ts`, and `characterModels.ts` updates**

- `src/render/audio.ts`: replace hardcoded `MASTER_GAIN` references in `unlock()` and `toggleMute()` with `this.volume` (initialized to `MASTER_GAIN = 0.78`). Add `setVolume`, `setMuted`, `getVolume`. Preserve relative `fetch(\`sounds/${filename}\`)`.
- `src/render/scene.ts`:
  - Add `private screenShakeEnabled = true;`, `setScreenShakeEnabled(enabled)` (sets flag and resets `this.shakeTrauma = 0` when `!enabled`), guard `addShake` with `if (!this.screenShakeEnabled) return;`.
  - Add `updateMenuCamera(elapsed, mode)`:
    - `"main"`: `this.setFov(40)`, `angle = elapsed * 0.22 + 0.35`, `camera.position.set(Math.sin(angle) * 7.4, 3.1, Math.cos(angle) * 7.4)`, `camera.lookAt(0, 1.15, 0)`.
    - `"showcase"`: `this.setFov(38)`, `angle = Math.sin(elapsed * 0.45) * 0.55`, `camera.position.set(Math.sin(angle) * 5.4, 2.35, Math.cos(angle) * 5.4)`, `camera.lookAt(0, 0.9, 0)` (keeps front `+Z` of figurine centered above the bottom stats card!).
    - Keep `sky.position.set(0, 0, 0)`, `sun.position.set(28, 26, -18)`, `sun.target.position.set(0, 0, 0)`, `reticle.visible = false`.
- `src/render/characterModels.ts`:
  - Module-level shared materials `REVIVE_BEAM_MAT` (`#ff5a5f`, transparent, opacity `0.26`, `depthWrite: false`, `side: THREE.DoubleSide`) and `REVIVE_RING_MAT` (`#52ffb8`, transparent, opacity `0.9`, `depthWrite: false`, `side: THREE.DoubleSide`).
  - Attach `reviveBeam` (`SHARED_GEO.cylinder8`, scale `(0.42, 12, 0.42)`, `y = 6`, `visible = false`) and `reviveRing` (`SHARED_GEO.ring`, `rot.x = -Math.PI / 2`, `y = 0.08`, `visible = false`) to every rig in `createCharacterRig`.
  - If `nameplateText` is provided, create `nameplate = makeTextSprite(nameplateText, accentColor, "#180d28")`, scale `(3.4, 0.82, 1)`, `y = 2.95`, add to `root`.
  - In `updateCharacterRig`, call `updateSosoacaRig` first, then update `reviveBeam` / `reviveRing` (visible iff `player.status === "downed"`; scale `reviveRing` by `0.7 + 1.5 * Math.min(1, player.reviveProgress / REVIVE_DURATION)`), and when `player.status === "downed"` force `rig.body.visible = true` and `rig.body.position.x = 0` so a downed player isn't frozen invisible mid-blink.
  - In `disposeCharacterRig`, dispose `rig.nameplate.material.map` and `rig.nameplate.material` if present (never the shared beam/ring materials!), then call `disposeSosoacaRig(rig)`.

- [x] **Step 4: Verify**

Run: `npx vitest run src/render/audio.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 9: Redesigned Menu, Showcase, Multiplayer, Lobby, Setări & Codex UI (`src/render/menuUi.ts`)

**Files:**
- Create: `src/render/menuUi.ts`
- Create: `src/render/menuUi.test.ts`

**Interfaces:**
- Consumes: `src/game/characters.ts` (`CHARACTERS`, `CHARACTER_ORDER`), `src/game/items.ts` (`ITEMS`, `ITEM_MAP`, `MAX_ITEM_LEVEL`, `MAX_PASSIVE_SLOTS`, `MAX_WEAPON_SLOTS`, `countOwned`, `describeLevel`), `src/game/settings.ts` (`DEFAULT_SETTINGS`, `GameSettings`, `sanitizePlayerName`), `src/game/synergies.ts` (`SYNERGIES`, `SynergyDef`), `src/game/types.ts` (`CharacterId`, `ItemId`, `SynergyId`), `src/net/protocol.ts` (`LobbySnapshot`, `RoomSummary`), `src/net/roomClient.ts` (`ConnectionStatus`)
- Produces:
  - `export type MenuScreen = "main" | "single" | "multi" | "lobby" | "game"`
  - `export type CodexContext = { items: Record<ItemId, number>; synergies: SynergyId[] } | null`
  - `export type DuoCodexStatus = "unlocked" | "ready" | "partial" | "locked"`
  - `export function getDuoCodexStatus(syn: SynergyDef, ctx: CodexContext): DuoCodexStatus`
  - `export interface MenuUiCallbacks { onNavigate: (screen: "main" | "single" | "multi") => void; onSelectCharacter: (id: CharacterId) => void; onSeedChange: (seed: string) => void; onStartSolo: (seed: string) => void; onSettingsChange: (patch: Partial<GameSettings>) => void; onResetSettings: () => void; onOpenSettings: () => void; onCloseSettings: () => void; onOpenCodex: () => void; onCloseCodex: () => void; onRetryConnect: () => void; onRefreshRooms: () => void; onCreateRoom: (opts: { roomName: string; isPublic: boolean; seed: string }) => void; onJoinRoom: (code: string) => void; onLeaveRoom: () => void; onToggleReady: () => void; onLobbySeedChange: (seed: string) => void; onStartCoop: () => void }`
  - `export class MenuUi` with `constructor(root: HTMLElement, initialSeed: string, initialSettings: GameSettings, cb: MenuUiCallbacks)`, `setScreen(screen: MenuScreen)`, `setSelectedCharacter(id: CharacterId)`, `setSeed(seed: string)`, `setSettings(settings: GameSettings)`, `setSettingsOpen(open: boolean)`, `setCodexOpen(open: boolean, ctx?: CodexContext)`, `setConnectionStatus(status: ConnectionStatus, hostLabel: string, latencyMs: number | null)`, `setRooms(rooms: RoomSummary[])`, `setError(message: string | null)`, `setLobby(room: LobbySnapshot | null, youId: string | null)`, `cycleCharacter(delta: -1 | 1): CharacterId`

- [x] **Step 1: Write the failing test in `src/render/menuUi.test.ts` (Review Focus 4)**

Test assertions:
- `getDuoCodexStatus` returns `"locked"` when `ctx === null` or both items `< 2`, `"partial"` when one item `≥ 2`, `"ready"` when both `≥ 2` and not owned, `"unlocked"` when `syn.id` is in `ctx.synergies`.
- `MenuUi.prototype.setSeed` updates `singleSeedInput.value` (preserves Stage 1.5 seed-sync regression test after removing `setSeed` from `HudController`).
- `MenuUi.prototype.cycleCharacter` wraps across `CHARACTER_ORDER` (`sosoaca` + `-1` → `becali`, `becali` + `1` → `sosoaca`), calls `setSelectedCharacter(next)`, invokes `cb.onSelectCharacter(next)`, and returns `next`.
- Static source check (reading `src/render/menuUi.ts` via `readFileSync`): asserts zero `innerHTML` interpolation of `room.name`, `member.name`, `hostName`, `playerName`, `error`, or `seed` (all rendered via `textContent`).

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/render/menuUi.test.ts`
Expected: FAIL (module not found).

- [x] **Step 3: Implement `src/render/menuUi.ts`**

Build the 6 clean, modular containers appended to `root`:
1. **Main Menu:** floating top title (`POLITICIANS HEAVEN` + eyebrow `ALPHA v0.2 · CO-OP 1–4`), transparent unobstructed center, bottom 3-button row (`Single Player`, `Multiplayer`, `Setări`).
2. **Single Player:** top bar (`← Înapoi`, `SINGLE PLAYER`, `📖 Iteme`), left/right `◀` / `▶` buttons framing the center 3D space, bottom docked card (`max-width: 780px`) with character name, role pill, stat chips (`HP`, `Viteză`, `Rezistență`, plus `Aur` / `Magnet` / `+Dmg` if `≠ 1×`), two crisp boxes for **Armă de bază (`LMB`/Auto)** and **Specială (`RMB`/`E`)**, seed input + dice button, and **JOACĂ** button.
3. **Multiplayer Browser:** top bar (`← Înapoi`, `MULTIPLAYER · CO-OP`, status pill + `Reîncearcă` button when `"offline"`, `📖 Iteme`), 2-column grid (left: `Camere deschise` list with `🔄` refresh and empty state `"Nicio cameră publică deschisă — creează una!"`; right: `Nume jucător` synced to `settings.playerName`, `Intră cu cod` 4-letter uppercase + `Intră`, `Creează cameră` with `Nume cameră` max 24, `Publică` / `Privată (doar cu cod)` toggle, optional `Seed` + dice, `Creează`), inline error banner. Disable create/join when status `!== "connected"`.
4. **Lobby:** header (room name via `textContent`, copyable `Cod: ABCD` button calling `navigator.clipboard?.writeText` with temporary `"Cod copiat!"` badge, `Publică`/`Privată` tag, `📖 Iteme`, `Părăsește camera`), 4 slot cards (`P1–P4`) colored with `PLAYER_ACCENT_COLORS` / `member.accentColor` (`name` via `textContent`, `👑 Host`, character icon/name/role, `Gata ✓` / `Așteaptă…`, or `Slot liber`), bottom bar (local `◀`/`▶` character picker, `Seed` input enabled for host only / read-only for guests, `Sunt gata` toggle for guests, `Pornește meciul` for host enabled when `members.length === 1` or all guests are ready).
5. **Setări Modal:** controls for all 7 gameplay settings (`masterVolume` `0–100%`, `muted`, `defaultCamera`, `mouseSensitivity` `0.5×–2.0×`, `defaultAutoFire`, `threatBleed`, `screenShake`), `Resetează implicit`, `Închide`. Backdrop click closes back to underlying screen/pause.
6. **Iteme / Codex Modal (*20MTD* style):** header (`ENCICLOPEDIE ITEME`, live slot summary pills `Arme X/4`, `Pasive X/4`, `Duo Z/6` when `ctx !== null`, close button), 3 tabs (`Arme (9)`, `Pasive (7)`, `Sinergii Duo (6)` computed dynamically from `ITEMS`/`SYNERGIES`), item cards showing `describeLevel(id, 1..5)` with `Lv 3`/`Lv 5` milestones and mid-run `Lv k/5` / `MAX` + next-level highlight, Duo cards showing paired item pills + `DEBLOCAT` / `GATA (în pool)` / `1/2` / `0/2` badge.

- [x] **Step 4: Verify**

Run: `npx vitest run src/render/menuUi.test.ts src/copy.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 10: In-Game HUD Co-op & Pause Updates (`src/render/hud.ts`)

**Files:**
- Modify: `src/render/hud.ts:1-125,120-450,513-763`
- Modify: `src/render/hud.test.ts`

**Interfaces:**
- Consumes: `src/game/characters.ts`, `src/game/director.ts`, `src/game/items.ts`, `src/game/simulation.ts` (`REVIVE_DURATION`), `src/game/synergies.ts`, `src/game/types.ts`
- Produces:
  - `export interface DownedIndicator { id: string; name: string; accentColor: string; screenX: number; screenY: number; distanceMeters: number }`
  - `export interface HudSessionView { mode: "solo" | "coop"; isHost: boolean; localPauseOpen: boolean; downedAllies: DownedIndicator[] }`
  - Updated `HudCallbacks` (drops `onStart`, `onSelectCharacter`, `onSeedPreviewChange`; adds `onOpenSettings`, `onOpenCodex`, `onLeaveRoom`, `onReturnLobby`).
  - `constructor(root: HTMLElement, cb: HudCallbacks)` (no `initialSeed` param).
  - `setMode(mode: "menu" | "game"): void`
  - `update(state: RunState, localPlayerId: string, compass: CompassInfo, interactPrompt: string | null, session: HudSessionView): void`

- [x] **Step 1: Update `src/render/hud.test.ts` with failing tests (Review Focus 4)**

Test assertions (via lightweight element stubs on `HudController` helper methods `resolvePauseView(session, statePhase)` and `resolveHostControls(mode, isHost, phase)`):
- `resolvePauseView({ mode: "solo", isHost: true, localPauseOpen: false, downedAllies: [] }, "paused")` → `{ visible: true, title: "PAUZĂ", showLiveBadge: false, isCoop: false }`.
- `resolvePauseView({ mode: "coop", isHost: false, localPauseOpen: true, downedAllies: [] }, "playing")` → `{ visible: true, title: "MENIU", showLiveBadge: true, isCoop: true }`.
- `resolveHostControls("coop", false, "victory")` → `{ canAct: false, showWaiting: true, showReturnLobby: false }`; flipping `isHost` to `true` (mid-modal host disconnect!) → `{ canAct: true, showWaiting: false, showReturnLobby: true }`.
- Static source check on `src/render/hud.ts`: downed-ally indicator names and seed labels are assigned via `textContent`, never `innerHTML`.

- [x] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/render/hud.test.ts`
Expected: FAIL (`resolvePauseView` not exported / old `setSeed` gone).

- [x] **Step 3: Update `src/render/hud.ts`**

- Remove `titleOverlay`, `charButtons`, `seedInput`, `setSelectedCharacter`, `setSeed`, and unused `CHARACTER_ORDER` import.
- Add non-blocking `#ph-coop-level-strip` inside `hudLayer` (docked above `#ph-items-bar`): rendered only when `session.mode === "coop" && state.phase === "playing" && pending && pending.length > 0` (shows `[1]–[3]`, icon, title, short effect, `Lv a → b` or `DUO`, plus `+N` queue pill when `pendingLevelUps.length > 1`). Keep blocking `levelModal` strictly for Solo (`session.mode === "solo" && state.phase === "levelup"`).
- Add Pause modal title `#ph-pause-title`, live badge `#ph-pause-live` (`● JOCUL CONTINUĂ`), `📖 Iteme` and `⚙ Setări` buttons, and `Părăsește camera` button (visible in Co-op; hides Solo's Same Seed / New Run / Meniu principal).
- Update Stage Clear & Victory/Defeat modals: in Co-op, include `Înapoi în lobby`, `Părăsește camera`, and `„Așteaptă decizia host-ului…”` pill; **always** apply `resolveHostControls` on every `update()` frame (even when `endModal` is already open) and rebuild `endStats`/`endItems` only when `${state.phase}:${state.stage}` changes.
- Add up to 3 downed-ally edge pills (`⚠️ <name> · Xm`, using `textContent`) and local downed banner (`Ai căzut! Așteaptă un coechipier 3 s lângă tine (XX%)` + progress bar).
- In `setMode("menu")`, hide `hudLayer`, `levelModal`, `pauseModal`, `stageModal`, `endModal`, `coopLevelStrip`, `downedBanner`, and clear downed-ally pills.

- [x] **Step 4: Verify**

Run: `npx vitest run src/render/hud.test.ts src/copy.test.ts && npm run typecheck`
Expected: PASS, 0 errors.

---

### Task 11: Main Loop Wiring & Stage 2 Styles (`src/main.ts`, `src/style.css`)

**Files:**
- Modify: `src/main.ts`
- Modify: `src/style.css`

**Interfaces:**
- Consumes: `src/game/settings.ts`, `src/net/protocol.ts`, `src/net/roomClient.ts`, `src/net/sync.ts`, `src/render/audio.ts`, `src/render/characterModels.ts`, `src/render/hud.ts`, `src/render/menuUi.ts`, `src/render/scene.ts`.

- [x] **Step 1: Wire `src/main.ts`**

- Load `settings = loadSettings()` at boot; initialize `cameraMode = settings.defaultCamera`, `autoFire = settings.defaultAutoFire`, `audio.setVolume(settings.masterVolume)`, `audio.setMuted(settings.muted)`, `gameScene.setScreenShakeEnabled(settings.screenShake)`. Sync `hud.setMuted` and `hud.setAutoFire`.
- State variables: `screen: MenuScreen = "main"`, `sessionMode: "solo" | "coop" = "solo"`, `localPlayerId = "p1"`, `hostId = "p1"`, `settingsOpen = false`, `codexOpen = false`, `localPauseOpen = false`, `activeRoom: LobbySnapshot | null = null`, `coopSync = createCoopSyncState()`, `lastSentInput: PlayerInput | null = null`, `ticksSinceInputSend = 0`.
- Instantiate `MenuUi` and `RoomClient`:
  - Entering `"multi"` calls `roomClient.connect()`. Returning to `"main"` from `"multi"` or leaving a room to `"main"` calls `roomClient.disconnect()`. Switching between `"lobby"` and `"multi"` stays connected.
  - `onMessage` handles `room_list`, `room_state` (switches to `"lobby"`, updates `activeRoom`, `localPlayerId`, `hostId`), `game_started` (switches to `sessionMode = "coop"`, `screen = "game"`, clears rigs/chunks/sync, initializes `state` via `createRunState` + `applySnapshot`, applies stage theme & camera), `snapshot` (calls `applySnapshot`; on `stageChanged` clears enemies/VFX/chunks & updates theme; if `pendingDropped` plays `audio.play("powerup")`; dispatches spatially filtered events), `error` (sets banner on `menuUi` or toast in game).
  - `onUnexpectedClose`: if in `"game"` or `"lobby"`, cleans up back to `"multi"`, shows inline error `"Conexiunea la server a fost pierdută."`.
- Spatial event helper `dispatchSimEvents(events, isCoop)`:
  - `vfx.consumeEvents(events)`.
  - `sfx`: in Co-op skip `hitConfirm`/`nerf`/`holy`/`coin` when `ev.x !== undefined && ev.z !== undefined && Math.hypot(ev.x - local.x, ev.z - local.z) > 24`.
  - `shake`: in Solo always; in Co-op only when `ev.intensity >= 0.45` or the same batch contains a `damageNumber` with `playerHit` near `local` (`< 2.0 u`).
  - `toast`: only when `!ev.playerId || ev.playerId === localPlayerId`.
- Pause & keyboard handling:
  - `Escape` closes `codexOpen` first, then `settingsOpen`, then (when `screen === "game"`) calls `togglePause()`. In Solo toggles `state.phase` (`playing` ↔ `paused`). In Co-op toggles `localPauseOpen` (**never** mutates `state.phase`!). Release TPS pointer lock when opening; re-request when closing.
  - `pointerlockchange`: in Solo sets `state.phase = "paused"`; in Co-op sets `localPauseOpen = true` (guarded by `intentionalUnlock` + `200 ms` `lastAutoPauseAt`).
  - `ArrowLeft` / `ArrowRight` when `screen === "single" || screen === "lobby"` (and `!settingsOpen && !codexOpen`, not in an `<input>`) calls `menuUi.cycleCharacter(-1 | 1)` (whose `onSelectCharacter` callback updates preview & sends `set_character` in lobby).
  - `Digit1`–`Digit3`: in Solo when `state.phase === "levelup"`; in Co-op when `state.phase === "playing" && !localPauseOpen && !settingsOpen && !codexOpen`.
  - `KeyM` / mute button also persists `settings.muted` via `saveSettings` and calls `menuUi.setSettings`.
  - `mousemove` TPS sensitivity multiplies `e.movementX` / `e.movementY` by `settings.mouseSensitivity`.
- Menu frame (`screen !== "game"`): set preview player `yaw = 0`, call `gameScene.updateMenuCamera(previewClock, screen === "main" ? "main" : "showcase")`, `syncEntities(rawDt, previewClock)`, `gameScene.render()`.
- Game frame (`screen === "game"`):
  - Solo branch: unchanged Stage 1.5 `stepSimulation` loop.
  - Co-op branch: when `localPauseOpen || settingsOpen || codexOpen`, build neutral input (`move: 0`, all booleans `false`); in the `FIXED_DT` accumulator increment `inputSeq`, record input in `coopSync`, call `stepCoopPrediction`, and send via `roomClient.send({ type: "input", input })` immediately on edge flags (`dash`/`megaphone`/`interact`/`pickCardIndex !== undefined`) or changed state (or every 2nd tick `30 Hz` while identical); outside the accumulator call `stepCoopInterpolation`.
  - Compute up to 3 `downedAllies` edge indicators using a shared `projectToScreenEdge(x, y, z, padX, padTop, padBottom)` helper extracted from `computeCompass()`.
  - Pass `nameplateText = sessionMode === "coop" && pid !== localPlayerId ? p.name : undefined` into `createCharacterRig` (recreating rig if `nameplateText` presence changes across Solo ↔ Co-op).
  - Respect `settings.threatBleed` before calling `hud.setThreatBleed`.

- [x] **Step 2: Add Stage 2 Golden Hour styles in `src/style.css`**

Keep all `@font-face` `url("../fonts/*.woff2")` relative paths intact. Remove obsolete `.ph-title-box` / `.ph-char-grid` styles and add clean, responsive (`< 780px`) styles for:
- `.ph-menu-screen` (transparent, **no** backdrop blur on `"main"` and `"single"` so the 3D scene pops; subtle scrim only on `.ph-menu-screen--multi` / `--lobby`), `.ph-main-title`, `.ph-main-actions`.
- `.ph-single-top`, `.ph-showcase-arrow` (`◀` / `▶`), `.ph-showcase-card` (bottom-docked, `max-width: 780px`, compact so the figurine stays fully above it), `.ph-kit-grid`, `.ph-stat-chips`.
- `.ph-multi-panel` (2-column grid → 1 column `< 780px`), `.ph-status-badge` (`--connected`, `--connecting`, `--offline`), `.ph-room-list`, `.ph-room-row`, `.ph-error-banner`, `.ph-form-group`, `.ph-toggle-group`.
- `.ph-lobby-panel`, `.ph-code-badge`, `.ph-lobby-slots` (4-column → 2-column `< 780px`), `.ph-slot-card`, `.ph-lobby-footer`.
- `.ph-settings-box`, `.ph-setting-row`.
- `.ph-codex-box`, `.ph-codex-tabs`, `.ph-codex-grid`, `.ph-codex-card` (`--owned`, `--max`, `--unlocked`, `--ready`), `.ph-codex-levels`, `.ph-codex-milestone`.
- `.ph-coop-strip`, `.ph-coop-card`, `.ph-coop-queue`, `.ph-live-badge` (amber pulsing `● JOCUL CONTINUĂ`), `.ph-downed-pill`, `.ph-downed-banner`, `.ph-wait-pill`.

- [x] **Step 3: Full automated verification**

Run:
```bash
npm run typecheck && npm test && npm run build && npm run build:server
```
And verify subpath safety:
```bash
grep -rnE '["'\''(]/(fonts|sounds|assets)/' dist/ || echo "CLEAN_RELATIVE_PATHS"
```
Expected: All tests pass, `0` TS errors, both `dist/` and `dist-server/index.mjs` build cleanly, `CLEAN_RELATIVE_PATHS`.

---

### Task 12: Live Local Multi-Tab Verification

**Files:**
- None modified (verification only; fix any discovered issues directly with regression tests).

- [x] **Step 1: Start local authoritative server on `127.0.0.1:3010`**

Run as a temporary background daemon: `node dist-server/index.mjs` (verify `curl -fsS http://127.0.0.1:3010/health` returns `{"ok":true,...}`). Keep existing Vite dev server (`127.0.0.1:5174`) running.

- [x] **Step 2: Run 2-tab browser verification via the `browser` subagent**

Verify against `http://127.0.0.1:5174/` (reusing `Politicians Heaven Live Browser Playtester` or a fresh tab):
1. **Main Menu:** unobstructed 3D Golden Hour figurine, 3 buttons (`Single Player`, `Multiplayer`, `Setări`), zero console/page/404 errors.
2. **Single Player:** `←`/`→` arrows and `ArrowRight` cycle all 4 characters visibly facing front above the stats card; `📖 Iteme` opens Codex (`Arme (9)`, `Pasive (7)`, `Sinergii Duo (6)`).
3. **Setări:** change volume + camera/name, reload page, confirm persistence via `localStorage` (`ph_settings_v1`).
4. **Solo run + Pause Codex:** start Solo, press `Esc` → `PAUZĂ` (clock frozen), open `Iteme` & `Setări`, return to Main Menu.
5. **Multiplayer 2-tab Co-op:** open Tab 1 & Tab 2 → `Multiplayer` (`● Conectat · 127.0.0.1:3010`) → Tab 1 creates public room → Tab 2 sees room & joins → Tab 2 clicks `Sunt gata` → Tab 1 clicks `Pornește meciul` → both tabs enter active game (`2` player rigs, remote overhead nameplate visible) → move in Tab 1, confirm Tab 2 sees movement → press `Esc` in Tab 1 → `MENIU` + `● JOCUL CONTINUĂ` appears while clock keeps ticking and Tab 2 keeps playing → return to menu.
6. **Offline banner:** stop the temporary `127.0.0.1:3010` server daemon, reload/open `Multiplayer`, confirm graceful `● Offline` badge + `Reîncearcă` button while Solo remains playable.

- [x] **Step 3: Stop temporary server daemon & run whole-branch review**

Stop the temporary `node dist-server/index.mjs` task (leave Vite `127.0.0.1:5174` running). Inspect `git status` across `politicians-heaven` and `cumsevoteaza` (confirm `cumsevoteaza` untouched and nothing committed/pushed). Dispatch one fresh `research` (`model: "pro"`) whole-branch reviewer across the Stage 2 diff, fix any Important/Critical findings, and re-run verification before handing off to the user.
