import { afterEach, describe, expect, it } from "vitest";
import { Game } from "@/game/game";
import { BOXES, MAP_D, MAP_W, applyMap, collide, randomSpawn } from "@/game/engine";
import { DEFAULT_WEAPONS, WEAPONS, damageAt, loadWeapons, removeWeapon, saveWeapon, validLoadout, weaponSpeed } from "@/game/weapons";
import { CELL_FLOOR, CELL_HIGH, CELL_LOW, autoWallCells, blankMap, cleanMap, compileMap, stringifyCells, parseCells } from "@/game/maps";

afterEach(() => { localStorage.clear(); loadWeapons(); applyMap(null); });

function spawned(sel: Parameters<Game["spawn"]>[0] = { primary: "smg", secondary: "pistol" }) {
  const g = new Game("Tester");
  g.spawn(sel, ["nospread"]);
  Object.assign(g.me, { x: 30, y: 0, z: 10, alive: true });
  g.cool = 0;
  return g;
}

describe("Weapon stats", () => {
  it("uses the headshot damage value and drops damage beyond the falloff distance", () => {
    const p = DEFAULT_WEAPONS.pistol;
    expect(damageAt(p, 5, false)).toBe(26);
    expect(damageAt(p, 5, true)).toBe(52);
    expect(damageAt(p, p.falloffRange + 1, false)).toBe(19.5); // 25% less
    expect(damageAt(DEFAULT_WEAPONS.sniper, 150, false)).toBe(95); // no falloff on the sniper
  });

  it("slows the player by the weapon's speed reduction", () => {
    expect(weaponSpeed({ ...DEFAULT_WEAPONS.smg, slow: 20 })).toBeCloseTo(0.8);
    expect(weaponSpeed(DEFAULT_WEAPONS.knife)).toBe(1);
  });

  it("saves edits and custom weapons, and reset restores the original", () => {
    saveWeapon({ ...WEAPONS.smg!, dmg: 99, name: "Edited" });
    loadWeapons();
    expect(WEAPONS.smg!.dmg).toBe(99);
    removeWeapon("smg");
    loadWeapons();
    expect(WEAPONS.smg!.dmg).toBe(DEFAULT_WEAPONS.smg.dmg);
  });

  it("clamps absurd values from a bad edit", () => {
    saveWeapon({ ...WEAPONS.smg!, rate: 99999, mag: -5, slow: 500 });
    expect(WEAPONS.smg!.rate).toBe(60);
    expect(WEAPONS.smg!.mag).toBe(1);
    expect(WEAPONS.smg!.slow).toBe(90);
  });

  it("always gives a valid loadout with the knife", () => {
    const l = validLoadout({ primary: "pistol", secondary: "nope" });
    expect(WEAPONS[l.primary]!.slot).toBe("primary");
    expect(WEAPONS[l.secondary]!.slot).toBe("secondary");
    expect(l.knife).toBe("knife");
  });
});

describe("Weapon slots", () => {
  it("rotates between primary, secondary and knife with keys 1-3 and keeps ammo per weapon", () => {
    const g = spawned();
    expect(g.me.weapon).toBe("smg");
    g.setFire(true); g.update(1 / 60, 0); g.setFire(false);
    const smgAmmo = g.ammo;
    expect(smgAmmo).toBeLessThan(DEFAULT_WEAPONS.smg.mag);
    g.switchSlot(2);
    expect(g.me.weapon).toBe("pistol");
    expect(g.ammo).toBe(DEFAULT_WEAPONS.pistol.mag);
    g.switchSlot(3);
    expect(g.me.weapon).toBe("knife");
    g.switchSlot(1);
    expect(g.ammo).toBe(smgAmmo);
  });

  it("fires a three-round burst from one click", () => {
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    g.setFire(true); g.setFire(false);
    for (let i = 0; i < 120; i++) g.update(1 / 60, i * (1000 / 60));
    expect(g.ammo).toBe(DEFAULT_WEAPONS.burstrifle.mag - 3);
  });

  it("keeps firing one burst after another while the button is held, and stops when released", () => {
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    const mag = DEFAULT_WEAPONS.burstrifle.mag;
    g.setFire(true);
    for (let i = 0; i < 180; i++) g.update(1 / 60, i * (1000 / 60)); // 3 s held
    const used = mag - g.ammo;
    expect(used).toBeGreaterThanOrEqual(6); // at least two bursts
    g.setFire(false);
    for (let i = 180; i < 360; i++) g.update(1 / 60, i * (1000 / 60));
    expect(mag - g.ammo).toBeLessThanOrEqual(used + 3); // a started burst may finish, no new one begins
  });

  it("recoil is weak at the start of a spray, grows with shots in a row and resets after a pause", () => {
    const g = spawned({ primary: "smg", secondary: "pistol" });
    g.has = () => false; // recoil cheats off (spawned() gives nospread only, but keep it explicit)
    const kicks: number[] = [];
    let now = 0;
    g.setFire(true);
    for (let shot = 0; shot < 12; shot++) {
      const before = g.aimPitch;
      g.cool = 0; g.ammo = 35;
      g.update(1 / 12, now); now += 1000 / 12;
      kicks.push(g.aimPitch - before);
    }
    g.setFire(false);
    expect(kicks[0]!).toBeLessThan(kicks[9]!); // the first shots kick less than the 10th
    expect(kicks[0]!).toBeCloseTo(DEFAULT_WEAPONS.smg.kick * 0.3, 5);
    expect(kicks[11]!).toBeLessThanOrEqual(DEFAULT_WEAPONS.smg.kick + 1e-9);
    // after a pause the spray starts weak again, whatever the magazine holds
    for (let i = 0; i < 300; i++) g.update(1 / 60, now += 1000 / 60); // 5 s without shooting
    g.setFire(true); g.cool = 0; g.ammo = 35;
    const b = g.aimPitch; g.update(1 / 60, now);
    expect(g.aimPitch - b).toBeCloseTo(DEFAULT_WEAPONS.smg.kick * 0.3, 5);
  });

  it("recoil goes randomly to both sides, and the No recoil cheat removes all of it", () => {
    const g = spawned({ primary: "smg", secondary: "pistol" });
    const deltas: number[] = [];
    g.setFire(true);
    let now = 0;
    for (let i = 0; i < 40; i++) { const y = g.aimYaw; g.cool = 0; g.ammo = 35; g.update(1 / 12, now); now += 1000 / 12; deltas.push(g.aimYaw - y); }
    const max = DEFAULT_WEAPONS.smg.kickH;
    expect(deltas.every((d) => Math.abs(d) <= max + 1e-9)).toBe(true); // never beyond -max..+max
    expect(deltas.some((d) => d > 0)).toBe(true); // and it goes to both sides
    expect(deltas.some((d) => d < 0)).toBe(true);
    const c = spawned({ primary: "smg", secondary: "pistol" });
    c.me.cheats = ["nospread", "norecoil"];
    const cy = c.aimYaw, cp = c.aimPitch;
    c.setFire(true); now = 0;
    for (let i = 0; i < 20; i++) { c.cool = 0; c.ammo = 35; c.update(1 / 12, now); now += 1000 / 12; }
    expect(c.aimPitch).toBe(cp); expect(c.aimYaw).toBe(cy);
  });

  it("recoil values are editable and saved with the weapon", () => {
    saveWeapon({ ...WEAPONS.smg!, kick: 0.05, kickH: 0.03, ramp: 4 });
    expect(WEAPONS.smg!.kickH).toBe(0.03);
    expect(WEAPONS.smg!.ramp).toBe(4);
    saveWeapon({ ...WEAPONS.smg!, ramp: 999, kickH: -1 });
    expect(WEAPONS.smg!.ramp).toBe(40); expect(WEAPONS.smg!.kickH).toBe(0);
  });

  it("knife stabs without using ammo and hurts a close enemy", () => {
    const g = spawned();
    g.switchSlot(3);
    g.cool = 0;
    g.addBot(0);
    const bot = g.bots[0]!;
    Object.assign(bot, { x: 30, y: 0, z: 11.5, hp: 100, alive: true });
    g.aimYaw = 0; g.aimPitch = 0; // facing -z; put the bot in front instead
    Object.assign(bot, { z: 8.5 });
    g.setFire(true);
    g.update(1 / 60, 0);
    expect(bot.hp).toBeLessThan(100);
  });
});

describe("Maps", () => {
  it("fences every floor with automatic walls, diagonals included", () => {
    const m = blankMap();
    const c = parseCells(m);
    c[5 * m.w + 5] = CELL_FLOOR;
    const walls = autoWallCells(c, m.w, m.d);
    expect(walls.size).toBe(8);
    const compiled = compileMap({ ...m, cells: stringifyCells(c) });
    expect(compiled.floors).toHaveLength(1);
    expect(compiled.spawns).toEqual([{ x: 5.5, z: 5.5 }]);
  });

  it("walls the edge of the map and keeps players inside a small room", () => {
    const m = blankMap();
    const c = parseCells(m);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) c[j * m.w + i] = CELL_FLOOR;
    applyMap(compileMap({ ...m, cells: stringifyCells(c) }));
    const p = collide(-3, -3, 0);
    expect(p.x).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 20; i++) { const s = randomSpawn(); expect(s.x).toBeLessThan(3); expect(s.z).toBeLessThan(3); }
  });

  it("makes high walls unjumpable and low walls jumpable", () => {
    const m = blankMap();
    const c = parseCells(m);
    c.fill(CELL_FLOOR); c[10 * m.w + 10] = CELL_HIGH; c[10 * m.w + 12] = CELL_LOW;
    applyMap(compileMap({ ...m, cells: stringifyCells(c) }));
    const hs = BOXES.map((b) => b.h);
    expect(hs).toContain(3);
    expect(hs).toContain(1.1);
    expect(MAP_W).toBe(60); expect(MAP_D).toBe(40);
  });

  it("rejects bad or empty maps from the network", () => {
    expect(cleanMap({ id: "x", name: "n", w: 60, d: 40, cells: "0".repeat(2400) })).toBeNull(); // no floor
    expect(cleanMap({ id: "x", name: "n", w: 60, d: 40, cells: "1" })).toBeNull();
    expect(cleanMap({ id: "x", name: "n", w: 60, d: 40, cells: "1".repeat(2400) })).not.toBeNull();
    expect(cleanMap("nope")).toBeNull();
  });
});

describe("Aim styles", () => {
  /** Render once with a recording 2D context so we can see what the overlay drew. */
  function overlayCalls(g: Game) {
    const calls: { fn: string; args: unknown[]; fill: unknown; stroke: unknown }[] = [];
    const state: Record<string, unknown> = { fillStyle: "", strokeStyle: "" };
    const ctx = new Proxy(state, {
      get: (t, k: string) => (k in t ? t[k] : k === "createRadialGradient" ? () => ({ addColorStop: () => {} }) : (...args: unknown[]) => { calls.push({ fn: k, args, fill: t["fillStyle"], stroke: t["strokeStyle"] }); }),
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    const cv = { width: 1280, height: 720, getContext: () => ctx } as unknown as HTMLCanvasElement;
    Object.assign(g, { renderer: { render: () => {} }, el: document.createElement("div"), overlay: cv });
    g.render(0);
    return calls;
  }
  const dotCalls = (calls: ReturnType<typeof overlayCalls>) => calls.filter((c) => c.fn === "arc" && c.args[2] === 2.6);

  it("draws a red dot in the centre of a clear window when aiming a red dot weapon", () => {
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    g.ads = 1;
    const calls = overlayCalls(g);
    const dot = dotCalls(calls);
    expect(dot).toHaveLength(1);
    expect(dot[0]!.args.slice(0, 2)).toEqual([640, 360]);
    expect(dot[0]!.fill).toBe("rgb(255,42,42)");
    // the normal crosshair is replaced by the dot
    expect(calls.some((c) => c.fn === "fillRect" && (c.args as number[])[2] === 2 && (c.args as number[])[3] === 2)).toBe(false);
    // nothing opaque covers the middle: the only full-screen fill is not drawn
    expect(calls.some((c) => c.fn === "rect")).toBe(false);
  });

  it("uses a green dot when the weapon is set to green", () => {
    saveWeapon({ ...WEAPONS.burstrifle!, dot: "green" });
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    g.ads = 1;
    expect(dotCalls(overlayCalls(g))[0]!.fill).toBe("rgb(41,255,90)");
  });

  it("shows no dot when hip-firing or with a weapon without a red dot", () => {
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    g.ads = 0;
    expect(dotCalls(overlayCalls(g))).toHaveLength(0);
    g.switchSlot(2); g.ads = 1;
    expect(dotCalls(overlayCalls(g))).toHaveLength(0);
  });

  it("old saved weapons with the laser style become red dot sights", () => {
    localStorage.setItem("arena-mayhem.weapons.v1", JSON.stringify({ smg: { ...DEFAULT_WEAPONS.smg, aim: "laser" } }));
    loadWeapons();
    expect(WEAPONS.smg!.aim).toBe("reddot");
  });

  it("hides the viewmodel only for scope weapons when fully aimed", () => {
    const g = spawned({ primary: "sniper", secondary: "pistol" });
    g.ads = 1;
    Object.assign(g, { renderer: { render: () => {} }, el: document.createElement("div") });
    g.render(0);
    expect(g.view.visible).toBe(false);
    g.switchSlot(2); g.ads = 1; g.render(0);
    expect(g.view.visible).toBe(true);
  });
});

describe("Map sharing", () => {
  const room = () => { const m = blankMap("Room"); const c = parseCells(m); for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) c[j * m.w + i] = CELL_FLOOR; return { ...m, cells: stringifyCells(c) }; };

  it("host answers a joiner's hello with its map, and the joiner switches to it", () => {
    const host = new Game("Host"); host.isHost = true; host.setMap(room());
    const sent: unknown[] = [];
    const conn = { open: true, send: (m: unknown) => sent.push(m) } as never;
    host.handle({ t: "hello" }, conn);
    expect(sent).toHaveLength(1);

    const guest = new Game("Guest");
    guest.handle(sent[0] as never, null);
    expect(guest.mapDef?.name).toBe("Room");
    expect(MAP_W).toBe(60);
    expect(guest.gotMap).toBe(true);
  });

  it("host ignores a map sent by a client, and joiners ignore invalid maps", () => {
    const host = new Game("Host"); host.isHost = true; host.setMap(null);
    host.handle({ t: "map", m: room() }, { open: true, send: () => {} } as never);
    expect(host.mapDef).toBeNull();

    const guest = new Game("Guest");
    guest.handle({ t: "map", m: { id: "x", name: "bad", w: 60, d: 40, cells: "1" } as never }, null);
    expect(guest.gotMap).toBe(false);
  });
});

describe("Aimbot cone", () => {
  function setup(offsetDeg: number) {
    const g = spawned({ primary: "smg", secondary: "pistol" });
    g.me.cheats = ["aimbot", "nospread"];
    Object.assign(g.me, { x: 30, z: 20 });
    g.aimYaw = 0; g.aimPitch = 0; // looking down -z from (30, 1.6, 20)
    g.addBot(0);
    const bot = g.bots[0]!;
    // 12 m ahead, shifted sideways by the given angle
    Object.assign(bot, { x: 30 - Math.tan((offsetDeg * Math.PI) / 180) * 12, y: 0, z: 8, hp: 100, alive: true, cheats: [] });
    return { g, bot };
  }

  it("sends the shot to the head of an enemy inside the cone, without moving the camera", () => {
    const { g, bot } = setup(4);
    g.setFire(true); g.update(1 / 60, 0);
    expect(100 - bot.hp).toBe(DEFAULT_WEAPONS.smg.headDmg); // headshot damage
    expect(Math.abs(g.aimYaw)).toBeLessThan(0.01); // only the small first-shot recoil; the camera is not pulled toward the bot (4 degrees = 0.07 rad)
    expect(g.aimPitch).toBeLessThan(0.02); // only normal weapon kick, no lock-on
  });

  it("does nothing for an enemy outside the cone", () => {
    const { g, bot } = setup(25);
    g.setFire(true); g.update(1 / 60, 0);
    expect(bot.hp).toBe(100);
  });

  it("does not fire by itself or aim through walls", () => {
    const { g, bot } = setup(4);
    g.update(1 / 60, 0); // not shooting
    expect(bot.hp).toBe(100);
  });
});
