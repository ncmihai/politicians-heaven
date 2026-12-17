# Politicians Heaven (Stage 2 — Co-op 1–4 Multiplayer & Menu/Codex UI Redesign) — Design Specification

**Date:** 2026-12-17
**Status:** Shipped (Stage 2 v0.2.0)
**Repository:** `/Users/ncmihai/Desktop/SITE CWN/politicians-heaven` (`github.com/ncmihai/politicians-heaven`)
**Host site integration:** `/Users/ncmihai/Desktop/SITE CWN/cumsevoteaza` (serves static `dist/` in an iframe at `/ro/jocuri/politicians-heaven` from `apps/web/public/games/politicians-heaven/`)
**Builds on:**
- [2026-12-17-politicians-heaven-design.md](./2026-12-17-politicians-heaven-design.md) (Stage 1 Alpha v0.1, co-op-ready deterministic `src/game/` core)
- [2026-12-17-politicians-heaven-stage1-5-design.md](./2026-12-17-politicians-heaven-stage1-5-design.md) (Stage 1.5, shipped live at `4453a17`: 4 playable characters, `Lv 1–5` items with `4+4` slot caps & 6 Duo synergies, 3-stage boss loop with Ion Iliescu 2-phase final boss, manifest-gated audio, relative asset paths)

---

## 1. Intent and Why

Complete the original two-stage roadmap for **Politicians Heaven** with real-time **1–4 player Co-op Multiplayer** hosted on the owner's **BC250** (`port 3010`, `heaven.ncmihai.dev`, `$0/month`, full `60 Hz` simulation), paired with a **clean menu & Codex UI redesign** that showcases the 3D characters up close and makes builds readable before and during a run:

1. **Redesigned Menu & Overlay Flow (no giant modal covering the 3D character):**
   - **Main Menu:** Floating title + 3 clear buttons (**Single Player**, **Multiplayer**, **Setări**) framing the live sunlit 3D character on the plaza.
   - **Single Player:** Full 3D character showcase centered between **left / right arrows (`←` / `→`)**, character stats & kit card underneath, editable seed, **Iteme** button, **Înapoi**, and **JOACĂ**.
   - **Multiplayer:** Live browser of **open public rooms** + **Create Room** form + quick **Join by 4-letter code (`ABCD`)**, followed by a **1–4 player Lobby** (name, character `←`/`→`, Ready toggle, shared seed, host **Pornește**, **Iteme**, **Părăsește camera**).
   - **Setări Modal:** Accessible from **Main Menu** and **`Esc` Pause**, persisted in `localStorage`.
   - **Iteme / Codex Modal (*20 Minutes Till Dawn* style):** Accessible from **Single Player**, **Multiplayer** (browser & lobby), and **`Esc` Pause** — browses all `9` weapons, `7` passives (`Lv 1–5` + milestones), and `6` Duo synergies, highlighting owned items/levels and Duo readiness when opened mid-run.
2. **Authoritative 1–4 Player Co-op (`server/` over pure WebSocket JSON):**
   - Single Node process (`ws`) reusing `src/game/simulation.ts` untouched at `60 Hz`, broadcasting compact `20 Hz` snapshots (no chunk prop meshes over the wire — clients generate deterministic `5×5` chunks locally from `(seed, worldPlayerCount)`) plus accumulated `SimEvent[]`.
   - Smooth gameplay via local movement prediction + `inputSeq` reconciliation, remote entity interpolation, overhead teammate nameplates, downed/revive beacons + off-screen edge indicators, **non-blocking** bottom `1`/`2`/`3` level-up strip, and a **local `Esc` menu that never pauses the server** (*"MENIU — JOCUL CONTINUĂ"*).

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Unobstructed 3D showcase:** Players clearly see each of the 4 stylized 3D figurines rotating in Golden Hour light on the Main Menu and Single Player screens, with keyboard (`ArrowLeft`/`ArrowRight`) and button cycling plus full stats/kit underneath.
2. **Persistent settings & instant Codex:** Settings save immediately to `localStorage` and apply live in both Solo and Co-op. The *20MTD*-style Codex explains `Lv 1–5` curves and Duo recipes without leaving the game, and reflects live inventory/slot counts/Duo readiness during Pause.
3. **Low-bandwidth, responsive 1–4 Co-op:** Up to 4 players run smoothly at 60 FPS with `20 Hz` snapshots (excluding chunk geometry), snappy local movement prediction/reconciliation, and smooth remote interpolation.
4. **Zero-pause Multiplayer & graceful offline state:** Pressing `Esc` in Co-op opens only the local overlay while the server keeps running. If `wss://heaven.ncmihai.dev` (or `ws://127.0.0.1:3010` in dev) is offline, the Multiplayer screen displays a clear offline banner with a retry button while Solo works 100% identically to Stage 1.5.
5. **Production-ready BC250 handoff & subpath compatibility:** Client keeps `base: "./"`, relative `sounds/` and `../fonts/`, and zero `socket.io-client` bloat. Includes a user-level `systemd` unit (`server/deploy/politicians-heaven.service`), `npm run build:server` (`dist-server/index.mjs`), and Cloudflare Tunnel setup instructions. *(The cross-repo `cumsevoteaza` CSP `connect-src` update is documented in §5.8 and deferred to the deploy step alongside syncing `dist/` and `CHANGELOG.md` — our call.)*

### Non-Goals
- **Mid-run joins / reconnect back into an active run:** Rooms lock on run start (per Stage 1 spec). A disconnected player is cleanly removed via `removePlayer` and may join/create a new lobby.
- **Persistent accounts, auth, chat, or voice chat:** Player display names are ephemeral (saved locally in `localStorage` as a convenience default, sanitized server-side).
- **Cloudflare Workers / Durable Objects deployment:** Deferred (owner selected BC250 for `$0/month` unlimited `60 Hz`), though the clean JSON WebSocket protocol keeps future migration trivial.
- **Direct BC250 daemon installation in this session:** Local LAN SSH to `192.168.1.182` was unreachable earlier (`No route to host`); this stage verifies the full server + multi-tab client locally on `127.0.0.1:3010` and delivers a user-level `systemd` unit template (matching `cumsevoteaza-web.service` on BC250) + Cloudflare Tunnel setup instructions (both local YAML and Zero Trust Dashboard) so the owner enables it once on BC250.
- **Mobile touch controls or fixed 20:00 survival mode:** Out of scope for Stage 2.

### Anti-Goals
- **Sending `activeChunks` over WebSocket:** Never serialize chunk blueprints/props in snapshots; doing so would explode bandwidth at 20 Hz.
- **Chest/chunk drift on disconnect:** Dropping from 4 to 3 players must not alter `generateChunk(..., playerCount)` chest counts on already-visited chunks; lock `worldPlayerCount` at `createRunState`.
- **Pausing the server from a client `Esc`:** No client message may pause an active multiplayer run.
- **XSS from room or player names:** All user-supplied names (player name, room name, seed label) must be sanitized server-side and rendered strictly via `textContent` on the client.
- **Blocking level-up modal in Co-op:** Co-op level-ups must never cover the center screen or steal pointer lock.
- **Audio/shake overload with 4 players:** Remote players' `hitConfirm`/`nerf` SFX beyond `24 u` must be attenuated/skipped and screen shake must not multiply by 4 on distant teammates' shots.

---

## 3. Constraints

- **Stack:** Vite 6, TypeScript (strict), Three.js `0.160.0`, Vitest, Node 22.
- **New dependencies (minimal):**
  - `dependencies`: `ws` (tiny Node WebSocket server; never imported by `src/`).
  - `devDependencies`: `@types/ws`, `tsx` (for local `npm run dev:server`). `esbuild` is already shipped with Vite for `npm run build:server`.
  - **Zero** new runtime dependencies in the browser bundle (`src/net/roomClient.ts` uses native `WebSocket`).
- **Pure simulation boundary:** `src/game/` remains strictly free of `three`, DOM, Web Audio, `ws`, and `node:*` imports.
- **Language & diacritics:** Romanian copy with comma-below diacritics (`ș`, `ț`, `Ș`, `Ț`, `ă`, `â`, `î`), verified by `src/copy.test.ts`.
- **Typecheck coverage:** Add `tsconfig.server.json` extending `tsconfig.json` (`include: ["server", "src/game", "src/net/protocol.ts"]`, `exclude: ["**/*.test.ts"]`, `types: ["node"]`, leaving DOM/Vite-bound `src/net/roomClient.ts` to the main `tsconfig.json`) and run both `tsc --noEmit` and `tsc -p tsconfig.server.json --noEmit` inside `npm run typecheck`.
- **Subpath safety:** Preserve `base: "./"`, relative `sounds/${filename}`, and relative `../fonts/*.woff2`. Add `dist-server` to `.gitignore`.
- **No direct BC250 mutation or touching `dragon-arena` / `jocuri_cumvoteaza`.** Leave `cumsevoteaza` completely untouched during Stage 2 implementation and local verification; apply `apps/web/next.config.ts` (`connect-src`), `apps/web/public/games/politicians-heaven/` (`dist/` sync), and `CHANGELOG.md` together only when the owner asks to deploy *(our call — keeps the live-site repo atomic and aligned; `next.config.ts` is currently `Content-Security-Policy-Report-Only`)*.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs |
|---|---|---|
| **A. Modular Node + `ws` (pure JSON WebSocket) + split screen UI *(Selected)*** | `src/net/protocol.ts` + `src/net/roomClient.ts` (native `WebSocket`, reconnect + heartbeat, 0 extra client deps), `server/` (Node + `ws`, port `3010`, `60 Hz` tick, `20 Hz` compact snapshots, `/health`), `src/game/settings.ts`, `src/render/menuUi.ts` (Main / Single / Multi / Lobby / Setări / Codex), `hud.ts` focused on in-game HUD + Co-op strip + revive beacons. | ~80 lines of custom reconnect/heartbeat logic instead of Socket.IO, in exchange for `~45 KB` smaller gzipped bundle, strict end-to-end TS protocol types, and effortless future swap to Cloudflare DO if ever desired. |
| **B. Node + `socket.io` + same modular UI** | Same UI and simulation, using `socket.io` / `socket.io-client` (matching `dragon-arena`). | Built-in long-polling fallback, but adds `~45 KB` gz to client bundle and locks the client transport to Socket.IO. |
| **C. Split into `2a` (UI/Codex) + `2b` (Co-op server)** | Same architecture as A delivered in two separate release cycles. | Earlier UI deployment on `cumvoteaza`, at the cost of an extra planning/review cycle. |

**Owner decision:** **Approach A**, with `heaven.ncmihai.dev` (BC250 port `3010`) and explicit confirmation that **Multiplayer has no pause** (`Esc` opens only the local menu while the game continues).

---

## 5. Detailed Design

### 5.1 Settings (`src/game/settings.ts` — pure, `localStorage` passed or guarded)

```ts
export interface GameSettings {
  masterVolume: number;      // 0..1, default 0.78
  muted: boolean;            // default false
  defaultCamera: "iso" | "tps"; // default "tps"
  mouseSensitivity: number;  // 0.5..2.0, default 1.0
  defaultAutoFire: boolean;  // default true
  threatBleed: boolean;      // default true
  screenShake: boolean;      // default true
  playerName: string;        // sanitized, max 16 chars, default "Candidat"
}
```
- Storage key: `"ph_settings_v1"`.
- `sanitizeSettings(raw: unknown): GameSettings` clamps numbers, rejects `NaN`, normalizes booleans/enums, and trims/strips control characters from `playerName` (max `16` chars, fallback `"Candidat"`).
- `loadSettings()` / `saveSettings(s)` catch `SecurityError` / `QuotaExceededError` safely (private browsing / restricted iframes).
- Live application in `main.ts`:
  - `audio.setVolume(s.masterVolume)` and `audio.setMuted(s.muted)` (add both methods to `SoundEngine` without playing a chime on programmatic sync; slider drags update gain smoothly).
  - `gameScene.setScreenShakeEnabled(s.screenShake)` (no-op `addShake` when disabled and clears `shakeTrauma = 0`).
  - `tpsYaw` / `tpsPitch` multiply `e.movementX` / `e.movementY` by `s.mouseSensitivity`.
  - `hud.setThreatBleed(s.threatBleed ? computeThreatBleed(...) : { bottom: 0, bottomLeft: 0, bottomRight: 0 })`.
  - `defaultCamera` and `defaultAutoFire` initialize camera mode & auto-fire at boot and whenever returning to Main Menu / starting a new run (mid-run `V` and `Q` still toggle temporarily without corrupting saved defaults; changing them inside Setări updates both the saved default and the live mode).

### 5.2 Redesigned UI & Screen State Machine (`src/render/menuUi.ts`, `src/render/scene.ts`)

Replace the single `appMode: "title" | "game"` with explicit UI screen state:
- `screen: "main" | "single" | "multi" | "lobby" | "game"`
- `sessionMode: "solo" | "coop"`
- Independent overlay flags (can open from menus **or** from in-game Pause): `settingsOpen: boolean`, `codexOpen: boolean`, `localPauseOpen: boolean` (Co-op only; Solo continues to use `state.phase === "paused"`).

```
[ MAIN MENU ]  (live 3D hero scene, floating bottom-center / side buttons)
   ├── Single Player ──► [ SINGLE PLAYER ]  (3D showcase ← → | stats underneath | seed | Iteme | Înapoi | JOACĂ)
   ├── Multiplayer   ──► [ MULTIPLAYER ]    (server status | name | open rooms list | Create Room | Code ABCD | Iteme | Înapoi)
   │                        └── create/join ──► [ LOBBY ]  (1–4 slots | ← → char | Ready | seed | Iteme | Pornește | Părăsește)
   └── Setări        ──► [ SETĂRI MODAL ]   (also accessible from Esc Pause)
```

#### Camera Framing (`src/render/scene.ts`)
- Add `updateMenuCamera(elapsed: number, mode: "main" | "showcase"): void`:
  - `"main"`: orbits smoothly around `(0, 1.15, 0)` at `radius = 7.4`, `y = 3.1`, `FOV = 40` (selected character clearly visible in the center-top of the plaza with the sunlit sky behind them; **no** backdrop blur on `.ph-menu-screen` so the 3D scene pops!).
  - `"showcase"`: closer orbit/gentle sway facing the character front (`angle = Math.sin(elapsed * 0.45) * 0.55`, `radius = 5.4`, `y = 2.35`, looking at `(0, 0.9, 0)` with `FOV = 38`, keeping the figurine centered between the left/right arrows and cleanly **above** the compact stats card anchored at the bottom!).
  - Ensure the local preview player faces `+Z` (`yaw = 0`) so `"showcase"` always shows their front face, sunglasses, captain cap, tie, or golden cross!

#### Screen Layouts
1. **Main Menu:** Top floating title (`POLITICIANS HEAVEN` + eyebrow `ALPHA v0.2 · CO-OP 1–4`), unobstructed 3D plaza in the middle, bottom row of 3 buttons: **Single Player** (primary), **Multiplayer**, **Setări**.
2. **Single Player:**
   - Top bar: `← Înapoi`, title `SINGLE PLAYER`, `📖 Iteme` button.
   - Middle: unobstructed 3D character with large `◀` and `▶` buttons on left/right (also responds to `ArrowLeft` / `ArrowRight` when not typing in the seed input).
   - Bottom docked card (`max-width: 780px`): character name, role pill, stat chips (`HP`, `Viteză`, `Rezistență`, `Aur` / `Magnet` / `+Dmg` if ≠ `1×`), two crisp boxes for **Armă de bază (`LMB`/Auto)** and **Specială (`RMB`/`E`)**, compact seed input + dice button, and big **JOACĂ** CTA.
3. **Multiplayer (Room Browser):**
   - Top bar: `← Înapoi`, title `MULTIPLAYER · CO-OP`, server status badge (`● Conectat` / `◌ Se conectează…` / `● Offline` + `Reîncearcă` button; displays active host hostname like `heaven.ncmihai.dev` or `127.0.0.1:3010`), `📖 Iteme` button.
   - Two-column compact panel (`1` column on `< 780px`):
     - **Left — Camere deschise:** scrollable list of joinable public lobbies (room name, code, host, `X/4`, button `Intră`), empty state (`„Nicio cameră publică deschisă — creează una!”`), plus a `🔄` refresh button.
     - **Right — Creează / Intră cu cod:**
       - `Nume jucător` input (synced to `settings.playerName`).
       - `Intră cu cod`: 4-letter uppercase input (`ABCD`) + `Intră` button.
       - `Creează cameră`: `Nume cameră` (optional, max `24`), `Publică / Privată (doar cu cod)` toggle, `Seed` (optional + dice), `Creează` button.
   - Inline error banner for rejected joins (`Camera e plină`, `Meciul a început deja`, `Cod inexistent`, `Server indisponibil`).
4. **Lobby (1–4 players):**
   - Header: room name, **large copyable room code badge** (`Cod: ABCD` + click to copy with toast `"Cod copiat!"`), `Publică`/`Privată` tag, `📖 Iteme`, `Părăsește camera`.
   - 4 slot cards (`P1–P4`) colored by `PLAYER_ACCENT_COLORS`: shows `name`, `(Host)` crown, character icon/name/role, `Gata ✓` / `Așteaptă…` pill, or `Slot liber`.
   - Bottom controls: compact **character selector (`◀` / `▶`)** for the local player (immediately updates the 3D showcase behind the lobby!), `Seed` input (editable by host only, read-only badge for guests), **Sunt gata** toggle (for non-host; host is implicitly ready), and **Pornește meciul** button (host only; enabled even with 1 player so the host can test alone, and when `> 1` player requires all non-host players to be Ready or shows count `Gata: 2/3`).
5. **Setări Modal:** Sliders/toggles for all 7 gameplay settings (`masterVolume` `0–100%` with numeric label, `muted`, `defaultCamera`, `mouseSensitivity` `0.5×–2.0×`, `defaultAutoFire`, `threatBleed`, `screenShake`), plus `Resetează implicit` and `Închide`. When opened from Pause, backdrop closes back to Pause.
6. **Iteme / Codex Modal (*20MTD* style):**
   - Header: `ENCICLOPEDIE ITEME`, close button, and (when opened during a run) live slot summary pills (`Arme X/4`, `Pasive X/4`, `Duo Z/6`).
   - 3 tabs: **`Arme (9)`**, **`Pasive (7)`**, **`Sinergii Duo (6)`**.
   - Item cards: icon, name, category tag, `Lv 1–5` mini-list (from `describeLevel(id, 1..5)`) highlighting **`Lv 3`** and **`Lv 5`** milestones; when opened mid-run, owned items have an accent border + `Lv k / 5` (or `MAX`) badge and highlight the current/next level row.
   - Duo cards: icon, name, paired item pills (`icon + name · Lv k/2`), effect description; when opened mid-run, badged as **`DEBLOCAT`** (gold-violet glow), **`GATA (în pool)`** (both `Lv ≥ 2`), or **`1/2` / `0/2`**.

### 5.3 In-Game HUD & Co-op Additions (`src/render/hud.ts`, `src/render/characterModels.ts`)

- **Pause Modal (`Esc`):**
  - **Solo (`sessionMode === "solo"`):** simulation frozen (`state.phase === "paused"`). Title `PAUZĂ`. Buttons: `Continuă (Esc)`, `📖 Iteme`, `⚙ Setări`, `Reîncearcă același seed`, `Partidă nouă`, `Meniu principal`.
  - **Co-op (`sessionMode === "coop"`):** simulation **never** pauses! `localPauseOpen = true` shows a translucent modal titled `MENIU` with amber live badge `● JOCUL CONTINUĂ`. While open, local client sends neutral inputs (`move: 0, fire: false, dash: false, megaphone: false, interact: false`) so the player doesn't accidentally misfire/interact while editing settings (and the player can press `Esc` again anytime to return immediately). Buttons: `Continuă (Esc)`, `📖 Iteme`, `⚙ Setări`, `Părăsește camera`.
  - Note on `pointerlockchange` in 3rd-Person: in Co-op, pressing `Esc` exits pointer lock and sets `localPauseOpen = true` (guarded by the same `intentionalUnlock` + `200 ms` `lastAutoPauseAt` protection, without touching `state.phase`!).
- **Non-Blocking Co-op Level-Up Strip:**
  - When `sessionMode === "coop"` and `local.pendingLevelUps[0]` exists (and `state.phase === "playing"`), do **not** open `.ph-level-box` overlay or release pointer lock.
  - Instead, display a compact horizontal strip docked right above `.ph-items-bar` containing `1–3` crisp mini-cards (`[1]`, `[2]`, `[3]`, icon, title, short effect, `Lv a → b` or `DUO`, plus `+N` queue pill if `pendingLevelUps.length > 1`). Clicking a card or pressing `Digit1`–`Digit3` queues `pickCardIndex` into the next outbound `PlayerInput`.
- **Overhead Nameplates & Downed/Revive Beacons (`src/render/characterModels.ts`, `src/render/hud.ts`):**
  - `CharacterRig` gains optional `nameplate?: THREE.Sprite` (created when `sessionMode === "coop"` for remote players via `makeTextSprite(name, accentColor, "#180d28")`, placed at `y = 2.95`, disposed in `disposeCharacterRig`), plus `reviveBeam: THREE.Mesh` (tall translucent vertical cylinder `y = 6`, `h = 12`) and `reviveRing: THREE.Mesh` (ground ring filling/scaling by `player.reviveProgress / 3.0`) using shared module-level geometries/materials, visible only when `player.status === "downed"`.
  - `hud.ts` renders up to 3 off-screen **downed-ally edge pills** (`⚠️ <Nume> · 18m`) using the same `worldToScreen` clamping helper as the Teleporter compass, and when the **local** player is `downed` in Co-op shows a centered top-bottom banner `"Ai căzut! Așteaptă un coechipier 3 s lângă tine (XX%)"` with live progress bar (camera stays centered on the downed player).
- **Stage Clear / Victory / Defeat in Co-op:**
  - Only the **host** sees enabled action buttons (`Treci la Etapa N+1`, `Loop Infinit`, `Reîncearcă același seed`, `Partidă nouă`, `Înapoi în lobby`). Non-host players see a disabled status pill (`„Așteaptă decizia host-ului…”`) plus `Părăsește camera`.

### 5.4 Minimal Simulation Addition (`src/game/types.ts`, `src/game/simulation.ts`)

Add `worldPlayerCount: number` to `RunState`:
- Set once in `createRunState`: `worldPlayerCount = Math.max(1, playerOrder.length)`.
- Preserved across `advanceStage` (so chunks never change chest slot counts when a player disconnects mid-run).
- `syncActiveChunks` passes `state.worldPlayerCount` (instead of `state.playerOrder.length`) to `generateChunk`.
- No other changes to combat, items, synergies, or bosses! (`addPlayer`, `removePlayer`, `stepSimulation`, `advanceStage`, `chooseUpgrade`, `pauseOnLevelUp: false`, `pendingLevelUps`, `lastInputSeq`, `downed`/`revive`, and `SimEvent[]` are already co-op-ready from Stage 1 & 1.5.)
- Note: also update `addPlayer` only while in lobby? No, in Stage 2 rooms construct `RunState` via `createRunState(seed, roster, { pauseOnLevelUp: false })` at match start; `addPlayer` remains intact and if called on a `RunState` with `playerOrder.length > worldPlayerCount`, `worldPlayerCount` stays locked (and `addPlayer` is still tested as before).

### 5.5 Network Protocol (`src/net/protocol.ts`)

Strict discriminated-union JSON messages over WebSocket (`ws` ↔ browser `WebSocket`):

**Client → Server (`ClientMessage`):**
- `{ type: "list_rooms" }`
- `{ type: "create_room"; playerName: string; characterId: CharacterId; roomName?: string; isPublic: boolean; seed?: string }`
- `{ type: "join_room"; code: string; playerName: string; characterId: CharacterId }`
- `{ type: "leave_room" }`
- `{ type: "set_character"; characterId: CharacterId }`
- `{ type: "set_ready"; ready: boolean }`
- `{ type: "set_seed"; seed: string }` *(host only)*
- `{ type: "start_game" }` *(host only, all guests ready)*
- `{ type: "input"; input: PlayerInput }` *(sent at up to 60 Hz — throttled to every simulation tick `~60 Hz` or `30 Hz` when unchanged; `30–60` small JSON packets/s)*
- `{ type: "host_action"; action: "advance_stage" | "restart_same_seed" | "new_run" | "return_lobby" }` *(host only)*
- `{ type: "ping"; t: number }`

**Server → Client (`ServerMessage`):**
- `{ type: "welcome"; serverVersion: string }`
- `{ type: "room_list"; rooms: RoomSummary[] }` *(where `RoomSummary = { code, name, hostName, playerCount, maxPlayers: 4 }`)*
- `{ type: "room_state"; room: LobbySnapshot; youId: string }` *(sent on join/create/update; `LobbySnapshot = { code, name, hostId, isPublic, seed, status: "lobby" | "playing", members: LobbyMember[] }`)*
- `{ type: "game_started"; youId: string; snapshot: NetSnapshot }`
- `{ type: "snapshot"; snapshot: NetSnapshot; events: SimEvent[] }` *(20 Hz during active run, plus immediate push on `stageclear` / `victory` / `defeat` / `advanceStage`)*
- `{ type: "error"; code: string; message: string }`
- `{ type: "pong"; t: number }`

**Compact `NetSnapshot` — slim render-only DTOs + `perMessageDeflate` *(our call)*:**
- Top-level fields: `seed`, `seedLabel`, `baseSeedLabel`, `worldPlayerCount`, `stage`, `phase`, `elapsed`, `tick`, `hostId`, `playerOrder`, `players`, `teamXp`, `teamLevel`, `xpToNext`, `totalKills`, `enemies`, `projectiles`, `fireballs`, `tornadoes`, `briefcases`, `mortars`, `groundZones`, `drops`, `openedChestIds: string[]`, and `teleporter`. Omit `activeChunks`, `chests`, `rngState`, `spawnAccumulator`, `spawnRoundRobin`, `nextEliteAtSec`, `nextEntityId`, and all simulation-only fields (e.g. `hitEnemyIds`, `hitCooldowns`, internal passive/synergy cooldown counters, XP/gold reward scalars, AI pattern timers). Since `worldPlayerCount` is locked at `createRunState`, clients derive `activeChunks` + `chests` deterministically via `generateChunk(seed, cx, cz, worldPlayerCount)` + `openedChestIds`.
- Define explicit slim DTOs in `src/net/protocol.ts` using short keys for the fields actually read by `dragonModel.ts`, `iliescuModel.ts`, `characterModels.ts`, `vfx.ts`, `hud.ts`, `main.ts`, and local prediction:
  - `NetPlayer` (identity, `slot`, `accentColor`, kinematics/yaw, `hp`/`maxHp`/`bonusMaxHp`, `status`/`reviveProgress`, `gold`/`chestsOpened`/`kills`, sparse `items` omitting zero-level entries, `synergies`, `pendingLevelUps`, HUD/VFX/prediction timers `fireCooldown`/`megaphoneCooldown`/`megaphoneAnimTimer`/`dashCooldown`/`dashTimer`/`dashDirX`/`dashDirZ`/`invulnTimer`/`hitFlashTimer`/`slowTimer`/`slowFactor`, `lastInputSeq`).
  - `NetEnemy` (`id`, `kind`, `x`, `z`, `vx`, `vz`, `yaw`, `hp`, `maxHp`, `radius`, `scale`, `hitFlashTimer`, `stunTimer`, `slowTimer`, `corruptedTimer`, plus optional boss fields `bossPhase`, `phaseTransitionTimer`, `calloutTimer`, `bossChargeTimer`, `bossChargeTelegraph` omitted for non-bosses).
  - `NetProjectile` (`id`, `kind`, `x`, `z`, `vx`, `vz`, `radius`, `life`, `maxLife`).
  - `NetDrop` (`id`, `kind`, `x`, `z`, `value`), `NetBriefcase` (`id`, `ownerId`, `angle`, `x`, `z`), `NetTornado` (`id`, `x`, `z`, `angle`), `NetMortar` (`id`, `kind`, `startX`, `startZ`, `targetX`, `targetZ`, `radius`, `elapsed`, `flightDuration`), `NetFireball` (`id`, `kind`, `startX`, `startZ`, `targetX`, `targetZ`, `radius`, `elapsed`, `telegraphDuration`, `flightDuration`, `fromBoss`), `NetGroundZone` (`id`, `kind`, `x`, `z`, `radius`, `remaining`, `duration`), plus `teleporter`.
- `packSnapshot(state)` rounds coordinates, velocities, radii, angles, and timers to 2 decimal places (`Math.round(v * 100) / 100`); `applySnapshot` / `unpackSnapshot` on the client reconstructs full `RunState` render fields with safe defaults for omitted simulation-only fields.
- **Single shared serialization + transport compression:** One `JSON.stringify` per snapshot tick shared across all sockets in the room (`pendingLevelUps` is tiny and not secret in Co-op), paired with `ws` `perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 1 } }` (negotiated natively by browsers per RFC 7692, zero client JS).
- **Realistic bandwidth envelope:** Worst-case `120` enemies + `180` drops + `40` projectiles + `4` players is `~20–25 KB` raw JSON (`~4–5 KB` deflated; `~1.5–2.5 KB` deflated during typical `30–50` enemy waves) — `~320–400 KB/s` (`~2.6–3.2 Mbps`) peak outbound per full 4-player room at `20 Hz` (down from `~56 Mbps` uncompressed if full 35-field `EnemyState`s were sent).

### 5.6 Authoritative Room Server (`server/`)

- `server/roomManager.ts` — pure/testable room lifecycle & message handler (depends on a tiny `ClientSocket` interface `{ send(data: string): void; close(): void }`, **zero** real network sockets needed for Vitest unit tests!):
  - Constants: `MAX_ROOMS = 24`, `MAX_PLAYERS = 4`, `TICK_HZ = 60`, `SNAPSHOT_EVERY_N_TICKS = 3` (`20 Hz`), `MAX_INPUTS_PER_SEC = 75`, `IDLE_LOBBY_TIMEOUT_MS = 10 * 60 * 1000`, `CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"`.
  - Sanitization helpers: `sanitizeName(raw, maxLen, fallback)` (trim, strip `[\u0000-\u001f\u007f]`, collapse spaces), `isValidCharacterId`, `sanitizeInput` (finite numbers, booleans, optional `pickCardIndex` in `0|1|2`).
  - Input queueing: stores the latest `PlayerInput` per player, **latching** edge-triggered flags (`dash`, `megaphone`, `interact`, `pickCardIndex`) until the next `60 Hz` tick consumes them so a single-frame press arriving between 60 Hz ticks is never dropped!
  - `tickAll(nowMs)` steps each `"playing"` room (`stepSimulation(room.state, inputs, 1/60)`), accumulates `SimEvent[]`, broadcasts `snapshot` every 3rd tick (or immediately when `phase` or `stage` changed), and evicts expired idle lobbies.
  - Disconnect handling: in `"lobby"`, removes member, promotes first remaining member to `hostId`, deletes room if empty; in `"playing"`, calls `removePlayer(state, playerId)`, promotes `hostId` if needed, deletes room if empty. Broadcasts updated `room_list` to sockets not currently in a `"playing"` room whenever a public lobby is created, modified, started, or removed.
- `server/index.ts` — thin Node HTTP + `ws` entrypoint:
  - Reads `PORT` (default `3010`), `HOST` (default `127.0.0.1`), `ALLOWED_ORIGINS` (comma-separated, defaults to `https://cumvoteaza.ncmihai.dev,https://heaven.ncmihai.dev,http://localhost:5174,http://127.0.0.1:5174,http://localhost:4173,http://127.0.0.1:4173,http://localhost:3000`).
  - `GET /health` → `200 OK` JSON `{ ok: true, rooms, players, uptimeSec }`.
  - `WebSocketServer({ server, maxPayload: 4096, perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 1 } }, verifyClient })` validating `Origin` (when present) and running a `30 s` ping/pong dead-socket reaper.
  - Drift-compensating fixed-timestep accumulator loop (`1000 / 60` ms step, clamped to max `3` ticks per wake-up) with `SIGINT`/`SIGTERM` clean shutdown.
- `server/deploy/politicians-heaven.service` *(our call — matches `cumsevoteaza-web.service` from `deploy-box.yml`)*: **user-level `systemd` unit** (`~/.config/systemd/user/politicians-heaven.service` for user `ncm`, enabled/restarted via `XDG_RUNTIME_DIR=/run/user/1000 systemctl --user`), `WorkingDirectory=%h/projects/politicians-heaven`, `ExecStart=/usr/bin/node dist-server/index.mjs` (commented placeholder note to swap in `which node` if `nvm` is used), `Restart=always`, `NoNewPrivileges=true` (no `ProtectHome=true`, so `%h/projects` and user-local Node remain accessible). Accompanied by `server/deploy/README.md` with **both** the `/etc/cloudflared/config.yml` ingress snippet (`heaven.ncmihai.dev → http://127.0.0.1:3010`) and the Cloudflare Zero Trust Dashboard Public Hostname steps, plus a `PORTS.md` note (`3010`) and update steps.

### 5.7 Client Networking, Prediction & Interpolation (`src/net/roomClient.ts`, `src/net/sync.ts`)

- `src/net/roomClient.ts`:
  - Default server URL: `import.meta.env.VITE_MP_SERVER_URL?.trim() || (import.meta.env.DEV ? "ws://127.0.0.1:3010" : "wss://heaven.ncmihai.dev")`.
  - Connects lazily when the user enters **Multiplayer** (never opens a background socket while browsing Main Menu or playing Solo!).
  - Clean status state machine: `"disconnected" | "connecting" | "connected" | "offline"`. Exponential backoff retry (`1.5 s`, `3 s`, `6 s`, then `"offline"` with manual `Reîncearcă` button); periodic `ping` every `10 s` for latency tracking (shown optionally next to status).
  - Cleanly closes socket on `leave_room` → returning to Main Menu (stays connected while switching between Lobby and Room Browser).
- `src/net/sync.ts` (pure, testable in Vitest without `WebSocket`!):
  - `applySnapshot(localState, snapshot, localPlayerId)`:
    - Updates scalar fields, `teleporter`, `openedChestIds`, rebuilds deterministic local `5×5` `activeChunks` + `chests` around the local player (using `generateChunk(seed, cx, cz, worldPlayerCount)`).
    - Reconciles local player: snaps if `stage` changed or distance error `≥ 3.0 u` (e.g. Teleporter warp / stage advance); otherwise stores server anchor + replays pending buffered inputs (`seq > serverPlayer.lastInputSeq`) using `moveCircleSubstepped` and `computePlayerStats`, storing a smooth visual blend offset `(errX, errZ)` decayed each frame (`exp(-14 * dt)`).
    - Stores target `(x, z, yaw)` maps for remote players and enemies (snapping if distance `> 8.0 u` or newly spawned).
  - `stepCoopInterpolation(state, dt, localPlayerId, input, colliders)`:
    - Advances local player movement prediction locally (using `moveCircleSubstepped`), smoothly blends reconciliation offset, interpolates remote players & enemies (`1 - Math.exp(-15 * dt)`), and lightly extrapolates projectiles (`x += vx * dt`, `z += vz * dt`) between `20 Hz` snapshots.
  - Spatial SFX & shake filtering in `main.ts`:
    - Skip remote `hitConfirm` / `nerf` / `holy` / `coin` if `ev.x !== undefined && distToLocal > 24`.
    - Apply `shake` only in Solo, or in Co-op when `ev.intensity >= 0.45` (boss/special) or local player just got hit (`playerHit` damageNumber).
    - Show `toast` only when `!ev.playerId || ev.playerId === localPlayerId`.

### 5.8 Deferred Deploy Step — Host Site CSP Update (`cumsevoteaza`)

**Out of scope for the Stage 2 implementation plan *(our call)*:** keep `/Users/ncmihai/Desktop/SITE CWN/cumsevoteaza` completely untouched during Stage 2 coding and local verification. When the owner asks to deploy Stage 2 to `cumvoteaza.ncmihai.dev`, apply this single-line edit in the same commit as the `dist/` sync and `CHANGELOG.md` entry:
- `cumsevoteaza/apps/web/next.config.ts:31`: update `connect-src 'self' https://cloudflareinsights.com` → `connect-src 'self' https://cloudflareinsights.com https://heaven.ncmihai.dev wss://heaven.ncmihai.dev` (currently served under `Content-Security-Policy-Report-Only`).

### 5.9 File Layout Summary

- **New pure/shared modules:**
  - `src/game/settings.ts` + `src/game/settings.test.ts`
  - `src/net/protocol.ts`
  - `src/net/sync.ts` + `src/net/sync.test.ts`
  - `src/net/roomClient.ts`
- **New server modules:**
  - `server/roomManager.ts` + `server/roomManager.test.ts`
  - `server/index.ts`
  - `server/deploy/politicians-heaven.service`
  - `server/deploy/README.md`
  - `tsconfig.server.json`
- **New UI module:**
  - `src/render/menuUi.ts` (Main Menu, Single Player showcase overlay, Multiplayer browser, Lobby, Setări modal, Iteme/Codex *20MTD* modal)
- **Updated modules:**
  - `package.json` (`ws`, `@types/ws`, `tsx`, scripts `dev:server`, `build:server`, `start:server`, updated `typecheck`)
  - `.gitignore` (add `dist-server`)
  - `src/game/types.ts` (`RunState.worldPlayerCount`)
  - `src/game/simulation.ts` (`worldPlayerCount` initialized & used in `syncActiveChunks`, preserved in `advanceStage`)
  - `src/render/scene.ts` (`updateMenuCamera`, `setScreenShakeEnabled`)
  - `src/render/audio.ts` (`setVolume`, `setMuted`)
  - `src/render/characterModels.ts` (optional `nameplate` sprite, `reviveBeam`, `reviveRing`, disposal)
  - `src/render/hud.ts` (remove Title overlay into `menuUi.ts`; add non-blocking Co-op level-up strip, Co-op live Pause modal, `Iteme`/`Setări` buttons, host-only Stage Clear/Victory controls, downed-ally edge indicators & local downed banner)
  - `src/style.css` (menu screens, 3D showcase arrows, room browser, lobby, settings, Codex *20MTD*, Co-op bottom level-up strip, live pause badge, revive banners)
  - `src/main.ts` (screen state machine, settings wiring, Solo vs Co-op loop, prediction/interpolation, `RoomClient` integration, local `Esc` overlay in Co-op)

---

## 6. Left to the Builder

- Exact CSS spacing, button gradients, arrow SVG/glyph sizing, and scrollbars for Main Menu, Single Player showcase, Multiplayer room browser, Lobby slots, Setări modal, and Codex *20MTD* tabs (while preserving the Golden Hour palette and keeping the 3D character unobstructed on Main Menu and Single Player).
- Exact reconnect backoff jitter, `RoomClient` ping display wording, and whether `input` sends every tick (`60 Hz`) or throttles to `30 Hz` when identical to the previous input (as long as edge-triggered flags are always sent immediately and latched server-side).
- Exact `NetSnapshot` numeric rounding helpers and `reviveBeam` cylinder radius/opacity, staying within `SHARED_GEO` / module-level materials with zero leaks.
- Exact wording of Romanian labels and toast messages, provided comma-below diacritics pass `src/copy.test.ts` and all user-supplied strings render via `textContent`.
