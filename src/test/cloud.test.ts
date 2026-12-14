import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "sb_publishable_" + "x".repeat(30);
type Row = { id: string; data: unknown };

/** A tiny fake of the two Supabase endpoints used: auth and REST tables. */
function fakeServer() {
  const tables = { weapons: [] as Row[], maps: [] as Row[] };
  const calls: { method: string; url: string; auth: string | null; body?: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const h = (init.headers ?? {}) as Record<string, string>;
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, url, auth: h["Authorization"] ?? null, body });
    const json = (o: unknown, status = 200) => ({ ok: status < 300, status, json: async () => o });
    if (url.includes("/auth/v1/token?grant_type=password")) return body.password === "secret1" ? json({ access_token: "A", refresh_token: "R", expires_in: 3600, user: { email: body.email } }) : json({ error_description: "Invalid login credentials" }, 400);
    if (url.includes("/auth/v1/signup")) return json({ id: "u1" }); // email confirmation required: no session
    const m = /rest\/v1\/(weapons|maps)(\?(.*))?$/.exec(url);
    if (!m) return json({}, 404);
    const name = m[1] as "weapons" | "maps"; const t = tables[name];
    if (method === "GET") return json(t);
    if (h["Authorization"] === `Bearer ${KEY}`) return json({ message: "new row violates row-level security policy" }, 401); // anonymous can only read
    if (method === "POST") { const i = t.findIndex((r) => r.id === body.id); if (i >= 0) t[i] = body; else t.push(body); return json(null, 201); }
    if (method === "DELETE") { const id = decodeURIComponent((m[3] ?? "").replace("id=eq.", "")); tables[name] = t.filter((r) => r.id !== id); return json(null, 204); }
    return json({}, 400);
  }));
  return { tables, calls };
}

async function load() {
  vi.resetModules();
  const cloud = await import("@/game/cloud");
  cloud.setCloudKey(KEY);
  const weapons = await import("@/game/weapons");
  const maps = await import("@/game/maps");
  return { cloud, weapons, maps };
}

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("Cloud content", () => {
  it("is off without a key", async () => {
    vi.resetModules();
    const cloud = await import("@/game/cloud");
    cloud.setCloudKey("");
    expect(cloud.cloudConfigured()).toBe(false);
    expect(await cloud.syncCloud()).toBe(false);
  });

  it("loads shared weapons and maps without logging in, sanitizing whatever is in the table", async () => {
    const srv = fakeServer(); const { cloud, weapons, maps } = await load();
    srv.tables.weapons.push({ id: "smg", data: { ...weapons.DEFAULT_WEAPONS.smg, dmg: 99999, name: "Cloud SMG" } });
    srv.tables.weapons.push({ id: "custom-abc", data: { ...weapons.DEFAULT_WEAPONS.pistol, name: "Shared gun", slot: "secondary" } });
    srv.tables.weapons.push({ id: "junk", data: "not an object" });
    srv.tables.maps.push({ id: "m1", data: { name: "Shared map", w: 60, d: 40, cells: "1".repeat(2400) } });
    srv.tables.maps.push({ id: "m2", data: { name: "broken", w: 60, d: 40, cells: "1" } });
    expect(await cloud.syncCloud()).toBe(true);
    expect(weapons.WEAPONS["smg"]!.name).toBe("Cloud SMG");
    expect(weapons.WEAPONS["smg"]!.dmg).toBe(500); // clamped
    expect(weapons.WEAPONS["custom-abc"]?.name).toBe("Shared gun");
    expect(weapons.WEAPONS["junk"]).toBeUndefined();
    expect(maps.allMaps().map((m) => m.id)).toEqual(["m1"]);
    expect(srv.calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("this device's edits sit on top of the cloud version, and Reset goes back to the cloud one", async () => {
    const srv = fakeServer(); const { cloud, weapons } = await load();
    srv.tables.weapons.push({ id: "smg", data: { ...weapons.DEFAULT_WEAPONS.smg, name: "Cloud SMG" } });
    await cloud.syncCloud();
    weapons.saveWeapon({ ...weapons.WEAPONS["smg"]!, dmg: 40 });
    expect(weapons.WEAPONS["smg"]!.dmg).toBe(40);
    weapons.removeWeapon("smg");
    expect(weapons.WEAPONS["smg"]!.name).toBe("Cloud SMG");
    expect(weapons.WEAPONS["smg"]!.dmg).toBe(weapons.DEFAULT_WEAPONS.smg.dmg);
  });

  it("a local map with the same id wins over the cloud copy", async () => {
    const srv = fakeServer(); const { cloud, maps } = await load();
    const cells = "1".repeat(2400);
    srv.tables.maps.push({ id: "m1", data: { name: "Cloud name", w: 60, d: 40, cells } });
    await cloud.syncCloud();
    maps.saveMaps([{ id: "m1", name: "My edit", w: 60, d: 40, cells }]);
    expect(maps.allMaps()).toHaveLength(1);
    expect(maps.allMaps()[0]!.name).toBe("My edit");
  });

  it("signs in, publishes a weapon, and everyone then gets it; anonymous writes are refused", async () => {
    const srv = fakeServer(); const { cloud, weapons } = await load();
    const w = weapons.saveWeapon({ ...weapons.newCustomWeapon(weapons.DEFAULT_WEAPONS.pistol), name: "Mine" });
    await expect(cloud.publishWeapon(w)).rejects.toThrow("Sign in first");
    await expect(cloud.signIn("a@b.c", "wrong")).rejects.toThrow("Invalid login credentials");
    await cloud.signIn("a@b.c", "secret1");
    expect(cloud.currentSession()?.email).toBe("a@b.c");
    await cloud.publishWeapon(w);
    expect(srv.tables.weapons.map((r) => r.id)).toEqual([w.id]);
    expect(srv.calls.find((c) => c.method === "POST" && c.url.includes("/rest/v1/"))?.auth).toBe("Bearer A");
    expect(weapons.isInCloud(w.id)).toBe(true);
    // the local copy was dropped so this device follows the cloud again
    expect(JSON.parse(localStorage.getItem("arena-mayhem.weapons.v1") ?? "{}")[w.id]).toBeUndefined();
    expect(weapons.WEAPONS[w.id]?.name).toBe("Mine");
    await cloud.deleteFromCloud("weapons", w.id);
    expect(srv.tables.weapons).toHaveLength(0);
    expect(weapons.WEAPONS[w.id]).toBeUndefined();
  });

  it("sign up without a session asks for email confirmation; sign out clears the session", async () => {
    fakeServer(); const { cloud } = await load();
    expect(await cloud.signUp("n@b.c", "secret1")).toBe(false);
    expect(cloud.currentSession()).toBeNull();
    await cloud.signIn("n@b.c", "secret1");
    expect(cloud.currentSession()).not.toBeNull();
    cloud.signOut();
    expect(cloud.currentSession()).toBeNull();
  });

  it("publishes a map, including its bomb setup", async () => {
    const srv = fakeServer(); const { cloud, maps } = await load();
    await cloud.signIn("a@b.c", "secret1");
    const m = maps.blankMap("Bomb map"); const c = maps.parseCells(m);
    for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) c[j * m.w + i] = maps.CELL_FLOOR;
    const def = { ...m, cells: maps.stringifyCells(c), bomb: { ...maps.blankBomb(), bombSpawns: [{ x: 2, z: 2 }], disarmSpawns: [{ x: 15, z: 15 }], zones: [{ x: 8, z: 8, w: 3, d: 3 }] } };
    await cloud.publishMap(def);
    expect(maps.allMaps()[0]?.bomb?.zones).toHaveLength(1);
    expect(srv.tables.maps).toHaveLength(1);
  });
});
