import { METRO, METRO_RADIUS, PLACES, RAIL, type MetroId, type MetroStop, type PlaceId, type Spot, type StationId, edgeShare } from "./city";
import { ITEM_MAP, MAX_ITEM_LEVEL, rollChestChoices } from "./items";
import { LAWS } from "./laws";
import { DUO_LEVEL, SYNERGY_MAP } from "./synergies";
import type { Collider, EnemyKind, EnemyState, ItemId, PlayerState, RunState, SimEvent, UpgradeChoice } from "./types";

/**
 * Places in the city that do something: a law signed at Palatul Victoria, a weapon swapped at Obor, a pardon from
 * Cotroceni, a barbecue in Parcul Carol, a shell game in Berceni, the metro and the late train. Each player gets each gift
 * once in a cycle of three stages.
 */

export interface PlacesContext {
  state: RunState;
  dt: number;
  colliders: readonly Collider[];
  events: SimEvent[];
  rand: () => number;
  spawnEnemy: (kind: EnemyKind, x: number, z: number) => EnemyState;
  spawnSpot: (near: PlayerState) => Spot | null;
  offer: (player: PlayerState, choices: UpgradeChoice[]) => void;
  /** The cards under the ones just taken away may be out of date. */
  refreshCards: (player: PlayerState) => void;
  hurtPlayer: (player: PlayerState, amount: number) => void;
  hurtEnemy: (enemy: EnemyState, amount: number) => void;
  chestCost: (player: PlayerState) => number;
}

export interface PlacesState {
  /** Parcul Carol: seconds until the mici are done; 0 = no fire. */
  grill: number;
  grillUsed: boolean;
  shells: ShellGame | null;
  /** Games of alba-neagra already played. */
  shellGames: number;
  train: Train | null;
  nextTrainAt: number;
}

export function freshPlaces(elapsed: number): PlacesState {
  return { grill: 0, grillUsed: false, shells: null, shellGames: 0, train: null, nextTrainAt: elapsed + 24 };
}

const near = (p: Spot, q: Spot, r: number): boolean => Math.hypot(p.x - q.x, p.z - q.z) <= r;

/** Stands at a place whose gift they have not had yet. */
export function placeFor(p: PlayerState): PlaceId | null {
  for (const place of Object.values(PLACES)) if (near(p, place, place.radius) && !p.visited.includes(place.id)) return place.id;
  return null;
}

export function metroAt(p: Spot): MetroStop | null {
  return METRO.find((m) => near(p, m, METRO_RADIUS)) ?? null;
}

// --- Palatul Victoria ---------------------------------------------------------------------------------------------------

/** Seconds in the square until the ordinance is signed. */
export const LAW_SEC = 14;

function signLaws(ctx: PlacesContext, alive: readonly PlayerState[]): void {
  for (const p of alive) {
    const here = !p.visited.includes("ordonanta") && near(p, PLACES.ordonanta, PLACES.ordonanta.radius);
    if (!here) {
      p.hold = 0;
      continue;
    }
    p.hold += ctx.dt;
    if (p.hold < LAW_SEC) continue;
    p.hold = 0;
    p.visited.push("ordonanta");
    const pool = [...LAWS];
    const drawn = Array.from({ length: 3 }, () => pool.splice(Math.floor(ctx.rand() * pool.length), 1)[0]!);
    ctx.offer(p, drawn.map((l) => ({ kind: "law", lawId: l.id })));
    ctx.events.push({ kind: "sfx", sound: "unlock", x: p.x, z: p.z });
    ctx.events.push({ kind: "toast", playerId: p.id, message: "Ordonanță de urgență, dată noaptea. Ce lege semnezi?", accent: "#ffd23f" });
  }
}

// --- Obor ---------------------------------------------------------------------------------------------------------------

/** Two swaps, one of your weapons for another of the same level, and the right to walk away. */
export function swapOffers(p: PlayerState, rand: () => number): UpgradeChoice[] {
  const weapons = Object.values(ITEM_MAP).filter((i) => i.category === "weapon").map((i) => i.id);
  const mine = weapons.filter((id) => p.items[id] > 0 && p.items[id] <= MAX_ITEM_LEVEL);
  const others = weapons.filter((id) => p.items[id] === 0);
  const offers: UpgradeChoice[] = [];
  for (let i = 0; i < 2 && mine.length > 0 && others.length > 0; i++) {
    const from = mine[Math.floor(rand() * mine.length)]!;
    const to = others.splice(Math.floor(rand() * others.length), 1)[0]!;
    offers.push({ kind: "swap", from, to });
  }
  return offers.length > 0 ? [...offers, { kind: "keep" }] : [];
}

/** The new weapon takes over the level of the old one, and the Duos that needed the old one are lost. */
export function swapWeapon(p: PlayerState, from: ItemId, to: ItemId): void {
  p.items[to] = p.items[from];
  p.items[from] = 0;
  p.synergies = p.synergies.filter((id) => SYNERGY_MAP[id].requires.every((item) => p.items[item] >= DUO_LEVEL));
}

// --- Berceni: alba-neagra -------------------------------------------------------------------------------------------------

/** Where the three boxes stand on the street, from the middle of the place. */
export const BOX_GAP = 2.6;
const SHOW_SEC = 1.3;
const PICK_SEC = 9;
const REVEAL_SEC = 1.6;
const MAX_GAMES = 3;

export interface ShellGame {
  by: string;
  phase: "show" | "shuffle" | "pick" | "reveal";
  /** Seconds left in this phase, or in the current swap while shuffling. */
  timer: number;
  /** Which box stands in each spot, left to right. */
  order: [number, number, number];
  /** The two spots trading places right now, and how long a swap takes. */
  swap: [number, number] | null;
  pace: number;
  left: number;
  prize: number;
  picked: number | null;
}

/** Middle of a spot on the street. */
export function boxSpot(spot: number): Spot {
  return { x: PLACES.alba.x + (spot - 1) * BOX_GAP, z: PLACES.alba.z };
}

export function shellPrice(chestCost: number): number {
  return Math.round(chestCost / 2);
}

function nextSwap(game: ShellGame, rand: () => number): void {
  const a = Math.floor(rand() * 3);
  game.swap = [a, (a + 1 + Math.floor(rand() * 2)) % 3];
  game.timer = game.pace;
  game.left -= 1;
}

function playShells(ctx: PlacesContext): void {
  const { state, events, rand } = ctx;
  const game = state.places.shells;
  if (!game) return;
  const player = state.players[game.by];
  game.timer -= ctx.dt;
  if (game.timer > 0) return;
  if (game.phase === "show") {
    game.phase = "shuffle";
    nextSwap(game, rand);
  } else if (game.phase === "shuffle") {
    const [a, b] = game.swap!;
    [game.order[a], game.order[b]] = [game.order[b]!, game.order[a]!];
    if (game.left > 0) nextSwap(game, rand);
    else {
      game.phase = "pick";
      game.swap = null;
      game.timer = PICK_SEC;
      if (player) events.push({ kind: "toast", playerId: player.id, message: "Unde e premiul? Stai lângă cutie și apasă F.", accent: "#ffd23f" });
    }
  } else if (game.phase === "pick") {
    // Too slow: they pick up the boxes and are gone
    game.phase = "reveal";
    game.timer = REVEAL_SEC;
  } else {
    state.places.shells = null;
  }
}

function betOnShells(ctx: PlacesContext, p: PlayerState): boolean {
  const { state, events } = ctx;
  const game = state.places.shells;
  if (game) {
    if (game.phase !== "pick" || game.by !== p.id) return true;
    const spot = [0, 1, 2].reduce((best, s) => (Math.abs(boxSpot(s).x - p.x) < Math.abs(boxSpot(best).x - p.x) ? s : best), 0);
    const won = game.order[spot] === game.prize;
    game.phase = "reveal";
    game.timer = REVEAL_SEC;
    game.picked = spot;
    events.push({ kind: "sfx", sound: won ? "chest" : "lose", x: p.x, z: p.z });
    if (won) ctx.offer(p, rollChestChoices(ctx.rand, p));
    events.push({ kind: "toast", playerId: p.id, message: won ? "Ai nimerit! Alege ca dintr-un cufăr." : "O cărămidă învelită în ziar. Data viitoare, sigur!", accent: won ? "#ffd23f" : "#ff595e" });
    return true;
  }
  if (state.places.shellGames >= MAX_GAMES) {
    events.push({ kind: "toast", playerId: p.id, message: "„Gata, șefu', vine poliția!”", accent: "#ffd166" });
    return true;
  }
  const price = shellPrice(ctx.chestCost(p));
  if (p.gold < price) {
    events.push({ kind: "toast", playerId: p.id, message: `Alba-neagra costă ${price} aur (ai ${p.gold}).`, accent: "#ffd166" });
    return true;
  }
  p.gold -= price;
  const round = state.places.shellGames++;
  state.places.shells = { by: p.id, phase: "show", timer: SHOW_SEC, order: [0, 1, 2], swap: null, pace: 0.5 - 0.09 * round, left: 6 + round * 2, prize: Math.floor(ctx.rand() * 3), picked: null };
  events.push({ kind: "sfx", sound: "cash", x: p.x, z: p.z });
  events.push({ kind: "toast", playerId: p.id, message: "Ia uite-aici, șefu'! Urmărește cutia.", accent: "#ffd23f" });
  return true;
}

// --- Parcul Carol ---------------------------------------------------------------------------------------------------------

export const GRILL_SEC = 9;
const GRILL_CROWD: readonly EnemyKind[] = ["reporter", "reporter", "anchor", "paparazzi", "reporter", "cameraman", "reporter", "paparazzi"];

function lightGrill(ctx: PlacesContext, p: PlayerState): void {
  const { state, events } = ctx;
  state.places.grill = GRILL_SEC;
  state.places.grillUsed = true;
  events.push({ kind: "sfx", sound: "grill", x: p.x, z: p.z });
  events.push({ kind: "toast", message: "Mici și bere la alegători! Mirosul se simte în tot cartierul.", accent: "#ff8c42" });
  for (const kind of GRILL_CROWD) {
    const spot = ctx.spawnSpot(p);
    if (spot) ctx.spawnEnemy(kind, spot.x, spot.z);
  }
}

function serveGrill(ctx: PlacesContext, alive: readonly PlayerState[]): void {
  const { places } = ctx.state;
  if (places.grill <= 0) return;
  places.grill = Math.max(0, places.grill - ctx.dt);
  if (places.grill > 0) return;
  const { x, z, radius } = PLACES.carol;
  for (const p of alive) {
    if (!near(p, PLACES.carol, radius)) continue;
    const healed = Math.round(p.maxHp - p.hp);
    p.hp = p.maxHp;
    if (healed > 0) ctx.events.push({ kind: "damageNumber", x: p.x, z: p.z, amount: healed, heal: true });
  }
  ctx.events.push({ kind: "sfx", sound: "heal", x, z });
  ctx.events.push({ kind: "shockwave", x, z, radius, color: "#52d17a" });
}

// --- M2 -------------------------------------------------------------------------------------------------------------------

export const TICKET = 5;
/** The train comes this long after you bought the ticket; leave the platform and you miss it. */
export const METRO_WAIT_SEC = 4;

const STOP_OF: Partial<Record<StationId, MetroId>> = { pipera: "pipera", victoria: "victoriei", justitie: "unirii", parlament: "unirii", berceni: "berceni" };

/** Three stops at most: first the ones next to where people can still vote. */
export function metroOffers(state: RunState, from: MetroStop): UpgradeChoice[] {
  const useful = (state.teleporter.chosen ? [state.teleporter.station] : state.open).map((id) => STOP_OF[id]).filter((id): id is MetroId => Boolean(id));
  const stops = [...new Set<MetroId>([...useful, "eroii", "universitate", "unirii", "victoriei"])].filter((id) => id !== from.id);
  return stops.slice(0, 3).map((stop) => ({ kind: "metro", stop }));
}

/** Where the map of the line is waiting among a player's cards; -1 if it is not. */
const metroMapOf = (p: PlayerState): number => p.pendingLevelUps.findIndex((cards) => cards[0]?.kind === "metro");

function rideMetro(ctx: PlacesContext, alive: readonly PlayerState[]): void {
  for (const p of alive) {
    // In co-op the game goes on while the map is open: whoever walks away from the platform puts it back
    const map = metroMapOf(p);
    if (map >= 0 && !metroAt(p)) {
      p.pendingLevelUps.splice(map, 1);
      ctx.refreshCards(p);
    }
    if (!p.ride) continue;
    const from = metroAt(p);
    if (!from) {
      p.ride = null;
      ctx.events.push({ kind: "toast", playerId: p.id, message: "Ai pierdut metroul.", accent: "#ff595e" });
      continue;
    }
    p.ride.left -= ctx.dt;
    if (p.ride.left > 0) continue;
    const to = METRO.find((m) => m.id === p.ride!.to)!;
    // Everyone waiting on the same platform gets on, unless they go somewhere else
    for (const q of alive) {
      if (q !== p && (!near(q, from, METRO_RADIUS) || (q.ride && q.ride.to !== to.id))) continue;
      const a = (q.slot * Math.PI) / 2;
      q.x = to.x + Math.cos(a) * 2.4;
      q.z = to.z + 3 + Math.sin(a) * 1.4;
      q.ride = null;
      q.invulnTimer = Math.max(q.invulnTimer, 1.5);
      ctx.events.push({ kind: "toast", playerId: q.id, message: `Urmează stația ${to.name}. Atenție, se deschid ușile!`, accent: "#7f9cf0" });
    }
    ctx.events.push({ kind: "sfx", sound: "metro", x: to.x, z: to.z });
  }
}

// --- The late train ---------------------------------------------------------------------------------------------------------

// The station at Filaret, the first in Bucharest, was closed in 1960; today it is a bus terminal.
export const TRAIN_WARN_SEC = 2.6;
export const TRAIN_LENGTH = 58;
const TRAIN_SPEED = 44;
const TRAIN_HALF = 1.9;
const TRAIN_EVERY = [34, 50] as const;
/** It only bothers to come when somebody is this close to the rails, and passes this far on both sides of them. */
const TRAIN_NOTICES = 46;
const TRAIN_RUN = 95;
const TRAIN_DAMAGE = 900;
const TRAIN_HURTS = 40;

export interface Train {
  /** Seconds until it comes; then 0. */
  warn: number;
  /** Front of the engine, which way it goes, and where it disappears. */
  z: number;
  dir: 1 | -1;
  to: number;
  /** Who it already ran over (server only). */
  hit: number[];
  hitPlayers: string[];
}

function runTrain(ctx: PlacesContext, alive: readonly PlayerState[]): void {
  const { state, events } = ctx;
  const { places } = state;
  const { train } = places;
  if (!train) {
    if (state.elapsed < places.nextTrainAt) return;
    const p = alive.find((q) => Math.abs(q.x - RAIL.x) < TRAIN_NOTICES && q.z > RAIL.fromZ && q.z < RAIL.toZ);
    if (!p) return;
    const dir = ctx.rand() < 0.5 ? 1 : -1;
    places.train = { warn: TRAIN_WARN_SEC, z: p.z - dir * TRAIN_RUN, dir, to: p.z + dir * TRAIN_RUN, hit: [], hitPlayers: [] };
    events.push({ kind: "sfx", sound: "horn", x: RAIL.x, z: p.z });
    events.push({ kind: "toast", message: "Trenul de Filaret intră în stație, cu 66 de ani întârziere. Eliberați linia!", accent: "#ff595e" });
    return;
  }
  if (train.warn > 0) {
    train.warn = Math.max(0, train.warn - ctx.dt);
    return;
  }
  const back = train.z - train.dir * TRAIN_LENGTH;
  train.z += train.dir * TRAIN_SPEED * ctx.dt;
  const min = Math.min(train.z, back);
  const max = Math.max(train.z, back);
  const under = (x: number, z: number, r: number): boolean => Math.abs(x - RAIL.x) < TRAIN_HALF + r && z > min - r && z < max + r;
  for (const e of state.enemies) {
    if (e.hp <= 0 || train.hit.includes(e.id) || !under(e.x, e.z, e.radius)) continue;
    train.hit.push(e.id);
    ctx.hurtEnemy(e, TRAIN_DAMAGE * (1 + 0.6 * (state.stage - 1)));
    e.knockVx += (e.x < RAIL.x ? -1 : 1) * 26;
  }
  for (const p of alive) {
    if (train.hitPlayers.includes(p.id) || p.invulnTimer > 0 || !under(p.x, p.z, 0.72)) continue;
    train.hitPlayers.push(p.id);
    ctx.hurtPlayer(p, TRAIN_HURTS);
    p.x = RAIL.x + (p.x < RAIL.x ? -1 : 1) * (TRAIN_HALF + 1.6);
  }
  if ((train.z - train.dir * TRAIN_LENGTH - train.to) * train.dir < 0) return;
  places.train = null;
  places.nextTrainAt = state.elapsed + TRAIN_EVERY[0] + ctx.rand() * (TRAIN_EVERY[1] - TRAIN_EVERY[0]);
}

// ------------------------------------------------------------------------------------------------------------------------

export function tickPlaces(ctx: PlacesContext, alive: readonly PlayerState[]): void {
  signLaws(ctx, alive);
  playShells(ctx);
  serveGrill(ctx, alive);
  rideMetro(ctx, alive);
  runTrain(ctx, alive);
}

/** F at one of the places. Returns false if there is nothing to do here. */
export function usePlace(ctx: PlacesContext, p: PlayerState): boolean {
  const { state, events } = ctx;
  if (near(p, PLACES.alba, PLACES.alba.radius)) return betOnShells(ctx, p);
  if (near(p, PLACES.obor, PLACES.obor.radius) && !p.visited.includes("obor")) {
    const offers = swapOffers(p, ctx.rand);
    if (offers.length === 0) {
      events.push({ kind: "toast", playerId: p.id, message: "N-ai încă o armă de dat la schimb.", accent: "#ffd166" });
      return true;
    }
    p.visited.push("obor");
    ctx.offer(p, offers);
    return true;
  }
  if (near(p, PLACES.cotroceni, PLACES.cotroceni.radius) && !p.visited.includes("cotroceni")) {
    p.visited.push("cotroceni");
    p.pardon = true;
    events.push({ kind: "sfx", sound: "saved", x: p.x, z: p.z });
    events.push({ kind: "shockwave", x: p.x, z: p.z, radius: 5, color: "#ffd23f" });
    events.push({ kind: "toast", playerId: p.id, message: "Decret de grațiere: prima lovitură mortală nu se pune.", accent: "#ffd23f" });
    return true;
  }
  if (near(p, PLACES.carol, PLACES.carol.radius) && !state.places.grillUsed) {
    lightGrill(ctx, p);
    return true;
  }
  const stop = metroAt(p);
  if (stop && !p.ride) {
    if (metroMapOf(p) >= 0) return true;
    if (p.gold < TICKET) {
      events.push({ kind: "toast", playerId: p.id, message: `Un bilet de metrou costă ${TICKET} aur.`, accent: "#ffd166" });
      return true;
    }
    ctx.offer(p, metroOffers(state, stop));
    return true;
  }
  return false;
}

/** What the place under your feet has to say; "[F]" marks what the key does. */
export function placePrompt(state: RunState, p: PlayerState, chestCost: number): string | null {
  const { places } = state;
  if (p.ride) return `Metroul vine în ${Math.ceil(p.ride.left)} s. Rămâi pe peron!`;
  if (near(p, PLACES.alba, PLACES.alba.radius)) {
    const game = places.shells;
    if (game?.by === p.id && game.phase === "pick") return `[F] Alege cutia de lângă tine (${Math.ceil(game.timer)} s)`;
    if (game) return game.phase === "reveal" ? null : "Urmărește cutia cu premiul!";
    return places.shellGames >= MAX_GAMES ? null : `[F] Alba-neagra: pui ${shellPrice(chestCost)} aur, câștigi cât un cufăr`;
  }
  if (near(p, PLACES.carol, PLACES.carol.radius)) {
    if (places.grill > 0) return `Mai sunt ${Math.ceil(places.grill)} s până la mici. Rămâi la masă!`;
    return places.grillUsed ? null : "[F] Mici și bere: viața la loc, dar mirosul cheamă hoarda";
  }
  const here = placeFor(p);
  if (here === "ordonanta") return `Ține piața încă ${Math.ceil(LAW_SEC - p.hold)} s și dai o ordonanță de urgență`;
  if (here === "obor") return "[F] Schimbă o armă cu alta, de același nivel";
  if (here === "cotroceni") return "[F] Cere o grațiere: prima lovitură mortală nu se pune";
  if (metroAt(p)) return `[F] Metrou: ${TICKET} aur biletul`;
  return null;
}

/** Buys the ticket chosen on the map of the line. */
export function boardMetro(p: PlayerState, stop: MetroId, events?: SimEvent[]): void {
  p.gold = Math.max(0, p.gold - TICKET);
  p.ride = { to: stop, left: METRO_WAIT_SEC };
  events?.push({ kind: "toast", playerId: p.id, message: `Metroul spre ${METRO.find((m) => m.id === stop)!.name} vine în ${METRO_WAIT_SEC} secunde. Rămâi pe peron!`, accent: "#7f9cf0" });
}

/** Is the train about to run over this point? For whoever draws the warning, and for the bots. */
export function onRails(x: number, z: number): boolean {
  return Math.abs(x - RAIL.x) < TRAIN_HALF + 0.9 && edgeShare(x, z) < 1;
}

