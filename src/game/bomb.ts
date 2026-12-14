// Bomb mode rules. The lobby host runs the Referee and broadcasts its state; everyone else just displays it.
import type { BombConfig } from "./maps";

export type Team = 0 | 1;
export type Phase = "waiting" | "freeze" | "live" | "planted" | "ended";
export const TEAM_NAMES = ["Blue", "Orange"] as const;
export const TEAM_COLORS = ["#3b9bff", "#ff9b3b"] as const;

export const FREEZE_TIME = 4; // everyone is spawned and held in place
export const END_TIME = 5; // round result on screen
export const MATCH_END_TIME = 8;
export const ROUNDS_TO_WIN = 4;
export const PLANT_TIME = 3; // seconds holding E in a zone
export const DEFUSE_TIME = 5; // seconds holding E next to the bomb
export const DEFUSE_RANGE = 2.2;
const GRACE = 1; // seconds into a live round before eliminations count (lets spawn states arrive)

export type RoundMsg = {
  n: number; phase: Phase;
  /** seconds left in this phase and seconds since it started */
  left: number; age: number;
  scores: [number, number]; bombTeam: Team; carrier: string | null;
  bomb: { zone: number; x: number; z: number } | null;
  winner: Team | -1; reason: string; matchOver: boolean;
  teams: [string, Team][];
  plantWindow: number; fuse: number;
};

export type Seen = { id: string; alive: boolean };

export class Referee {
  n = 0; phase: Phase = "waiting"; scores: [number, number] = [0, 0];
  bombTeam: Team = 0; carrier: string | null = null; bomb: RoundMsg["bomb"] = null;
  winner: Team | -1 = -1; reason = ""; matchOver = false;
  teams = new Map<string, Team>(); roundPlayers = new Set<string>();
  private phaseStart = 0; private phaseEnd = 0; private liveAt = 0;
  private rnd: () => number;
  constructor(public cfg: BombConfig, rnd: () => number = Math.random) { this.rnd = rnd; }

  private assignTeams(players: Seen[]) {
    const ids = new Set(players.map((p) => p.id));
    for (const id of [...this.teams.keys()]) if (!ids.has(id)) this.teams.delete(id);
    for (const p of players) {
      if (this.teams.has(p.id)) continue;
      const c: [number, number] = [0, 0]; for (const t of this.teams.values()) c[t]++;
      this.teams.set(p.id, c[0] <= c[1] ? 0 : 1); // new players join the smaller team
    }
  }

  private setPhase(phase: Phase, now: number, seconds: number) { this.phase = phase; this.phaseStart = now; this.phaseEnd = now + seconds * 1000; }

  private startRound(now: number, players: Seen[]) {
    this.n++;
    this.bombTeam = (this.n % 2) as Team; // sides swap every round
    this.roundPlayers = new Set(players.map((p) => p.id));
    const bombers = players.filter((p) => this.teams.get(p.id) === this.bombTeam);
    this.carrier = bombers.length ? bombers[Math.floor(this.rnd() * bombers.length)]!.id : null;
    this.bomb = null; this.winner = -1; this.reason = "";
    this.setPhase("freeze", now, FREEZE_TIME);
  }

  private end(winner: Team, reason: string, now: number) {
    this.winner = winner; this.reason = reason; this.scores[winner]++;
    this.matchOver = this.scores[winner] >= ROUNDS_TO_WIN;
    this.setPhase("ended", now, this.matchOver ? MATCH_END_TIME : END_TIME);
  }

  private aliveIn(team: Team, alive: Map<string, boolean>) {
    let n = 0;
    for (const id of this.roundPlayers) if (this.teams.get(id) === team && alive.get(id)) n++;
    return n;
  }

  /** Advance the rules. Returns true when something changed that everyone should hear about now. */
  tick(now: number, players: Seen[]): boolean {
    const before = this.signature();
    this.assignTeams(players);
    const alive = new Map(players.map((p) => [p.id, p.alive]));
    const disarmTeam = (1 - this.bombTeam) as Team;

    if (this.phase === "waiting") {
      const c = [0, 0]; for (const p of players) c[this.teams.get(p.id)!]!++;
      if (c[0]! > 0 && c[1]! > 0) this.startRound(now, players);
    } else if (this.phase === "freeze") {
      if (now >= this.phaseEnd) { this.setPhase("live", now, this.cfg.plantWindow); this.liveAt = now; }
    } else if (this.phase === "live" || this.phase === "planted") {
      const settled = now - this.liveAt > GRACE * 1000;
      const bombersAlive = this.aliveIn(this.bombTeam, alive), defendersAlive = this.aliveIn(disarmTeam, alive);
      if (this.phase === "live") {
        // the bomb passes to a living teammate if its carrier dies
        if (this.carrier === null || !alive.get(this.carrier)) {
          const left = [...this.roundPlayers].filter((id) => this.teams.get(id) === this.bombTeam && alive.get(id));
          this.carrier = left.length ? left[Math.floor(this.rnd() * left.length)]! : null;
        }
        if (settled && bombersAlive === 0) this.end(disarmTeam, "Bomb team eliminated", now);
        else if (settled && defendersAlive === 0) this.end(this.bombTeam, "Disarm team eliminated", now);
        else if (now >= this.phaseEnd) this.end(disarmTeam, "The bomb was not planted in time", now);
      } else {
        // once planted the bomb team may all die: the bomb still goes off unless it is defused
        if (settled && defendersAlive === 0) this.end(this.bombTeam, "Disarm team eliminated", now);
        else if (now >= this.phaseEnd) this.end(this.bombTeam, "The bomb exploded", now);
      }
    } else if (this.phase === "ended" && now >= this.phaseEnd) {
      if (this.matchOver) { this.scores = [0, 0]; this.matchOver = false; }
      this.phase = "waiting"; // next tick starts the next round if both teams still have players
      this.winner = -1; this.reason = ""; this.bomb = null;
    }
    return this.signature() !== before;
  }

  /** The carrier finished planting in a zone. */
  planted(by: string, zone: number, x: number, z: number, now: number): boolean {
    if (this.phase !== "live" || by !== this.carrier || zone < 0 || zone >= this.cfg.zones.length) return false;
    this.bomb = { zone, x, z };
    this.setPhase("planted", now, this.cfg.fuse);
    return true;
  }

  /** A defender finished defusing. */
  defused(by: string, now: number): boolean {
    if (this.phase !== "planted" || !this.roundPlayers.has(by) || this.teams.get(by) === this.bombTeam) return false;
    this.end((1 - this.bombTeam) as Team, "The bomb was defused", now);
    return true;
  }

  private signature() {
    return [this.n, this.phase, this.carrier, this.bomb?.zone ?? -1, this.winner, this.scores.join(), this.matchOver, [...this.teams].join()].join("|");
  }

  message(now: number): RoundMsg {
    const timed = this.phase !== "waiting";
    return {
      n: this.n, phase: this.phase,
      left: timed ? Math.max(0, (this.phaseEnd - now) / 1000) : 0, age: timed ? Math.max(0, (now - this.phaseStart) / 1000) : 0,
      scores: [this.scores[0], this.scores[1]], bombTeam: this.bombTeam, carrier: this.carrier, bomb: this.bomb,
      winner: this.winner, reason: this.reason, matchOver: this.matchOver, teams: [...this.teams],
      plantWindow: this.cfg.plantWindow, fuse: this.cfg.fuse,
    };
  }
}

/** Which zone (index) a point is standing in, or -1. */
export function zoneIndexAt(cfg: BombConfig, x: number, z: number): number {
  return cfg.zones.findIndex((q) => x >= q.x && x <= q.x + q.w && z >= q.z && z <= q.z + q.d);
}

/** Check a message from the network before trusting it. */
export function cleanRound(raw: unknown): RoundMsg | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<RoundMsg>;
  const phases: Phase[] = ["waiting", "freeze", "live", "planted", "ended"];
  const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!num(r.n) || !phases.includes(r.phase as Phase) || !num(r.left) || !num(r.age) || !Array.isArray(r.scores) || !Array.isArray(r.teams)) return null;
  if (r.bombTeam !== 0 && r.bombTeam !== 1) return null;
  const teams = r.teams.filter((t): t is [string, Team] => Array.isArray(t) && typeof t[0] === "string" && (t[1] === 0 || t[1] === 1)).slice(0, 64);
  const bomb = r.bomb && num(r.bomb.zone) && num(r.bomb.x) && num(r.bomb.z) ? { zone: r.bomb.zone, x: r.bomb.x, z: r.bomb.z } : null;
  return {
    n: r.n as number, phase: r.phase as Phase, left: r.left as number, age: r.age as number,
    scores: [Number(r.scores[0]) || 0, Number(r.scores[1]) || 0], bombTeam: r.bombTeam, carrier: typeof r.carrier === "string" ? r.carrier : null, bomb,
    winner: r.winner === 0 || r.winner === 1 ? r.winner : -1, reason: typeof r.reason === "string" ? r.reason.slice(0, 80) : "", matchOver: !!r.matchOver,
    teams, plantWindow: num(r.plantWindow) ? (r.plantWindow as number) : 90, fuse: num(r.fuse) ? (r.fuse as number) : 40,
  };
}
