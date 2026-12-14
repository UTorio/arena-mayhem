import { describe, expect, it } from "vitest";
import { DEFUSE_TIME, END_TIME, FREEZE_TIME, PLANT_TIME, ROUNDS_TO_WIN, Referee, cleanRound, zoneIndexAt, type Seen } from "@/game/bomb";
import { blankBomb, type BombConfig } from "@/game/maps";

const cfg = (): BombConfig => ({ ...blankBomb(), bombSpawns: [{ x: 2, z: 2 }], disarmSpawns: [{ x: 20, z: 20 }], zones: [{ x: 10, z: 10, w: 4, d: 3 }, { x: 30, z: 5, w: 3, d: 3 }], plantWindow: 60, fuse: 30 });

/** A tiny harness: 2 v 2, ids a1 a2 / b1 b2, deterministic. Players get teams in join order: a1->0 b1? see below. */
function setup() {
  const ref = new Referee(cfg(), () => 0);
  const players: Seen[] = ["p1", "p2", "p3", "p4"].map((id) => ({ id, alive: true }));
  let now = 1000;
  const step = (sec: number) => { now += sec * 1000; ref.tick(now, players); };
  const kill = (...ids: string[]) => ids.forEach((id) => { players.find((p) => p.id === id)!.alive = false; });
  const bombers = () => players.filter((p) => ref.teams.get(p.id) === ref.bombTeam).map((p) => p.id);
  const defenders = () => players.filter((p) => ref.teams.get(p.id) !== ref.bombTeam).map((p) => p.id);
  const toLive = () => { step(0); step(FREEZE_TIME + 0.1); step(2); }; // past the 1 s grace
  return { ref, players, step, kill, bombers, defenders, toLive, now: () => now };
}

describe("Bomb mode referee", () => {
  it("waits for both teams, then freezes everyone before the round goes live", () => {
    const ref = new Referee(cfg());
    ref.tick(0, [{ id: "solo", alive: true }]);
    expect(ref.phase).toBe("waiting");
    const t = setup();
    t.step(0);
    expect(t.ref.phase).toBe("freeze");
    expect(t.ref.message(t.now()).left).toBeCloseTo(FREEZE_TIME);
    t.step(FREEZE_TIME + 0.1);
    expect(t.ref.phase).toBe("live");
    expect(t.ref.message(t.now()).left).toBeCloseTo(59.9, 0); // the plant window from the map
  });

  it("splits players into balanced teams and swaps who carries the bomb every round", () => {
    const t = setup(); t.step(0);
    const sizes: [number, number] = [0, 0]; for (const tm of t.ref.teams.values()) sizes[tm]++;
    expect(sizes).toEqual([2, 2]);
    const first = t.ref.bombTeam;
    t.toLive(); t.kill(...t.bombers()); t.step(0.1); // round ends
    t.step(END_TIME + 0.1); t.step(0.1);
    expect(t.ref.n).toBe(2);
    expect(t.ref.bombTeam).toBe(1 - first);
  });

  it("the bomb team wins when the bomb explodes", () => {
    const t = setup(); t.toLive();
    const carrier = t.ref.carrier!;
    expect(t.bombers()).toContain(carrier);
    expect(t.ref.planted(carrier, 0, 11, 11, t.now())).toBe(true);
    expect(t.ref.phase).toBe("planted");
    t.step(31);
    expect(t.ref.phase).toBe("ended");
    expect(t.ref.winner).toBe(t.ref.bombTeam);
    expect(t.ref.reason).toMatch(/exploded/);
    expect(t.ref.scores[t.ref.bombTeam]).toBe(1);
  });

  it("the disarm team wins if the bomb is not planted in time", () => {
    const t = setup(); t.toLive();
    t.step(61);
    expect(t.ref.phase).toBe("ended");
    expect(t.ref.winner).toBe(1 - t.ref.bombTeam);
    expect(t.ref.reason).toMatch(/not planted/);
  });

  it("the disarm team wins if the whole bomb team dies before planting", () => {
    const t = setup(); t.toLive();
    t.kill(...t.bombers()); t.step(0.1);
    expect(t.ref.phase).toBe("ended");
    expect(t.ref.winner).toBe(1 - t.ref.bombTeam);
  });

  it("passes the bomb to a living teammate when the carrier dies", () => {
    const t = setup(); t.toLive();
    const first = t.ref.carrier!;
    t.kill(first); t.step(0.1);
    expect(t.ref.phase).toBe("live");
    expect(t.ref.carrier).not.toBe(first);
    expect(t.bombers()).toContain(t.ref.carrier);
  });

  it("does not end the round when the bomb team dies after planting, until it is defused or explodes", () => {
    const t = setup(); t.toLive();
    t.ref.planted(t.ref.carrier!, 1, 31, 6, t.now());
    t.kill(...t.bombers()); t.step(5);
    expect(t.ref.phase).toBe("planted");
    // a defender defuses
    expect(t.ref.defused(t.defenders()[0]!, t.now())).toBe(true);
    expect(t.ref.phase).toBe("ended");
    expect(t.ref.winner).toBe(1 - t.ref.bombTeam);
    expect(t.ref.reason).toMatch(/defused/);
  });

  it("lets the bomb explode and win even if the bomb team is dead", () => {
    const t = setup(); t.toLive();
    t.ref.planted(t.ref.carrier!, 0, 11, 11, t.now());
    t.kill(...t.bombers()); t.step(31);
    expect(t.ref.winner).toBe(t.ref.bombTeam);
  });

  it("the bomb team wins if the disarm team is eliminated, planted or not", () => {
    const t = setup(); t.toLive();
    t.kill(...t.defenders()); t.step(0.1);
    expect(t.ref.winner).toBe(t.ref.bombTeam);
    expect(t.ref.reason).toMatch(/Disarm team eliminated/);
  });

  it("only the carrier can plant, only in a real zone, and only defenders can defuse", () => {
    const t = setup(); t.toLive();
    const other = t.bombers().find((id) => id !== t.ref.carrier)!;
    expect(t.ref.planted(other, 0, 11, 11, t.now())).toBe(false);
    expect(t.ref.planted(t.ref.carrier!, 7, 11, 11, t.now())).toBe(false);
    expect(t.ref.planted(t.ref.carrier!, 0, 11, 11, t.now())).toBe(true);
    expect(t.ref.defused(t.bombers()[0]!, t.now())).toBe(false);
    expect(t.ref.phase).toBe("planted");
  });

  it("ignores plant and defuse reports outside their phase", () => {
    const t = setup(); t.step(0);
    expect(t.ref.planted(t.ref.carrier!, 0, 11, 11, t.now())).toBe(false); // still frozen
    expect(t.ref.defused(t.defenders()[0]!, t.now())).toBe(false);
  });

  it("ends the match at the target score, then starts over from 0-0", () => {
    const t = setup(); t.step(0);
    const disarm = (1 - t.ref.bombTeam) as 0 | 1;
    t.ref.scores[disarm] = ROUNDS_TO_WIN - 1; // one round away from winning
    t.step(FREEZE_TIME + 0.1); t.step(2);
    t.kill(...t.bombers()); t.step(0.1);
    expect(t.ref.scores[disarm]).toBe(ROUNDS_TO_WIN);
    expect(t.ref.matchOver).toBe(true);
    t.step(9); t.step(0.1);
    expect(t.ref.scores).toEqual([0, 0]);
    expect(t.ref.matchOver).toBe(false);
  });

  it("names zones by position so deleting one renames the rest", () => {
    const c = cfg();
    expect(zoneIndexAt(c, 11, 11)).toBe(0);
    expect(zoneIndexAt(c, 31, 6)).toBe(1);
    expect(zoneIndexAt(c, 0, 0)).toBe(-1);
    c.zones.splice(0, 1); // delete "A": the old "B" is now index 0
    expect(zoneIndexAt(c, 31, 6)).toBe(0);
  });

  it("exposes the channel times as constants", () => {
    expect(PLANT_TIME).toBeLessThan(DEFUSE_TIME);
  });

  it("validates round messages from the network", () => {
    const t = setup(); t.step(0);
    const msg = t.ref.message(t.now());
    expect(cleanRound(JSON.parse(JSON.stringify(msg)))).toEqual(msg);
    expect(cleanRound({ ...msg, phase: "nope" })).toBeNull();
    expect(cleanRound("x")).toBeNull();
    expect(cleanRound({ ...msg, teams: [["a", 5], ["b", 1]] })!.teams).toEqual([["b", 1]]);
  });
});
