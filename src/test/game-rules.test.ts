import { describe, expect, it } from "vitest";
import { Game } from "@/game/game";
import { JUMP_V, WEAPONS } from "@/game/engine";

function spawnedGame(weapon: keyof typeof WEAPONS = "pistol", cheats: Parameters<Game["spawn"]>[1] = []) {
  const game = new Game("Tester");
  game.spawn(weapon, cheats);
  Object.assign(game.me, { x: 30, y: 0, z: 10, alive: true });
  game.cool = 0;
  return game;
}

describe("Pistol semi-automatic fire", () => {
  it("fires exactly once while the left button is held", () => {
    const game = spawnedGame();
    game.setFire(true);

    for (let i = 0; i < 60; i++) game.update(1 / 60, i * (1000 / 60));

    expect(game.ammo).toBe(WEAPONS.pistol.mag - 1);
  });

  it("fires again after release and a new click", () => {
    const game = spawnedGame();
    game.setFire(true);
    game.update(1 / 60, 0);
    game.setFire(false);
    game.update(0.3, 300);
    game.setFire(true);
    game.update(1 / 60, 316);

    expect(game.ammo).toBe(WEAPONS.pistol.mag - 2);
  });

  it("keeps other weapons automatic while fire is held", () => {
    const game = spawnedGame("smg");
    game.setFire(true);

    for (let i = 0; i < 30; i++) game.update(1 / 60, i * (1000 / 60));

    expect(game.ammo).toBeLessThan(WEAPONS.smg.mag - 1);
  });
});

describe("Infinite Jumps", () => {
  it("allows repeated mid-air jumps without landing", () => {
    const game = spawnedGame("pistol", ["airjump"]);
    game.keys.add(" ");
    game.pressJump();
    game.update(1 / 60, 0);
    expect(game.grounded).toBe(false);
    expect(game.vel.y).toBeCloseTo(JUMP_V - 20 / 60);

    for (let i = 1; i <= 12; i++) game.update(1 / 60, i * (1000 / 60));
    expect(game.me.y).toBeGreaterThan(0);
    expect(game.vel.y).toBeLessThan(JUMP_V);

    game.pressJump();
    game.update(1 / 60, 13 * (1000 / 60));

    expect(game.grounded).toBe(false);
    expect(game.vel.y).toBeCloseTo(JUMP_V - 20 / 60);
  });

  it("does not allow a mid-air jump without the cheat", () => {
    const game = spawnedGame();
    game.keys.add(" ");
    game.pressJump();
    game.update(1 / 60, 0);
    const before = game.vel.y;

    game.pressJump();
    game.update(1 / 60, 1000 / 60);

    // Only gravity acts: the second Space press must not push the player up again.
    expect(game.vel.y).toBeCloseTo(before - 20 / 60);
  });
});

describe("Jumping", () => {
  it("jumps on a single Space press, without holding the key", () => {
    const game = spawnedGame();
    game.pressJump();
    game.update(1 / 60, 0);

    expect(game.grounded).toBe(false);
    expect(game.vel.y).toBeGreaterThan(0);
  });
});
