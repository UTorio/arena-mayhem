import { describe, expect, it } from "vitest";
import { Game } from "@/game/game";
import { SPINBOT_SPIN_SPEED, type CheatId } from "@/game/engine";

const FACE_BACKWARD_MS = (Math.PI / SPINBOT_SPIN_SPEED) * 1000;

function gameWithBot(cheats: CheatId[] = ["spinbot", "nospread", "norecoil"]) {
  const game = new Game("Tester");
  game.spawn("pistol", cheats);
  Object.assign(game.me, { x: 30, y: 0, z: 10, hp: 100, alive: true });
  game.aimYaw = 0; // The camera faces -z; the bot is behind it at +z.
  game.aimPitch = 0;
  game.cool = 0;
  game.addBot(0);
  const bot = game.bots[0]!;
  Object.assign(bot, { x: 30, y: 0, z: 15, hp: 100, alive: true });
  return { game, bot };
}

describe("Spinbot", () => {
  it("rotates bullets and the avatar without rotating the player's own aim", () => {
    const { game, bot } = gameWithBot();
    game.setFire(true);

    game.update(1 / 60, FACE_BACKWARD_MS);

    expect(game.ammo).toBe(11);
    expect(bot.hp).toBe(48); // Pistol: 26 damage, doubled to 52 on a headshot.
    expect(game.me.yaw).toBeCloseTo(Math.PI);
    expect(game.aimYaw).toBe(0);
  });

  it("does not fire by itself and leaves WASD aligned with the camera", () => {
    const { game, bot } = gameWithBot();
    game.keys.add("w");

    game.update(1 / 60, FACE_BACKWARD_MS);

    expect(game.ammo).toBe(12);
    expect(bot.hp).toBe(100);
    expect(game.me.z).toBeLessThan(10);
    expect(game.aimYaw).toBe(0);
  });

  it("lets Triggerbot fire when the rotating shot direction crosses an enemy", () => {
    const { game, bot } = gameWithBot(["spinbot", "triggerbot", "nospread"]);

    game.update(1 / 60, FACE_BACKWARD_MS);

    expect(game.fireDown).toBe(false);
    expect(game.ammo).toBe(11);
    expect(bot.hp).toBe(48);
  });
});
