// Grid maps made in the editor: 1 cell = 1 m, seen from above. No heights or ramps yet.
import type { Box, CompiledMap, Rect } from "./engine";

export const CELL_EMPTY = 0, CELL_FLOOR = 1, CELL_HIGH = 2, CELL_LOW = 3;
export type CellType = 0 | 1 | 2 | 3;
export const MAP_COLS = 60, MAP_ROWS = 40;
export const CLASSIC_ID = "classic";
export const HIGH_H = 3, LOW_H = 1.1, AUTO_H = 5; // low walls can be jumped, high ones cannot
const COL_AUTO = 0x6b6f76, COL_HIGH = 0x4f5a63, COL_LOW = 0x8a6a45;

export type Cell2 = { x: number; z: number };
/** A bomb zone, in whole cells. Its letter is its position in the list (A, B, C...), so deleting one renames the rest. */
export type Zone = { x: number; z: number; w: number; d: number };
/** Bomb mode setup. Times are in seconds. */
export type BombConfig = {
  bombSpawns: Cell2[]; disarmSpawns: Cell2[]; zones: Zone[];
  /** how long the bomb team has to plant once the round is live */
  plantWindow: number;
  /** how long after planting until it explodes */
  fuse: number;
};
export const MAX_SPAWNS = 10, MAX_ZONES = 8;
export const DEFAULT_PLANT_WINDOW = 90, DEFAULT_FUSE = 40;
export const zoneLabel = (i: number) => String.fromCharCode(65 + i);
export function blankBomb(): BombConfig { return { bombSpawns: [], disarmSpawns: [], zones: [], plantWindow: DEFAULT_PLANT_WINDOW, fuse: DEFAULT_FUSE }; }

/** cells holds one digit per cell, row by row: 0 empty, 1 floor, 2 high wall, 3 low wall. */
export type MapDef = { id: string; name: string; w: number; d: number; cells: string; bomb?: BombConfig };

export function blankMap(name = "New map"): MapDef {
  return { id: "map-" + Math.random().toString(36).slice(2, 8), name, w: MAP_COLS, d: MAP_ROWS, cells: "0".repeat(MAP_COLS * MAP_ROWS) };
}

export function parseCells(m: MapDef): Uint8Array {
  const out = new Uint8Array(m.w * m.d);
  for (let i = 0; i < out.length; i++) { const v = m.cells.charCodeAt(i) - 48; out[i] = v >= 0 && v <= 3 ? v : 0; }
  return out;
}
export function stringifyCells(c: Uint8Array): string { let s = ""; for (const v of c) s += v; return s; }

const at = (c: Uint8Array, w: number, d: number, i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= d ? 0 : c[j * w + i]!);

/**
 * Cells that become walls on their own: any empty cell (or the space just outside the map)
 * touching a floor or wall cell, diagonals included, so floors are always fenced in.
 */
export function autoWallCells(c: Uint8Array, w: number, d: number): Set<number> {
  const out = new Set<number>(); // index = (j + 1) * (w + 2) + (i + 1), so the ring outside the map fits
  for (let j = -1; j <= d; j++) for (let i = -1; i <= w; i++) {
    if (at(c, w, d, i, j) !== 0) continue;
    let near = false;
    for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1; di++) if ((di || dj) && at(c, w, d, i + di, j + dj) !== 0) { near = true; break; }
    if (near) out.add((j + 1) * (w + 2) + (i + 1));
  }
  return out;
}

/** Merge cells of one kind into as few boxes as possible: runs along x, then stacked rows with the same run. */
function mergeRuns(w: number, d: number, test: (i: number, j: number) => boolean, make: (r: Rect) => void, ox = 0, oz = 0) {
  let open = new Map<string, Rect>();
  for (let j = 0; j < d; j++) {
    const next = new Map<string, Rect>();
    let i = 0;
    while (i < w) {
      if (!test(i, j)) { i++; continue; }
      const i0 = i; while (i < w && test(i, j)) i++;
      const key = i0 + ":" + (i - i0);
      const prev = open.get(key);
      if (prev) { prev.d += 1; next.set(key, prev); open.delete(key); }
      else next.set(key, { x: i0 + ox, z: j + oz, w: i - i0, d: 1 });
    }
    for (const r of open.values()) make(r); // runs that did not continue
    open = next;
  }
  for (const r of open.values()) make(r);
}

export function compileMap(m: MapDef): CompiledMap {
  const c = parseCells(m), { w, d } = m;
  const boxes: Box[] = [], floors: Rect[] = [], spawns: { x: number; z: number }[] = [];
  // walls around everything, including the ring outside the map
  const ring = autoWallCells(c, w, d), rw = w + 2, rd = d + 2;
  mergeRuns(rw, rd, (i, j) => ring.has(j * rw + i), (r) => boxes.push({ ...r, h: AUTO_H, c: COL_AUTO }), -1, -1);
  mergeRuns(w, d, (i, j) => at(c, w, d, i, j) === CELL_HIGH, (r) => boxes.push({ ...r, h: HIGH_H, c: COL_HIGH }));
  mergeRuns(w, d, (i, j) => at(c, w, d, i, j) === CELL_LOW, (r) => boxes.push({ ...r, h: LOW_H, c: COL_LOW }));
  mergeRuns(w, d, (i, j) => at(c, w, d, i, j) !== 0, (r) => floors.push(r));
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) if (at(c, w, d, i, j) === CELL_FLOOR) spawns.push({ x: i + 0.5, z: j + 0.5 });
  return { w, d, boxes, floors, spawns };
}

/** What a map still needs before it can be played in bomb mode (empty = ready). */
export function bombMissing(m: MapDef | null): string[] {
  const b = m?.bomb, out: string[] = [];
  if (!b || b.bombSpawns.length === 0) out.push("a bomb team spawn");
  if (!b || b.disarmSpawns.length === 0) out.push("a disarm team spawn");
  if (!b || b.zones.length === 0) out.push("at least one zone");
  return out;
}
export function bombReady(m: MapDef | null): m is MapDef & { bomb: BombConfig } { return bombMissing(m).length === 0; }

/** A map needs at least one plain floor cell to spawn on. */
export function mapIsPlayable(m: MapDef): boolean { return parseCells(m).some((v) => v === CELL_FLOOR); }

/** Same map content (ignores the name), used to skip rebuilding when a host sends the map again. */
export function sameMap(a: MapDef | null, b: MapDef | null): boolean {
  return a === b || (!!a && !!b && a.id === b.id && a.cells === b.cells && a.w === b.w && a.d === b.d && JSON.stringify(a.bomb ?? null) === JSON.stringify(b.bomb ?? null));
}

/** Validate a map that came over the network or from storage. */
export function cleanMap(raw: unknown): MapDef | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<MapDef>;
  if (typeof r.id !== "string" || typeof r.cells !== "string") return null;
  const w = r.w, d = r.d;
  if (typeof w !== "number" || typeof d !== "number" || !Number.isInteger(w) || !Number.isInteger(d) || w < 4 || d < 4 || w > 120 || d > 120) return null;
  if (r.cells.length !== w * d) return null;
  const m: MapDef = { id: r.id.slice(0, 40), name: (typeof r.name === "string" && r.name.trim() ? r.name.trim() : "Map").slice(0, 32), w, d, cells: r.cells };
  const bomb = cleanBomb(r.bomb, w, d);
  if (bomb) m.bomb = bomb;
  return mapIsPlayable(m) ? m : null;
}

const clampNum = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const cellOf = (v: unknown, w: number, d: number): Cell2 | null => {
  if (!v || typeof v !== "object") return null;
  const { x, z } = v as Partial<Cell2>;
  if (typeof x !== "number" || typeof z !== "number" || !Number.isInteger(x) || !Number.isInteger(z) || x < 0 || z < 0 || x >= w || z >= d) return null;
  return { x, z };
};

/** Validate the bomb part of a map from the network or storage; anything unusable is dropped. */
export function cleanBomb(raw: unknown, w: number, d: number): BombConfig | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<BombConfig>;
  const spawns = (v: unknown) => (Array.isArray(v) ? v.map((c) => cellOf(c, w, d)).filter((c): c is Cell2 => !!c).slice(0, MAX_SPAWNS) : []);
  const zones: Zone[] = [];
  if (Array.isArray(r.zones)) for (const z of r.zones.slice(0, MAX_ZONES)) {
    const a = cellOf(z, w, d), zz = z as Partial<Zone>;
    if (!a || typeof zz.w !== "number" || typeof zz.d !== "number" || !Number.isInteger(zz.w) || !Number.isInteger(zz.d) || zz.w < 1 || zz.d < 1) continue;
    zones.push({ x: a.x, z: a.z, w: Math.min(zz.w, w - a.x), d: Math.min(zz.d, d - a.z) });
  }
  return {
    bombSpawns: spawns(r.bombSpawns), disarmSpawns: spawns(r.disarmSpawns), zones,
    plantWindow: clampNum(r.plantWindow, 10, 600, DEFAULT_PLANT_WINDOW), fuse: clampNum(r.fuse, 5, 180, DEFAULT_FUSE),
  };
}

// ---------- persistence ----------
const KEY = "arena-mayhem.maps.v1", SEL = "arena-mayhem.selectedMap";

/** Maps shared through the cloud. This device's own saves with the same id win over them. */
let cloudMaps: MapDef[] = [];
export function setCloudMaps(rows: unknown[]) { cloudMaps = rows.map(cleanMap).filter((m): m is MapDef => !!m); }
export const cloudMapById = (id: string) => cloudMaps.find((m) => m.id === id);
export const isMapInCloud = (id: string) => cloudMaps.some((m) => m.id === id);
/** Every map the player can pick: the cloud's, replaced by the local copy where this device edited one. */
export function allMaps(): MapDef[] {
  const local = loadMaps();
  const ids = new Set(local.map((m) => m.id));
  return [...cloudMaps.filter((m) => !ids.has(m.id)), ...local];
}

/** Drop this device's copy so it follows the cloud again (used right after publishing it). */
export function forgetLocalMap(id: string) { saveMaps(loadMaps().filter((m) => m.id !== id)); }

export function loadMaps(): MapDef[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const j = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(j) ? j.map(cleanMap).filter((x): x is MapDef => !!x) : [];
  } catch { return []; }
}
export function saveMaps(maps: MapDef[]) {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(maps)); } catch { /* ignore */ }
}
export function getSelectedMapId(): string {
  try { return (typeof localStorage !== "undefined" && localStorage.getItem(SEL)) || CLASSIC_ID; } catch { return CLASSIC_ID; }
}
export function setSelectedMapId(id: string) {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(SEL, id); } catch { /* ignore */ }
}
/** The map the host will play: the saved one, or null for the classic arena. */
export function selectedMap(): MapDef | null {
  const id = getSelectedMapId();
  return id === CLASSIC_ID ? null : allMaps().find((m) => m.id === id) ?? null;
}
