// 3D arena world: units are meters. Boxes sit on the ground (y = 0) and rise to h.
export type Box = { x: number; z: number; w: number; d: number; h: number; c: number };

export type Rect = { x: number; z: number; w: number; d: number };
/** A map as the game uses it: solid boxes, floor rectangles and a walkable test. null floors = whole rectangle. */
export type CompiledMap = { w: number; d: number; boxes: Box[]; floors: Rect[]; spawns: { x: number; z: number }[] };

export let MAP_W = 60;
export let MAP_D = 40;
export const PR = 0.4; // player radius
export const PH = 1.8; // player height
export const EYE = 1.6;
export const HEAD_Y = 1.45; // hits above this are headshots
export const GRAVITY = 20;
export const JUMP_V = 7;
export const RUN_SPEED = 6;

const W = 0x6b6f76, C = 0x8a6a45, T = 0x4f5a63;
const CLASSIC_BOXES: Box[] = [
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

export let BOXES: Box[] = CLASSIC_BOXES;
/** Floor rectangles of a custom map; null on the classic map (floor everywhere). */
export let FLOORS: Rect[] | null = null;
let SPAWNS: { x: number; z: number }[] | null = null;

/** Switch the active map (null = the built-in classic arena). */
export function applyMap(m: CompiledMap | null) {
  if (!m) { MAP_W = 60; MAP_D = 40; BOXES = CLASSIC_BOXES; FLOORS = null; SPAWNS = null; return; }
  MAP_W = m.w; MAP_D = m.d; BOXES = m.boxes; FLOORS = m.floors; SPAWNS = m.spawns;
}

export { WEAPONS, computeSpread, getWeapon, damageAt, weaponSpeed } from "./weapons";
export type { Weapon, WeaponId, WeaponSlot, Loadout } from "./weapons";

export const SPINBOT_SPIN_SPEED = 25; // radians per second, independent of camera and movement

/** Rotating horizontal aim used for the avatar and bullets, never for the player's camera. */
export function spinbotYaw(nowMs: number): number {
  return ((nowMs / 1000) * SPINBOT_SPIN_SPEED) % (Math.PI * 2);
}

export type CheatId =
  | "aimbot" | "triggerbot" | "wallhack" | "esp" | "spinbot" | "speedhack" | "bhop" | "airjump"
  | "rapidfire" | "infammo" | "godmode" | "noclip" | "magicbullets" | "radar" | "nospread" | "norecoil";
export const CHEATS: { id: CheatId; name: string; desc: string }[] = [
  { id: "aimbot", name: "Aimbot", desc: "Shots fired with an enemy near your crosshair go to his head (invisible cone, you keep control of the camera)" },
  { id: "triggerbot", name: "Triggerbot", desc: "Fires when your aim or Spinbot's rotating aim crosses someone" },
  { id: "wallhack", name: "Wallhack", desc: "See enemies through walls" },
  { id: "esp", name: "ESP", desc: "Boxes, health, distance and snaplines" },
  { id: "spinbot", name: "Spinbot", desc: "Spins your body and bullets without moving your camera" },
  { id: "speedhack", name: "Speedhack", desc: "Move twice as fast" },
  { id: "bhop", name: "Super jump", desc: "Jump twice as high" },
  { id: "airjump", name: "Infinite jumps", desc: "Press Space again to jump in mid-air, as many times as you like" },
  { id: "rapidfire", name: "Rapid fire", desc: "Triple fire rate" },
  { id: "infammo", name: "Infinite ammo", desc: "Never reload" },
  { id: "nospread", name: "No spread", desc: "Every bullet goes dead center" },
  { id: "norecoil", name: "No recoil", desc: "Firing never kicks your aim up or sideways" },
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
    let x: number, z: number;
    if (SPAWNS && SPAWNS.length) { const c = SPAWNS[Math.floor(Math.random() * SPAWNS.length)]!; x = c.x; z = c.z; }
    else { x = 2 + Math.random() * (MAP_W - 4); z = 2 + Math.random() * (MAP_D - 4); }
    const c = collide(x, z, 0);
    if (Math.abs(c.x - x) < 0.01 && Math.abs(c.z - z) < 0.01 && floorAt(x, z, 0) === 0) return { x, z };
  }
  return SPAWNS?.[0] ?? { x: 3, z: 3 };
}

export const COLORS = ["#ff3b6b", "#33e1ff", "#a6ff3b", "#ffb020", "#c25cff", "#ff7a33", "#3bffb4", "#ffe633"];
