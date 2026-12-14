import { describe, expect, it } from "vitest";
import { Game } from "@/game/game";
import { FREEZE_TIME } from "@/game/bomb";
import { CELL_FLOOR, blankBomb, blankMap, parseCells, stringifyCells, type MapDef } from "@/game/maps";

function bombMap(): MapDef {
  const m = blankMap("Bomb"); const c = parseCells(m);
  for (let i = 0; i < 40; i++) for (let j = 0; j < 30; j++) c[j * m.w + i] = CELL_FLOOR;
  return { ...m, cells: stringifyCells(c), bomb: { ...blankBomb(), bombSpawns: [{ x: 3, z: 3 }], disarmSpawns: [{ x: 35, z: 25 }], zones: [{ x: 18, z: 12, w: 4, d: 4 }], plantWindow: 60, fuse: 30 } };
}
const remoteState = (id: string) => ({ t: "state" as const, s: { id, name: id, color: "#fff", x: 35, y: 0, z: 25, yaw: 0, pitch: 0, hp: 100, alive: true, weapon: "smg", kills: 0, deaths: 0, cheats: [] } });

function lobby() {
  const g = new Game("Host"); g.isHost = true; g.setMap(bombMap()); g.setMode("bomb");
  const sent: unknown[] = [];
  g.send = (m) => { sent.push(m); };
  g.handle(remoteState("guest") as never, null);
  return { g, sent };
}

describe("Bomb mode in the game", () => {
  it("shares the mode with joiners together with the map", () => {
    const { g } = lobby();
    const out: { t: string; mode?: string }[] = [];
    g.handle({ t: "hello" }, { open: true, send: (m: never) => out.push(m) } as never);
    expect(out[0]?.mode).toBe("bomb");
    const guest = new Game("Guest");
    guest.handle(out[0] as never, null);
    expect(guest.mode).toBe("bomb");
    expect(guest.bombCfg()?.zones).toHaveLength(1);
  });

  it("never adds bots", () => {
    const { g } = lobby();
    g.addBot(0);
    expect(g.bots).toHaveLength(0);
  });

  it("starts a round: spawns each team on its own side, frozen, then lets them move", () => {
    const { g } = lobby();
    g.update(0.016, 1000);
    expect(g.round?.phase).toBe("freeze");
    expect(g.me.alive).toBe(true);
    const mine = g.teamOf(g.me.id)!;
    const bombSide = mine === g.round!.bombTeam;
    expect(Math.hypot(g.me.x - (bombSide ? 3.5 : 35.5), g.me.z - (bombSide ? 3.5 : 25.5))).toBeLessThan(3);
    g.keys.add("w");
    const z0 = g.me.z;
    g.update(0.1, 1100);
    expect(g.me.z).toBe(z0); // frozen
    g.update(0.1, 1000 + (FREEZE_TIME + 0.5) * 1000);
    g.update(0.2, 1000 + (FREEZE_TIME + 0.7) * 1000);
    expect(g.round?.phase).toBe("live");
    expect(g.me.z).not.toBe(z0);
  });

  it("has no friendly fire", () => {
    const { g } = lobby();
    g.update(0.016, 1000);
    const other = g.teamOf("guest")!;
    expect(g.foes().some((p) => p.id === "guest")).toBe(g.teamOf(g.me.id) !== other);
    g.teams.set("guest", g.teamOf(g.me.id)!);
    expect(g.foes().some((p) => p.id === "guest")).toBe(false);
  });

  it("plants by holding E in the zone and a defender defuses through a message", () => {
    const { g } = lobby();
    g.update(0.016, 1000);
    // make me the bomb carrier
    const bombTeam = g.round!.bombTeam;
    g.ref!.teams.set(g.me.id, bombTeam); g.ref!.teams.set("guest", (1 - bombTeam) as 0 | 1);
    const alive = (t: number) => { g.remotes.get("guest")!.seen = t; };
    alive(1000 + (FREEZE_TIME + 0.5) * 1000);
    g.update(0.016, 1000 + (FREEZE_TIME + 0.5) * 1000);
    alive(1000 + (FREEZE_TIME + 3) * 1000);
    g.update(0.016, 1000 + (FREEZE_TIME + 3) * 1000);
    expect(g.round?.phase).toBe("live");
    // force a known carrier (me) and put me in the zone
    (g.ref as unknown as { carrier: string }).carrier = g.me.id;
    g.me.x = 20; g.me.z = 14;
    let t = 1000 + (FREEZE_TIME + 3) * 1000;
    g.update(0.016, t); // refreshes the round message
    g.keys.add("e");
    for (let i = 0; i < 40; i++) { t += 100; alive(t); g.update(0.1, t); }
    expect(g.round?.phase).toBe("planted");
    expect(g.round?.bomb?.zone).toBe(0);
    // the defender (guest) reports a defuse
    // (the handler stamps real time; the test runs on a fake clock, so report on that clock)
    g.ref!.defused("guest", t);
    t += 100; alive(t); g.update(0.1, t);
    expect(g.round?.phase).toBe("ended");
    expect(g.round?.winner).toBe(1 - bombTeam);
  });
});
