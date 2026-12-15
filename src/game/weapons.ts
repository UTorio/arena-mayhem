// Weapon data: built-in weapons, the editable registry and its persistence (localStorage).
export type WeaponSlot = "primary" | "secondary" | "knife";
export type FireMode = "single" | "burst" | "auto";
/** zoom: just zooms in on ADS. scope: sniper scope overlay. reddot: transparent sight with a red or green dot in the centre. */
export type AimStyle = "zoom" | "scope" | "reddot";
export type DotColor = "red" | "green";
export type WeaponId = string;
export type Loadout = Record<WeaponSlot, WeaponId>;

export const SLOTS: WeaponSlot[] = ["primary", "secondary", "knife"];
export const SLOT_LABEL: Record<WeaponSlot, string> = { primary: "Primary", secondary: "Secondary", knife: "Knife" };
export const FIRE_LABEL: Record<FireMode, string> = { single: "Single", burst: "Burst", auto: "Automatic" };
export const AIM_LABEL: Record<AimStyle, string> = { zoom: "Zoom only", scope: "Sniper scope", reddot: "Red dot sight" };
export const DOT_LABEL: Record<DotColor, string> = { red: "Red", green: "Green" };

export type Weapon = {
  id: WeaponId; name: string; desc: string; slot: WeaponSlot;
  dmg: number; headDmg: number;
  /** Beyond this distance (m) damage drops by falloffPct %. 0 = no falloff. */
  falloffRange: number; falloffPct: number;
  fireMode: FireMode; burstCount: number; burstGap: number;
  /** pellets per shot (buckshot), shots per second, magazine size, reload seconds, max range (m) */
  pellets: number; rate: number; mag: number; reload: number; range: number;
  /** spread in radians: hip base, added per consecutive shot, cap, recovery per second, from moving at full speed, from being airborne */
  base: number; bloom: number; max: number; recover: number; move: number; air: number;
  aim: AimStyle; dot: DotColor; zoom: number; adsMul: number;
  /** % of movement speed lost while holding this weapon */
  slow: number;
  melee: boolean; len: number;
  /** camera recoil: vertical climb per shot (rad), sideways drift per shot (rad), and how many consecutive shots it takes to reach full strength */
  kick: number; kickH: number; ramp: number;
};

export type BuiltinId =
  | "pistol" | "revolver" | "machinepistol" | "smg" | "burstrifle" | "shotgun" | "sniper" | "minigun" | "railgun" | "knife";

const w = (o: Omit<Weapon, "dot" | "kickH" | "ramp"> & { dot?: DotColor; kickH?: number; ramp?: number }): Weapon => ({ dot: "red", kickH: o.kick * 0.6, ramp: o.fireMode === "single" ? 1 : 8, ...o }); // spray weapons build recoil over a few shots; single shots kick fully
export const DEFAULT_WEAPONS: Record<BuiltinId, Weapon> = {
  pistol: w({ id: "pistol", name: "Pistol", desc: "Semi-auto sidearm", slot: "secondary", dmg: 26, headDmg: 52, falloffRange: 40, falloffPct: 25, fireMode: "single", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 4, mag: 12, reload: 1.1, range: 80, base: 0.012, bloom: 0.014, max: 0.08, recover: 0.12, move: 0.03, air: 0.07, aim: "zoom", zoom: 1.3, adsMul: 0.45, slow: 0, melee: false, kick: 0.012, len: 0.25 }),
  revolver: w({ id: "revolver", name: "Revolver", desc: "Slow, heavy, loud", slot: "secondary", dmg: 55, headDmg: 110, falloffRange: 45, falloffPct: 30, fireMode: "single", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 1.6, mag: 6, reload: 2.2, range: 100, base: 0.01, bloom: 0.03, max: 0.09, recover: 0.1, move: 0.035, air: 0.08, aim: "zoom", zoom: 1.35, adsMul: 0.4, slow: 0, melee: false, kick: 0.03, len: 0.3 }),
  machinepistol: w({ id: "machinepistol", name: "Machine pistol", desc: "Three-round bursts", slot: "secondary", dmg: 12, headDmg: 24, falloffRange: 20, falloffPct: 40, fireMode: "burst", burstCount: 3, burstGap: 0.3, pellets: 1, rate: 18, mag: 21, reload: 1.4, range: 50, base: 0.02, bloom: 0.01, max: 0.09, recover: 0.14, move: 0.03, air: 0.07, aim: "zoom", zoom: 1.2, adsMul: 0.5, slow: 0, melee: false, kick: 0.012, len: 0.3 }),
  smg: w({ id: "smg", name: "SMG", desc: "Spray and pray", slot: "primary", dmg: 15, headDmg: 30, falloffRange: 25, falloffPct: 30, fireMode: "auto", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 12, mag: 35, reload: 1.6, range: 60, base: 0.02, bloom: 0.007, max: 0.1, recover: 0.15, move: 0.025, air: 0.07, aim: "zoom", zoom: 1.25, adsMul: 0.5, slow: 0, melee: false, kick: 0.012, len: 0.4 }),
  burstrifle: w({ id: "burstrifle", name: "Burst rifle", desc: "Tight bursts, red dot sight", slot: "primary", dmg: 22, headDmg: 44, falloffRange: 50, falloffPct: 25, fireMode: "burst", burstCount: 3, burstGap: 0.3, pellets: 1, rate: 14, mag: 30, reload: 1.8, range: 120, base: 0.015, bloom: 0.012, max: 0.09, recover: 0.13, move: 0.03, air: 0.07, aim: "reddot", zoom: 1.2, adsMul: 0.35, slow: 8, melee: false, kick: 0.014, len: 0.5 }),
  shotgun: w({ id: "shotgun", name: "Shotgun", desc: "Close-range delete", slot: "primary", dmg: 12, headDmg: 24, falloffRange: 10, falloffPct: 60, fireMode: "single", burstCount: 3, burstGap: 0.25, pellets: 9, rate: 1.2, mag: 6, reload: 2.2, range: 30, base: 0.07, bloom: 0.02, max: 0.15, recover: 0.1, move: 0.02, air: 0.06, aim: "zoom", zoom: 1.15, adsMul: 0.7, slow: 5, melee: false, kick: 0.05, len: 0.55 }),
  sniper: w({ id: "sniper", name: "Sniper", desc: "Scope in or miss", slot: "primary", dmg: 95, headDmg: 190, falloffRange: 0, falloffPct: 0, fireMode: "single", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 0.8, mag: 5, reload: 2.5, range: 200, base: 0.05, bloom: 0.05, max: 0.16, recover: 0.1, move: 0.08, air: 0.15, aim: "scope", zoom: 4, adsMul: 0.02, slow: 15, melee: false, kick: 0.05, len: 0.8 }),
  minigun: w({ id: "minigun", name: "Minigun", desc: "Endless lead, slow feet", slot: "primary", dmg: 9, headDmg: 18, falloffRange: 30, falloffPct: 35, fireMode: "auto", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 22, mag: 150, reload: 3.5, range: 60, base: 0.03, bloom: 0.004, max: 0.11, recover: 0.08, move: 0.03, air: 0.06, aim: "zoom", zoom: 1.2, adsMul: 0.6, slow: 25, melee: false, kick: 0.008, len: 0.6 }),
  railgun: w({ id: "railgun", name: "Railgun", desc: "Pierces every wall", slot: "primary", dmg: 70, headDmg: 140, falloffRange: 0, falloffPct: 0, fireMode: "single", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 1, mag: 4, reload: 2, range: 200, base: 0.01, bloom: 0.03, max: 0.07, recover: 0.1, move: 0.03, air: 0.06, aim: "zoom", zoom: 2.5, adsMul: 0.1, slow: 10, melee: false, kick: 0.03, len: 0.7 }),
  knife: w({ id: "knife", name: "Knife", desc: "Fast and silent", slot: "knife", dmg: 40, headDmg: 40, falloffRange: 0, falloffPct: 0, fireMode: "single", burstCount: 3, burstGap: 0.25, pellets: 1, rate: 2, mag: 0, reload: 0, range: 2.4, base: 0, bloom: 0, max: 0, recover: 0.1, move: 0, air: 0, aim: "zoom", zoom: 1, adsMul: 1, slow: 0, melee: true, kick: 0.02, len: 0.3 }),
};
export const DEFAULT_LOADOUT: Loadout = { primary: "smg", secondary: "pistol", knife: "knife" };
export const KNIFE_ID: BuiltinId = "knife";

let cloudWeapons: Record<string, Weapon> = {}; // set by setCloudWeapons; declared before the registry is first built

/** Live registry: built-ins plus the player's edits and custom weapons. Mutated in place by loadWeapons(). */
export const WEAPONS = {} as Record<BuiltinId, Weapon> & Record<string, Weapon>;
resetRegistry();

/**
 * Shared content from the cloud: edits to built-in weapons and weapons made by other editors.
 * It sits between the built-ins and this device's own edits, and is the "original" that Reset goes back to.
 */

function resetRegistry() {
  for (const k of Object.keys(WEAPONS)) delete WEAPONS[k];
  for (const [k, v] of Object.entries(DEFAULT_WEAPONS)) WEAPONS[k] = { ...v };
  for (const [k, v] of Object.entries(cloudWeapons)) WEAPONS[k] = { ...v };
}

/** The weapon as it is without this device's edits: the cloud version, else the built-in, else nothing. */
function baseOf(id: string): Weapon | undefined {
  return cloudWeapons[id] ?? (DEFAULT_WEAPONS as Record<string, Weapon | undefined>)[id];
}

/** Cloud rows (id -> raw data). Everything is sanitized, since anyone with an account can write there. */
export function setCloudWeapons(rows: Record<string, unknown>) {
  const out: Record<string, Weapon> = {};
  for (const [id, raw] of Object.entries(rows)) {
    if (!raw || typeof raw !== "object" || !id || id.length > 40) continue;
    const base = (DEFAULT_WEAPONS as Record<string, Weapon | undefined>)[id] ?? DEFAULT_WEAPONS.pistol;
    const clean = sanitizeWeapon({ ...(raw as Partial<Weapon>), id }, base);
    if (id === KNIFE_ID) clean.slot = "knife";
    out[id] = clean;
  }
  cloudWeapons = out;
  loadWeapons();
}
export const isInCloud = (id: WeaponId) => id in cloudWeapons;
/** The weapon the way the cloud has it (what Publish would overwrite). */
export const cloudWeapon = (id: WeaponId): Weapon | undefined => cloudWeapons[id];

/** Weapon by id; unknown ids (e.g. another player's custom weapon) get a harmless stand-in. */
export function getWeapon(id: WeaponId): Weapon {
  return WEAPONS[id] ?? { ...DEFAULT_WEAPONS.pistol, id, name: id.startsWith("custom-") ? "Custom" : id };
}

export function weaponsInSlot(slot: WeaponSlot): Weapon[] {
  return Object.values(WEAPONS).filter((x) => x.slot === slot);
}

/** Speed multiplier while holding this weapon (0..1). */
export function weaponSpeed(W: Weapon): number { return Math.max(0, 1 - W.slow / 100); }

/** Damage of one pellet at a distance, with falloff and the headshot value. */
export function damageAt(W: Weapon, dist: number, head: boolean): number {
  const base = head ? W.headDmg : W.dmg;
  const cut = W.falloffRange > 0 && W.falloffPct > 0 && dist > W.falloffRange ? 1 - Math.min(100, W.falloffPct) / 100 : 1;
  return Math.round(base * cut * 10) / 10;
}

/** Current spread cone half-angle: base (reduced when aiming down sights) plus shot bloom, movement and airborne penalties, capped at the weapon max. */
export function computeSpread(W: Weapon, o: { bloom: number; speedFrac: number; airborne: boolean; ads: number }): number {
  const raw = W.base + o.bloom + W.move * Math.min(1, o.speedFrac) + (o.airborne ? W.air : 0);
  const capped = Math.min(W.max, raw);
  return capped * (1 - o.ads * (1 - W.adsMul));
}

// ---------- persistence ----------
const KEY = "arena-mayhem.weapons.v1";

const num = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : d;
  return Math.min(hi, Math.max(lo, n));
};
const pick = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d);

/** Clamp every field into a sane range so a bad edit can never break the game. */
export function sanitizeWeapon(raw: Partial<Weapon> & { id: string }, base: Weapon = DEFAULT_WEAPONS.pistol): Weapon {
  const slot = pick(raw.slot, SLOTS, base.slot);
  const melee = slot === "knife";
  return {
    id: raw.id,
    name: (typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : base.name).slice(0, 24),
    desc: (typeof raw.desc === "string" ? raw.desc : base.desc).slice(0, 60),
    slot,
    dmg: num(raw.dmg, 0, 500, base.dmg), headDmg: num(raw.headDmg, 0, 1000, base.headDmg),
    falloffRange: num(raw.falloffRange, 0, 500, base.falloffRange), falloffPct: num(raw.falloffPct, 0, 100, base.falloffPct),
    fireMode: pick(raw.fireMode, ["single", "burst", "auto"] as const, base.fireMode),
    burstCount: Math.round(num(raw.burstCount, 2, 10, base.burstCount)), burstGap: num(raw.burstGap, 0.05, 3, base.burstGap),
    pellets: Math.round(num(raw.pellets, 1, 40, base.pellets)), rate: num(raw.rate, 0.1, 60, base.rate),
    mag: melee ? 0 : Math.round(num(raw.mag, 1, 999, base.mag || 12)), reload: melee ? 0 : num(raw.reload, 0, 10, base.reload),
    range: num(raw.range, 1, 500, base.range),
    base: num(raw.base, 0, 0.5, base.base), bloom: num(raw.bloom, 0, 0.2, base.bloom), max: num(raw.max, 0, 0.6, base.max),
    recover: num(raw.recover, 0, 2, base.recover), move: num(raw.move, 0, 0.5, base.move), air: num(raw.air, 0, 0.5, base.air),
    // "laser" was the old name of the red dot sight
    aim: pick((raw.aim as string) === "laser" ? "reddot" : raw.aim, ["zoom", "scope", "reddot"] as const, base.aim),
    dot: pick(raw.dot, ["red", "green"] as const, base.dot ?? "red"), zoom: num(raw.zoom, 1, 8, base.zoom), adsMul: num(raw.adsMul, 0, 1, base.adsMul),
    slow: num(raw.slow, 0, 90, base.slow),
    melee, kick: num(raw.kick, 0, 0.2, base.kick), kickH: num(raw.kickH, 0, 0.2, base.kickH), ramp: num(raw.ramp, 1, 40, base.ramp), len: num(raw.len, 0.15, 1.2, base.len),
  };
}

function readStore(): Record<string, Partial<Weapon> & { id: string }> {
  try {
    if (typeof localStorage === "undefined") return {};
    const j = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    return j && typeof j === "object" ? (j as Record<string, Partial<Weapon> & { id: string }>) : {};
  } catch { return {}; }
}
function writeStore(s: Record<string, Weapon>) {
  try { if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked: edits just won't persist */ }
}

/** Ids whose stored copy differs from the built-in (edited) or that are custom (not built-in). */
function savedOnly(): Record<string, Weapon> {
  const out: Record<string, Weapon> = {};
  for (const [id, wp] of Object.entries(WEAPONS)) {
    const def = baseOf(id);
    if (!def || JSON.stringify(def) !== JSON.stringify(wp)) out[id] = wp;
  }
  return out;
}

/** Rebuild the registry from built-ins plus whatever the player saved. Call on the client only. */
export function loadWeapons() {
  resetRegistry();
  for (const [id, raw] of Object.entries(readStore())) {
    if (!raw || typeof raw !== "object") continue;
    const base = baseOf(id) ?? DEFAULT_WEAPONS.pistol;
    const clean = sanitizeWeapon({ ...raw, id }, base);
    if (id === KNIFE_ID) clean.slot = "knife"; // the knife is not selectable and keeps its slot
    WEAPONS[id] = clean;
  }
}

export function saveWeapon(wp: Weapon) {
  const clean = sanitizeWeapon(wp, baseOf(wp.id) ?? DEFAULT_WEAPONS.pistol);
  if (wp.id === KNIFE_ID) clean.slot = "knife";
  WEAPONS[wp.id] = clean;
  writeStore(savedOnly());
  return clean;
}

/** Weapons that exist only on this device are deleted; the rest go back to the cloud (or built-in) version. */
export function removeWeapon(id: WeaponId) {
  const def = baseOf(id);
  if (def) WEAPONS[id] = { ...def }; else delete WEAPONS[id];
  writeStore(savedOnly());
}

/** Drop this device's copy so it follows the cloud again (used right after publishing it). */
export function forgetLocalWeapon(id: WeaponId) {
  const s = readStore() as Record<string, Weapon>;
  delete s[id]; writeStore(s); loadWeapons();
}

export function newCustomWeapon(from: Weapon): Weapon {
  const id = "custom-" + Math.random().toString(36).slice(2, 8);
  return sanitizeWeapon({ ...from, id, name: from.name + " copy" }, from);
}

export function isBuiltin(id: WeaponId) { return id in DEFAULT_WEAPONS; }

/** Make a loadout valid: each slot must hold an existing weapon of that slot; the knife is fixed. */
export function validLoadout(l: Partial<Loadout> | undefined): Loadout {
  const out: Loadout = { ...DEFAULT_LOADOUT };
  for (const s of ["primary", "secondary"] as const) {
    const id = l?.[s];
    if (id && WEAPONS[id]?.slot === s) out[s] = id;
    else if (!WEAPONS[out[s]] || WEAPONS[out[s]]!.slot !== s) out[s] = weaponsInSlot(s)[0]?.id ?? DEFAULT_LOADOUT[s];
  }
  out.knife = KNIFE_ID;
  return out;
}
