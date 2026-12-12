// 3D arena world: units are meters. Boxes sit on the ground (y = 0) and rise to h.
export type Box = { x: number; z: number; w: number; d: number; h: number; c: number };

export const MAP_W = 60;
export const MAP_D = 40;
export const PR = 0.4; // player radius
export const PH = 1.8; // player height
export const EYE = 1.6;
export const HEAD_Y = 1.45; // hits above this are headshots
export const GRAVITY = 20;
export const JUMP_V = 7;
export const RUN_SPEED = 6;

const W = 0x6b6f76, C = 0x8a6a45, T = 0x4f5a63;
export const BOXES: Box[] = [
  { x: -1, z: -1, w: MAP_W + 2, d: 1, h: 5, c: W },
  { x: -1, z: MAP_D, w: MAP_W + 2, d: 1, h: 5, c: W },
  { x: -1, z: 0, w: 1, d: MAP_D, h: 5, c: W },
  { x: MAP_W, z: 0, w: 1, d: MAP_D, h: 5, c: W },
  { x: 8, z: 6, w: 10, d: 1, h: 3, c: T }, { x: 8, z: 6, w: 1, d: 8, h: 3, c: T },
  { x: 42, z: 6, w: 10, d: 1, h: 3, c: T }, { x: 51, z: 6, w: 1, d: 8, h: 3, c: T },
  { x: 8, z: 33, w: 10, d: 1, h: 3, c: T }, { x: 8, z: 26, w: 1, d: 8, h: 3, c: T },
  { x: 42, z: 33, w: 10, d: 1, h: 3, c: T }, { x: 51, z: 26, w: 1, d: 8, h: 3, c: T },
  { x: 26, z: 16, w: 8, d: 8, h: 4, c: W },
  { x: 22, z: 7, w: 1, d: 6, h: 3, c: T }, { x: 37, z: 7, w: 1, d: 6, h: 3, c: T },
  { x: 22, z: 27, w: 1, d: 6, h: 3, c: T }, { x: 37, z: 27, w: 1, d: 6, h: 3, c: T },
  { x: 13, z: 19, w: 6, d: 2, h: 1.1, c: C }, { x: 41, z: 19, w: 6, d: 2, h: 1.1, c: C },
  { x: 29, z: 3, w: 2, d: 2, h: 1.1, c: C }, { x: 29, z: 35, w: 2, d: 2, h: 1.1, c: C },
  { x: 4, z: 18, w: 2, d: 2, h: 1.1, c: C }, { x: 54, z: 20, w: 2, d: 2, h: 1.1, c: C },
  { x: 18, z: 11, w: 1.5, d: 1.5, h: 1.1, c: C }, { x: 40, z: 27, w: 1.5, d: 1.5, h: 1.1, c: C },
];

export type WeaponId = "pistol" | "smg" | "shotgun" | "sniper" | "minigun" | "railgun";
export type Weapon = {
  id: WeaponId; name: string; desc: string; dmg: number; rate: number; pellets: number; range: number;
  mag: number; reload: number; speed: number; semiAuto: boolean;
  /** spread in radians: hip base, added per shot, cap, recovery per second, from moving at full speed, from being airborne */
  base: number; bloom: number; max: number; recover: number; move: number; air: number;
  adsMul: number; zoom: number; kick: number; len: number;
};
const w = (o: Weapon) => o;
export const WEAPONS: Record<WeaponId, Weapon> = {
  pistol: w({ id: "pistol", name: "Pistol", desc: "Semi-auto sidearm", dmg: 26, rate: 4, pellets: 1, range: 80, mag: 12, reload: 1.1, speed: 1, semiAuto: true, base: 0.012, bloom: 0.014, max: 0.08, recover: 0.12, move: 0.03, air: 0.07, adsMul: 0.45, zoom: 1.3, kick: 0.012, len: 0.25 }),
  smg: w({ id: "smg", name: "SMG", desc: "Spray and pray", dmg: 15, rate: 12, pellets: 1, range: 60, mag: 35, reload: 1.6, speed: 1, semiAuto: false, base: 0.02, bloom: 0.007, max: 0.1, recover: 0.15, move: 0.025, air: 0.07, adsMul: 0.5, zoom: 1.25, kick: 0.006, len: 0.4 }),
  shotgun: w({ id: "shotgun", name: "Shotgun", desc: "Close-range delete", dmg: 12, rate: 1.2, pellets: 9, range: 30, mag: 6, reload: 2.2, speed: 0.95, semiAuto: false, base: 0.07, bloom: 0.02, max: 0.15, recover: 0.1, move: 0.02, air: 0.06, adsMul: 0.7, zoom: 1.15, kick: 0.05, len: 0.55 }),
  sniper: w({ id: "sniper", name: "Sniper", desc: "Scope in or miss", dmg: 95, rate: 0.8, pellets: 1, range: 200, mag: 5, reload: 2.5, speed: 0.85, semiAuto: false, base: 0.05, bloom: 0.05, max: 0.16, recover: 0.1, move: 0.08, air: 0.15, adsMul: 0.02, zoom: 4, kick: 0.05, len: 0.8 }),
  minigun: w({ id: "minigun", name: "Minigun", desc: "Endless lead, slow feet", dmg: 9, rate: 22, pellets: 1, range: 60, mag: 150, reload: 3.5, speed: 0.75, semiAuto: false, base: 0.03, bloom: 0.004, max: 0.11, recover: 0.08, move: 0.03, air: 0.06, adsMul: 0.6, zoom: 1.2, kick: 0.004, len: 0.6 }),
  railgun: w({ id: "railgun", name: "Railgun", desc: "Pierces every wall", dmg: 70, rate: 1, pellets: 1, range: 200, mag: 4, reload: 2, speed: 0.9, semiAuto: false, base: 0.01, bloom: 0.03, max: 0.07, recover: 0.1, move: 0.03, air: 0.06, adsMul: 0.1, zoom: 2.5, kick: 0.03, len: 0.7 }),
};

/** Current spread cone half-angle: base (reduced when aiming down sights) plus shot bloom, movement and airborne penalties, capped at the weapon max. */
export function computeSpread(W: Weapon, o: { bloom: number; speedFrac: number; airborne: boolean; ads: number }): number {
  const raw = W.base + o.bloom + W.move * Math.min(1, o.speedFrac) + (o.airborne ? W.air : 0);
  const capped = Math.min(W.max, raw);
  return capped * (1 - o.ads * (1 - W.adsMul));
}

export const SPINBOT_SPIN_SPEED = 25; // radians per second, independent of camera and movement

/** Rotating horizontal aim used for the avatar and bullets, never for the player's camera. */
export function spinbotYaw(nowMs: number): number {
  return ((nowMs / 1000) * SPINBOT_SPIN_SPEED) % (Math.PI * 2);
}

export type CheatId =
  | "aimbot" | "triggerbot" | "wallhack" | "esp" | "spinbot" | "speedhack" | "bhop" | "airjump"
  | "rapidfire" | "infammo" | "godmode" | "noclip" | "magicbullets" | "radar" | "nospread";
export const CHEATS: { id: CheatId; name: string; desc: string }[] = [
  { id: "aimbot", name: "Aimbot", desc: "Locks your aim onto the closest enemy's head" },
  { id: "triggerbot", name: "Triggerbot", desc: "Fires when your aim or Spinbot's rotating aim crosses someone" },
  { id: "wallhack", name: "Wallhack", desc: "See enemies through walls" },
  { id: "esp", name: "ESP", desc: "Boxes, health, distance and snaplines" },
  { id: "spinbot", name: "Spinbot", desc: "Spins your body and bullets without moving your camera" },
  { id: "speedhack", name: "Speedhack", desc: "Move twice as fast" },
  { id: "bhop", name: "Super jump", desc: "Jump twice as high" },
  { id: "rapidfire", name: "Rapid fire", desc: "Triple fire rate" },
  { id: "infammo", name: "Infinite ammo", desc: "Never reload" },
  { id: "nospread", name: "No spread", desc: "Every bullet goes dead center" },
  { id: "magicbullets", name: "Magic bullets", desc: "Bullets pass through walls" },
  { id: "godmode", name: "God mode", desc: "Ignore all incoming damage" },
  { id: "noclip", name: "Noclip", desc: "Walk through walls" },
  { id: "radar", name: "Radar", desc: "Minimap shows every player" },
];

export type V3 = { x: number; y: number; z: number };

export function rayAABB(o: V3, d: V3, min: V3, max: V3): number {
  let tmin = 0, tmax = Infinity;
  for (const k of ["x", "y", "z"] as const) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < min[k] || o[k] > max[k]) return Infinity; continue; }
    const t1 = (min[k] - o[k]) / d[k], t2 = (max[k] - o[k]) / d[k];
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmax < tmin) return Infinity;
  }
  return tmin;
}

export function rayWorld(o: V3, d: V3, max: number): number {
  let best = max;
  if (d.y < 0) { const t = -o.y / d.y; if (t < best) best = t; }
  for (const b of BOXES) {
    const t = rayAABB(o, d, { x: b.x, y: 0, z: b.z }, { x: b.x + b.w, y: b.h, z: b.z + b.d });
    if (t < best) best = t;
  }
  return best;
}

/** Distance along the ray to a standing player's hitbox, and whether it hit the head. */
export function rayPlayer(o: V3, d: V3, p: V3): { t: number; head: boolean } {
  const t = rayAABB(o, d, { x: p.x - PR, y: p.y, z: p.z - PR }, { x: p.x + PR, y: p.y + PH, z: p.z + PR });
  if (t === Infinity) return { t, head: false };
  return { t, head: o.y + d.y * t - p.y > HEAD_Y };
}

export function lineOfSight(a: V3, b: V3): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return true;
  return rayWorld(a, { x: dx / len, y: dy / len, z: dz / len }, len) >= len - 0.01;
}

/** Highest surface under a player at (x,z) that they can stand on from height y. */
export function floorAt(x: number, z: number, y: number): number {
  let g = 0;
  for (const b of BOXES) {
    if (x + PR > b.x && x - PR < b.x + b.w && z + PR > b.z && z - PR < b.z + b.d && b.h <= y + 0.3) g = Math.max(g, b.h);
  }
  return g;
}

/** Push a player out of any box taller than their feet. */
export function collide(x: number, z: number, y: number): { x: number; z: number } {
  for (const b of BOXES) {
    if (b.h <= y + 0.3) continue;
    const cx = Math.max(b.x, Math.min(x, b.x + b.w)), cz = Math.max(b.z, Math.min(z, b.z + b.d));
    const dx = x - cx, dz = z - cz, dd = Math.hypot(dx, dz);
    if (dd < PR) {
      if (dd === 0) { z = b.z - PR; continue; }
      x = cx + (dx / dd) * PR; z = cz + (dz / dd) * PR;
    }
  }
  return { x: Math.max(PR, Math.min(MAP_W - PR, x)), z: Math.max(PR, Math.min(MAP_D - PR, z)) };
}

export function randomSpawn(): { x: number; z: number } {
  for (let i = 0; i < 60; i++) {
    const x = 2 + Math.random() * (MAP_W - 4), z = 2 + Math.random() * (MAP_D - 4);
    const c = collide(x, z, 0);
    if (Math.abs(c.x - x) < 0.01 && Math.abs(c.z - z) < 0.01 && floorAt(x, z, 0) === 0) return { x, z };
  }
  return { x: 3, z: 3 };
}

export const COLORS = ["#ff3b6b", "#33e1ff", "#a6ff3b", "#ffb020", "#c25cff", "#ff7a33", "#3bffb4", "#ffe633"];
