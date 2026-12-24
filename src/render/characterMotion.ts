import * as THREE from "three";
import { DASH_DURATION, aimSway } from "../game/simulation";
import type { CharacterId, PlayerState } from "../game/types";
import type { CharacterRig } from "./characterModels";
import { clamp, lerp, Spring, toward } from "./rig";

// How a candidate moves. Nothing is recorded: every frame starts from what the player is doing (speed, Dodge, shots, blows)
// and the pose is a blend of those. The engine is Dragon Arena's (src/dragons/animator.js); what is new here is the throw,
// because these four throw things at people, the roll, and hanging by a thread for whoever gets suspended.

/** What the pose remembers from one frame to the next. */
export interface Motion {
  /** Seconds it has been moving. The clock of the game stops with the game, and in co-op it comes in jumps. */
  clock: number;
  stride: number;
  run: number;
  /** Which way the feet go, seen by the figure itself, and its speed there. */
  dirX: number;
  dirZ: number;
  vf: number;
  vs: number;
  af: number;
  as: number;
  tiltX: Spring;
  tiltZ: Spring;
  squash: Spring;
  hitX: Spring;
  hitZ: Spring;
  shake: number;
  wound: number;
  /** The last throw: seconds since, and how long until the next one. */
  cooldown: number;
  since: number;
  period: number;
  right: THREE.Vector3;
  left: THREE.Vector3;
  special: number;
  /** Seconds into a Dodge, below 0 outside of one; and the timer of the game when last seen. */
  rollT: number;
  dash: number;
  /** On the ground: seconds since the fall, how much of it is left while getting up, and which way it went. */
  fallT: number;
  lie: number;
  pushX: number;
  pushZ: number;
  hang: number;
  cheer: number;
}

export function createMotion(right: THREE.Vector3, left: THREE.Vector3): Motion {
  return {
    clock: 0,
    stride: 0,
    run: 0,
    dirX: 0,
    dirZ: 1,
    vf: 0,
    vs: 0,
    af: 0,
    as: 0,
    tiltX: new Spring(150, 15),
    tiltZ: new Spring(150, 15),
    squash: new Spring(260, 15),
    hitX: new Spring(230, 14),
    hitZ: new Spring(230, 14),
    shake: 0,
    wound: 0,
    cooldown: 0,
    since: 9,
    period: 0.4,
    right: right.clone(),
    left: left.clone(),
    special: 0,
    rollT: -1,
    dash: 0,
    fallT: -1,
    lie: 0,
    pushX: 0,
    pushZ: -1,
    hang: 0,
    cheer: 0,
  };
}

/** Falling over takes this long; the rest of the time they lie there. */
const FALL_SEC = 0.36;
const RISE_SEC = 0.32;
const SPECIAL_SEC = 0.95;
/** Middle of the figure, which a roll turns around. */
const MIDDLE = 1.15;

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** Where the right hand goes in a throw, from the ground between the feet: letting go, following through, reaching back. */
const RELEASE = v(-0.34, 1.86, 1.08);
const FOLLOW = v(-0.2, 0.98, 0.92);
const BACK = v(-0.92, 2.12, -0.42);
/** Where the left hand takes what it holds during the Special. */
const SPEECH: Record<CharacterId, THREE.Vector3> = {
  sosoaca: v(0.1, 1.74, 0.82),
  vadim: v(0.13, 1.62, 0.66),
  basescu: v(0.5, 2.45, 0.42),
  becali: v(0.3, 2.62, 0.28),
};

const AXIS = v(0, 0, 0);
const TURN = new THREE.Quaternion();
const _to = v(0, 0, 0);
const _at = v(0, 0, 0);
const smooth = (k: number): number => k * k * (3 - 2 * k);

/** The path of the throwing hand; `s` runs from one throw (0) to the next (1). */
function throwing(s: number, rest: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  if (s < 0.2) return out.copy(RELEASE).lerp(FOLLOW, smooth(s / 0.2));
  if (s < 0.5) return out.copy(FOLLOW).lerp(rest, smooth((s - 0.2) / 0.3));
  if (s < 0.86) return out.copy(rest).lerp(BACK, smooth((s - 0.5) / 0.36));
  return out.copy(BACK);
}

export interface Around {
  /** Whoever stands closest: blows push away from there. */
  threat?: { x: number; z: number } | null;
  /** The elections are won. */
  won?: boolean;
  /** The run is lost: nobody is coming to help them up. */
  lost?: boolean;
}

/** Poses the whole figure. With `dt` 0 it holds still, and a fresh one stands at rest. */
export function moveCandidate(rig: CharacterRig, p: PlayerState, dt: number, around: Around = {}): void {
  const m = rig.motion;
  const s = Math.sin(p.yaw);
  const c = Math.cos(p.yaw);
  const down = p.status === "downed";
  m.clock += dt;
  const time = m.clock;
  // Counted here from the moment it starts: a teammate's timer only arrives a few times per roll
  if (p.dashTimer > m.dash + 0.02) m.rollT = DASH_DURATION - p.dashTimer;
  else if (m.rollT >= 0) m.rollT += dt;
  m.dash = p.dashTimer;
  if (down || m.rollT >= DASH_DURATION) {
    if (m.rollT >= DASH_DURATION) m.squash.v -= 3.6;
    m.rollT = -1;
  }
  const roll = m.rollT < 0 ? -1 : clamp(m.rollT / DASH_DURATION, 0, 1);
  /** A direction on the ground, as the figure sees it. */
  const local = (x: number, z: number): [number, number] => {
    const far = Math.hypot(x, z) || 1;
    return [(x * c - z * s) / far, (x * s + z * c) / far];
  };

  // ---------- What is going on ----------
  if (dt > 0) {
    const vx = down ? 0 : p.vx;
    const vz = down ? 0 : p.vz;
    const vf = vx * s + vz * c;
    const vs = vx * c - vz * s;
    const speed = Math.hypot(vf, vs);
    m.af = toward(m.af, clamp((vf - m.vf) / Math.max(dt, 0.004), -80, 80), 10, dt);
    m.as = toward(m.as, clamp((vs - m.vs) / Math.max(dt, 0.004), -80, 80), 10, dt);
    m.vf = vf;
    m.vs = vs;
    if (speed > 0.5) {
      m.dirX = toward(m.dirX, vs / speed, 14, dt);
      m.dirZ = toward(m.dirZ, vf / speed, 14, dt);
    }
    m.run = toward(m.run, roll < 0 ? Math.min(1, speed / 5) : 0, 14, dt);
    if (roll < 0) m.stride += dt * Math.min(speed, 17) * 1.5;

    if (p.hitFlashTimer > m.wound + 0.02) {
      const t = around.threat;
      const [x, z] = t ? local(p.x - t.x, p.z - t.z) : [0, -1];
      m.pushX = x;
      m.pushZ = z;
      m.hitX.v += x * 4.6;
      m.hitZ.v += z * 4.6;
      m.shake = 0.14;
    }
    m.wound = p.hitFlashTimer;
    m.shake = Math.max(0, m.shake - dt);

    // A new throw: the cooldown has just been set again
    m.since += dt;
    if (p.fireCooldown > m.cooldown + 0.02) {
      m.since = 0;
      m.period = clamp(p.fireCooldown, 0.09, 1.2);
      m.tiltX.v += 1.1 * Math.min(1, m.period / 0.3);
    }
    m.cooldown = p.fireCooldown;

    if (p.megaphoneAnimTimer > m.special + 0.1) m.squash.v -= 3.2;
    m.special = p.megaphoneAnimTimer;

    if (down) {
      if (m.fallT < 0) {
        const t = around.threat;
        if (t) [m.pushX, m.pushZ] = local(p.x - t.x, p.z - t.z);
        m.fallT = 0;
      }
      m.fallT += dt;
      m.lie = 1;
    } else if (m.lie > 0) {
      m.fallT = -1;
      m.lie = Math.max(0, m.lie - dt / RISE_SEC);
      if (m.lie === 0) m.squash.v += 3;
    }
    m.hang = toward(m.hang, p.suspendedTimer > 0 ? 1 : 0, p.suspendedTimer > 0 ? 9 : 14, dt);
    m.cheer = toward(m.cheer, around.won ? 1 : 0, 10, dt);
  }

  const { run, stride, hang, cheer } = m;
  const step = Math.sin(stride);
  const still = 1 - run;
  const sway = aimSway(p);

  // ---------- The whole figure ----------
  const fig = rig.rig;
  const lean = clamp(m.vf / 10, -1, 1.4) * 0.13 + clamp(m.af * 0.006, -0.26, 0.24) + sway * 0.16 * clamp(m.vf / 10, -1, 1);
  const side = clamp(m.vs / 10, -1, 1.4) * 0.13 + clamp(m.as * 0.005, -0.2, 0.2) + sway * 0.14 * clamp(m.vs / 10, -1, 1);
  const tx = m.tiltX.step(dt, lean * (1 - hang));
  const tz = m.tiltZ.step(dt, -side * (1 - hang));
  const hx = m.hitX.step(dt);
  const hz = m.hitZ.step(dt);
  const sq = clamp(m.squash.step(dt), -0.32, 0.3);
  const quiver = m.shake > 0 ? (m.shake / 0.14) * 0.12 * Math.sin(time * 90) : 0;
  const shout = p.megaphoneAnimTimer > 0 && !down ? clamp(1 - p.megaphoneAnimTimer / SPECIAL_SEC, 0, 1) : -1;
  const speaking = shout >= 0 ? Math.min(1, shout / 0.12, (1 - shout) / 0.15) : 0;
  const loud = rig.characterId === "sosoaca" || rig.characterId === "vadim" ? speaking : 0;

  fig.rotation.set(tx + hz * 0.85 + loud * 0.1, 0, tz - hx * 0.85 + Math.sin(time * 2.6) * 0.16 * hang);
  fig.position.set(quiver + loud * 0.03 * Math.sin(time * 70), hang * (0.85 + 0.1 * Math.sin(time * 3.1)) + cheer * Math.abs(Math.sin(time * 7)) * 0.4, 0);
  fig.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);

  // ---------- Legs: they step where the player goes, not where the player looks ----------
  let angle = Math.atan2(m.dirX, m.dirZ);
  let way = 1;
  if (Math.abs(angle) > Math.PI / 2) {
    angle -= Math.sign(angle) * Math.PI;
    way = -1;
  }
  const twist = angle * 0.55 * run;
  const across = angle - twist;
  rig.legs.forEach((leg, i) => {
    const which = i ? -1 : 1;
    const swing = step * which * way * run * 0.85;
    leg.rotation.set(-swing * Math.cos(across), twist, swing * Math.sin(across));
    leg.position.y = rig.hips + Math.max(0, Math.cos(stride) * which) * run * 0.13;
    if (hang > 0.01) leg.rotation.x = lerp(leg.rotation.x, Math.sin(time * 5 + i * 2.4) * 0.45, hang);
  });

  // ---------- Body and head ----------
  const s01 = m.since / m.period;
  const busy = shout < 0 && !down && hang < 0.3 && m.since < Math.min(m.period * 1.25 + 0.06, 1.3);
  const reach = clamp(m.period / 0.32, 0.4, 1);
  // The shoulders go back with the hand and come around with the throw
  const wind = busy ? (s01 < 0.5 ? lerp(0.34, 0, smooth(clamp(s01 / 0.5, 0, 1))) : -0.36 * smooth(clamp((s01 - 0.5) / 0.36, 0, 1))) * reach : 0;
  rig.body.position.y = rig.hips + Math.abs(step) * 0.1 * run + Math.sin(time * 2.3) * 0.02 * still;
  rig.body.rotation.set(0, wind - step * way * 0.1 * run, step * 0.05 * run);
  rig.head.rotation.set(-fig.rotation.x * 0.7 - loud * 0.16, -rig.body.rotation.y * 0.8 + Math.sin(time * 0.8) * 0.08 * still, -fig.rotation.z * 0.5);

  // ---------- Arms ----------
  const walkArm = step * way * run * 0.2;
  _at.copy(rig.right.shoulder).add(rig.right.rest);
  if (busy) {
    throwing(clamp(s01, 0, 1), _at, _to);
    _to.lerpVectors(_at, _to, reach);
  } else {
    _to.copy(_at);
    _to.z += walkArm;
    _to.y += Math.abs(walkArm) * 0.25;
  }
  _at.copy(rig.left.shoulder).add(rig.left.rest);
  const other = _left.copy(_at);
  other.z -= walkArm;
  other.y += Math.abs(walkArm) * 0.25;

  if (shout >= 0) {
    other.lerp(SPEECH[rig.characterId], Math.min(1, speaking * 1.6));
    if (rig.characterId === "vadim") _to.set(-0.74, 1.72 + 0.3 * Math.sin(time * 19), 0.86); // wags a finger at the studio
    else if (rig.characterId === "becali") _to.set(-0.34, 2.5, 0.3);
    else if (rig.characterId === "basescu" && shout < 0.16) other.set(0.24, 1.8, 1.1); // throws first, toasts after
    else if (rig.characterId === "basescu") other.y += 0.1 * Math.sin(time * 9);
  }
  if (roll >= 0) {
    // Whatever they hold is pulled in
    _to.set(-0.34, 1.22, 0.5);
    other.set(0.34, 1.22, 0.5);
  }
  if (hang > 0.01) {
    _to.lerp(_at.set(-1.02, 1.62 + 0.12 * Math.sin(time * 5), 0.12), hang);
    other.lerp(_at.set(1.02, 1.62 + 0.12 * Math.sin(time * 5 + 1.4), 0.12), hang);
  }
  if (cheer > 0.01) {
    _to.lerp(_at.set(-0.62, 2.7, 0.15), cheer);
    other.lerp(_at.set(0.62, 2.7, 0.15), cheer);
  }
  if (dt > 0) {
    // A throw has to snap; everything else may take its time
    m.right.lerp(_to, 1 - Math.exp(-(busy && s01 < 0.25 ? 60 : 24) * dt));
    m.left.lerp(other, 1 - Math.exp(-20 * dt));
  }
  rig.right.reach(_at.copy(m.right).sub(rig.right.shoulder));
  rig.left.reach(_at.copy(m.left).sub(rig.left.shoulder));

  // What was thrown is gone from the hand; the next one is taken out a moment later
  const taken = busy ? clamp((s01 - 0.34) / 0.16, 0, 1) : 1;
  rig.gun.visible = taken > 0.02;
  rig.gun.scale.setScalar(Math.max(0.02, taken));
  rig.megaphone.scale.setScalar(shout >= 0 ? 1.3 + 0.08 * Math.sin(time * 30) : 1);

  // ---------- Dodge: rolls around its own middle, in the direction it goes ----------
  if (roll >= 0) {
    const [x, z] = local(p.dashDirX, p.dashDirZ);
    const tuck = Math.sin(roll * Math.PI);
    fig.scale.set(1 + 0.06 * tuck, 1 - 0.34 * tuck, 1 + 0.06 * tuck);
    fig.quaternion.setFromAxisAngle(AXIS.set(z, 0, -x), roll * Math.PI * 2);
    turnAbout(fig, MIDDLE * fig.scale.y, MIDDLE + 0.14 * tuck);
    rig.legs.forEach((leg) => leg.rotation.set(-1.25 * tuck, 0, 0));
    rig.head.rotation.set(0.55 * tuck, 0, 0);
  }

  // ---------- On the ground ----------
  if (m.lie > 0) {
    const r = down ? Math.min(1, m.fallT / FALL_SEC) : smooth(m.lie);
    // Over the edge a little, then back
    const over = down ? 1 + 2.2 * (r - 1) ** 3 + 1.2 * (r - 1) ** 2 : r;
    TURN.setFromAxisAngle(AXIS.set(m.pushZ, 0, -m.pushX), 1.5);
    fig.quaternion.setFromEuler(fig.rotation).slerp(TURN, Math.max(0, over));
    fig.position.lerp(_at.set(-m.pushX * 0.85, 0.5, -m.pushZ * 0.85), r);
    if (down) {
      const kick = Math.sin(m.fallT * 24) * Math.max(0, 1 - m.fallT / 0.7);
      rig.legs[0]!.rotation.set(kick * 0.7 - 0.25, 0, 0.32);
      rig.legs[1]!.rotation.set(-kick * 0.7 - 0.25, 0, -0.32);
      rig.head.rotation.set(-0.25, Math.sin(time * 1.7) * 0.2, 0);
      // One hand up: help! Whoever fell on their face has the sky behind them
      const call = smooth(clamp((m.fallT - 0.7) / 0.4, 0, 1));
      const sky = m.pushZ > 0.3 ? -1 : 1;
      rig.right.reach(_at.set(-0.55, 0.3, 0.2 * sky));
      rig.left.reach(_at.set(lerp(0.55, 0.12, call) + Math.sin(time * 7) * 0.24 * call, 0.28, lerp(0.2, 0.95, call) * sky));
    }
  }
}

const _left = v(0, 0, 0);
const _middle = v(0, 0, 0);

/** Moves `fig` so that the point `middle` above its feet ends up `height` above the ground, however it is turned. */
function turnAbout(fig: THREE.Object3D, middle: number, height: number): void {
  _middle.set(0, middle, 0).applyQuaternion(fig.quaternion);
  fig.position.set(-_middle.x, height - _middle.y, -_middle.z);
}
