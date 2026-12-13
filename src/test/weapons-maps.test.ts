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
  function renderOnce(g: Game) {
    // a stub renderer is enough: render() positions the laser dot before drawing
    Object.assign(g, { renderer: { render: () => {} }, el: document.createElement("div") });
    g.render(0);
  }

  it("shows a laser dot on the wall in front while aiming a laser weapon", () => {
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    g.aimYaw = 0; g.aimPitch = 0; g.ads = 1;
    renderOnce(g);
    expect(g.laser.visible).toBe(true);
    expect(g.laser.position.y).toBeCloseTo(1.6);
    expect(g.laser.position.x).toBeCloseTo(30);
    expect(g.laser.position.z).toBeLessThan(10);
    expect(g.laser.position.z).toBeGreaterThan(-1); // stops at the first wall, not at max range
  });

  it("hides the dot when not aiming, or with a weapon that has no laser", () => {
    const g = spawned({ primary: "burstrifle", secondary: "pistol" });
    g.ads = 0; renderOnce(g);
    expect(g.laser.visible).toBe(false);
    g.switchSlot(2); g.ads = 1; renderOnce(g);
    expect(g.laser.visible).toBe(false);
  });

  it("hides the viewmodel only for scope weapons when fully aimed", () => {
    const g = spawned({ primary: "sniper", secondary: "pistol" });
    g.ads = 1; renderOnce(g);
    expect(g.view.visible).toBe(false);
    g.switchSlot(2); g.ads = 1; renderOnce(g);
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
