export type Rect = { x: number; y: number; w: number; h: number };

export const MAP_W = 2400;
export const MAP_H = 1600;
export const PLAYER_R = 16;

export const WALLS: Rect[] = [
  { x: 0, y: 0, w: MAP_W, h: 20 },
  { x: 0, y: MAP_H - 20, w: MAP_W, h: 20 },
  { x: 0, y: 0, w: 20, h: MAP_H },
  { x: MAP_W - 20, y: 0, w: 20, h: MAP_H },
  { x: 300, y: 250, w: 400, h: 40 },
  { x: 300, y: 250, w: 40, h: 300 },
  { x: 1700, y: 250, w: 400, h: 40 },
  { x: 2060, y: 250, w: 40, h: 300 },
  { x: 300, y: 1310, w: 400, h: 40 },
  { x: 300, y: 1050, w: 40, h: 300 },
  { x: 1700, y: 1310, w: 400, h: 40 },
  { x: 2060, y: 1050, w: 40, h: 300 },
  { x: 1050, y: 650, w: 300, h: 300 },
  { x: 900, y: 300, w: 40, h: 250 },
  { x: 1460, y: 300, w: 40, h: 250 },
  { x: 900, y: 1050, w: 40, h: 250 },
  { x: 1460, y: 1050, w: 40, h: 250 },
  { x: 550, y: 760, w: 250, h: 80 },
  { x: 1600, y: 760, w: 250, h: 80 },
  { x: 1150, y: 120, w: 100, h: 120 },
  { x: 1150, y: 1360, w: 100, h: 120 },
];

export type WeaponId = "pistol" | "smg" | "shotgun" | "sniper" | "minigun" | "railgun";
export type Weapon = {
  id: WeaponId; name: string; dmg: number; rate: number; spread: number;
  pellets: number; range: number; mag: number; reload: number; speed: number; desc: string;
};

export const WEAPONS: Record<WeaponId, Weapon> = {
  pistol: { id: "pistol", name: "Pistol", dmg: 26, rate: 4, spread: 0.03, pellets: 1, range: 900, mag: 12, reload: 1.1, speed: 1.05, desc: "Reliable sidearm" },
  smg: { id: "smg", name: "SMG", dmg: 14, rate: 13, spread: 0.09, pellets: 1, range: 700, mag: 35, reload: 1.6, speed: 1.0, desc: "Spray and pray" },
  shotgun: { id: "shotgun", name: "Shotgun", dmg: 13, rate: 1.3, spread: 0.32, pellets: 9, range: 420, mag: 6, reload: 2.2, speed: 0.95, desc: "Close-range delete" },
  sniper: { id: "sniper", name: "Sniper", dmg: 95, rate: 0.8, spread: 0.0, pellets: 1, range: 2200, mag: 5, reload: 2.5, speed: 0.85, desc: "One tap from far away" },
  minigun: { id: "minigun", name: "Minigun", dmg: 9, rate: 22, spread: 0.14, pellets: 1, range: 750, mag: 150, reload: 3.5, speed: 0.75, desc: "Endless lead, slow feet" },
  railgun: { id: "railgun", name: "Railgun", dmg: 70, rate: 1, spread: 0, pellets: 1, range: 2600, mag: 4, reload: 2, speed: 0.9, desc: "Pierces every wall" },
};

export type CheatId =
  | "aimbot" | "triggerbot" | "wallhack" | "esp" | "spinbot" | "speedhack"
  | "rapidfire" | "infammo" | "godmode" | "noclip" | "magicbullets" | "radar" | "nospread";
export const CHEATS: { id: CheatId; name: string; desc: string }[] = [
  { id: "aimbot", name: "Aimbot", desc: "Snaps aim to the closest enemy" },
  { id: "triggerbot", name: "Triggerbot", desc: "Fires when your crosshair is on someone" },
  { id: "wallhack", name: "Wallhack", desc: "See enemies through walls" },
  { id: "esp", name: "ESP", desc: "Names, health, distance and tracer lines" },
  { id: "spinbot", name: "Spinbot", desc: "Your body spins wildly for everyone else" },
  { id: "speedhack", name: "Speedhack", desc: "Move twice as fast" },
  { id: "rapidfire", name: "Rapid fire", desc: "Triple fire rate" },
  { id: "infammo", name: "Infinite ammo", desc: "Never reload" },
  { id: "nospread", name: "No spread", desc: "Every bullet goes dead center" },
  { id: "magicbullets", name: "Magic bullets", desc: "Bullets pass through walls" },
  { id: "godmode", name: "God mode", desc: "Ignore all incoming damage" },
  { id: "noclip", name: "Noclip", desc: "Walk through walls" },
  { id: "radar", name: "Radar", desc: "Minimap shows every player" },
];

export function rayRect(x: number, y: number, dx: number, dy: number, r: Rect): number {
  let tmin = -Infinity, tmax = Infinity;
  if (dx !== 0) {
    const t1 = (r.x - x) / dx, t2 = (r.x + r.w - x) / dx;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (x < r.x || x > r.x + r.w) return Infinity;
  if (dy !== 0) {
    const t1 = (r.y - y) / dy, t2 = (r.y + r.h - y) / dy;
    tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  } else if (y < r.y || y > r.y + r.h) return Infinity;
  if (tmax < Math.max(tmin, 0)) return Infinity;
  return tmin >= 0 ? tmin : Infinity;
}

export function rayWalls(x: number, y: number, dx: number, dy: number, max: number): number {
  let best = max;
  for (const w of WALLS) { const t = rayRect(x, y, dx, dy, w); if (t < best) best = t; }
  return best;
}

export function rayCircle(x: number, y: number, dx: number, dy: number, cx: number, cy: number, r: number): number {
  const ox = cx - x, oy = cy - y;
  const t = ox * dx + oy * dy;
  if (t < 0) return Infinity;
  const px = ox - dx * t, py = oy - dy * t;
  const d2 = px * px + py * py;
  if (d2 > r * r) return Infinity;
  return t - Math.sqrt(r * r - d2);
}

export function lineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 1) return true;
  return rayWalls(ax, ay, (bx - ax) / d, (by - ay) / d, d) >= d;
}

export function collide(x: number, y: number, r: number): { x: number; y: number } {
  for (const w of WALLS) {
    const cx = Math.max(w.x, Math.min(x, w.x + w.w));
    const cy = Math.max(w.y, Math.min(y, w.y + w.h));
    const dx = x - cx, dy = y - cy;
    const d = Math.hypot(dx, dy);
    if (d < r) {
      if (d === 0) { y = w.y - r; continue; }
      x = cx + (dx / d) * r; y = cy + (dy / d) * r;
    }
  }
  return { x: Math.max(r, Math.min(MAP_W - r, x)), y: Math.max(r, Math.min(MAP_H - r, y)) };
}

export function randomSpawn(): { x: number; y: number } {
  for (let i = 0; i < 50; i++) {
    const x = 60 + Math.random() * (MAP_W - 120), y = 60 + Math.random() * (MAP_H - 120);
    const c = collide(x, y, PLAYER_R + 4);
    if (Math.abs(c.x - x) < 0.1 && Math.abs(c.y - y) < 0.1) return { x, y };
  }
  return { x: 150, y: 150 };
}

export const COLORS = ["#ff3b6b", "#33e1ff", "#a6ff3b", "#ffb020", "#c25cff", "#ff7a33", "#3bffb4", "#ffe633"];
