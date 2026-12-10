import {
  CHEATS, COLORS, MAP_H, MAP_W, PLAYER_R, WALLS, WEAPONS,
  type CheatId, type WeaponId, collide, lineOfSight, randomSpawn, rayCircle, rayWalls,
} from "./engine";
import type { DataConnection, Peer as PeerT } from "peerjs";

export type PState = {
  id: string; name: string; color: string; x: number; y: number; a: number;
  hp: number; alive: boolean; weapon: WeaponId; kills: number; deaths: number; cheats: CheatId[]; bot?: boolean;
};
type Remote = PState & { rx: number; ry: number; seen: number };
type Msg =
  | { t: "state"; s: PState }
  | { t: "shot"; x1: number; y1: number; x2: number; y2: number; c: string }
  | { t: "hit"; target: string; from: string; dmg: number; w: WeaponId }
  | { t: "kill"; killer: string; victim: string; w: WeaponId }
  | { t: "leave"; id: string };
type Bot = PState & { tx: number; ty: number; cool: number; respawn: number };

export type UiSnapshot = {
  me: PState; ammo: number; reloading: boolean; deadFor: number;
  players: PState[]; feed: { text: string; t: number }[]; peers: number; status: string;
};

const PREFIX = "ffa-cheatlobby-";

export class Game {
  peer: PeerT | null = null;
  conns: DataConnection[] = [];
  host: DataConnection | null = null;
  isHost = false;
  code = "";
  status = "Connecting...";
  me: PState;
  remotes = new Map<string, Remote>();
  bots: Bot[] = [];
  keys = new Set<string>();
  mouse = { x: 0, y: 0, down: false };
  aim = 0;
  ammo = 12;
  reloadT = 0;
  cool = 0;
  deadAt = 0;
  tracers: { x1: number; y1: number; x2: number; y2: number; c: string; t: number }[] = [];
  feed: { text: string; t: number }[] = [];
  canvas: HTMLCanvasElement | null = null;
  raf = 0;
  last = 0;
  sendT = 0;
  cam = { x: MAP_W / 2, y: MAP_H / 2 };
  onError: (e: string) => void = () => {};

  constructor(name: string) {
    const id = Math.random().toString(36).slice(2, 10);
    this.me = {
      id, name: name || "Player", color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? "#ff3b6b",
      x: 0, y: 0, a: 0, hp: 100, alive: false, weapon: "pistol", kills: 0, deaths: 0, cheats: [],
    };
  }

  async start(mode: "host" | "join", code: string, bots: number) {
    const { default: Peer } = await import("peerjs");
    this.isHost = mode === "host";
    this.code = code.toUpperCase();
    const peer = this.isHost ? new Peer(PREFIX + this.code) : new Peer();
    this.peer = peer;
    peer.on("error", (e) => {
      const msg = e.type === "unavailable-id" ? "That lobby code is taken, try another." :
        e.type === "peer-unavailable" ? "Lobby not found. Check the code." : "Connection error: " + e.type;
      this.status = msg; this.onError(msg);
    });
    peer.on("open", () => {
      if (this.isHost) {
        this.status = "Hosting";
        for (let i = 0; i < bots; i++) this.addBot(i);
      } else {
        const c = peer.connect(PREFIX + this.code, { reliable: false, serialization: "json" });
        this.host = c;
        c.on("open", () => { this.status = "Connected"; });
        c.on("data", (d) => this.handle(d as Msg, null));
        c.on("close", () => { this.status = "Host left the lobby"; this.onError("Host left the lobby"); });
      }
    });
    peer.on("connection", (c) => {
      if (!this.isHost) return;
      c.on("open", () => { this.conns.push(c); });
      c.on("data", (d) => this.handle(d as Msg, c));
      c.on("close", () => { this.conns = this.conns.filter((x) => x !== c); });
    });
  }

  addBot(i: number) {
    const names = ["xX_Bot_Xx", "AimLord", "SpinDoctor", "WallBanger", "N00bSlayer", "Hacker9000"];
    const p = randomSpawn();
    this.bots.push({
      id: "bot" + i + Math.random().toString(36).slice(2, 6), name: names[i % names.length] ?? "Bot", bot: true,
      color: COLORS[(i + 3) % COLORS.length] ?? "#fff", x: p.x, y: p.y, a: 0, hp: 100, alive: true,
      weapon: (["smg", "shotgun", "pistol", "minigun", "sniper"] as WeaponId[])[i % 5] ?? "smg",
      kills: 0, deaths: 0, cheats: i % 2 ? ["spinbot"] : [], tx: p.x, ty: p.y, cool: 1, respawn: 0,
    });
  }

  send(m: Msg) {
    if (this.isHost) for (const c of this.conns) { if (c.open) c.send(m); }
    else if (this.host?.open) this.host.send(m);
  }

  handle(m: Msg, from: DataConnection | null) {
    if (this.isHost && from) for (const c of this.conns) if (c !== from && c.open) c.send(m);
    if (m.t === "state") {
      if (m.s.id === this.me.id) return;
      const r = this.remotes.get(m.s.id);
      if (r) Object.assign(r, m.s, { seen: performance.now() });
      else this.remotes.set(m.s.id, { ...m.s, rx: m.s.x, ry: m.s.y, seen: performance.now() });
    } else if (m.t === "shot") {
      this.tracers.push({ ...m, t: performance.now() });
    } else if (m.t === "hit") {
      this.receiveHit(m.target, m.from, m.dmg, m.w);
    } else if (m.t === "kill") {
      this.onKill(m.killer, m.victim, m.w);
    } else if (m.t === "leave") this.remotes.delete(m.id);
  }

  nameOf(id: string) {
    if (id === this.me.id) return this.me.name;
    return this.bots.find((b) => b.id === id)?.name ?? this.remotes.get(id)?.name ?? "???";
  }

  onKill(killer: string, victim: string, w: WeaponId) {
    if (killer === this.me.id) this.me.kills++;
    const b = this.bots.find((x) => x.id === killer); if (b) b.kills++;
    this.feed.push({ text: `${this.nameOf(killer)} [${WEAPONS[w].name}] ${this.nameOf(victim)}`, t: performance.now() });
    if (this.feed.length > 6) this.feed.shift();
  }

  receiveHit(target: string, from: string, dmg: number, w: WeaponId) {
    if (target === this.me.id) {
      if (!this.me.alive || this.me.cheats.includes("godmode")) return;
      this.me.hp -= dmg;
      if (this.me.hp <= 0) this.die(this.me, from, w);
      return;
    }
    const b = this.bots.find((x) => x.id === target);
    if (b && b.alive) { b.hp -= dmg; if (b.hp <= 0) { this.die(b, from, w); b.respawn = 3; } }
  }

  die(p: PState, killer: string, w: WeaponId) {
    p.hp = 0; p.alive = false; p.deaths++;
    if (p === this.me) this.deadAt = performance.now();
    const m: Msg = { t: "kill", killer, victim: p.id, w };
    this.send(m); this.onKill(killer, p.id, w);
    this.send({ t: "state", s: this.pub(p) });
  }

  hit(target: string, dmg: number, w: WeaponId, shooter: string) {
    if (target === this.me.id || this.bots.some((b) => b.id === target)) this.receiveHit(target, shooter, dmg, w);
    else this.send({ t: "hit", target, from: shooter, dmg, w });
  }

  spawn(weapon: WeaponId, cheats: CheatId[]) {
    const p = randomSpawn();
    Object.assign(this.me, { x: p.x, y: p.y, hp: 100, alive: true, weapon, cheats });
    this.ammo = WEAPONS[weapon].mag; this.reloadT = 0; this.cool = 0.3;
  }

  has(c: CheatId) { return this.me.cheats.includes(c); }

  targets(): PState[] {
    const out: PState[] = [];
    for (const r of this.remotes.values()) if (r.alive) out.push({ ...r, x: r.rx, y: r.ry });
    for (const b of this.bots) if (b.alive) out.push(b);
    return out;
  }

  fire(shooter: PState, aim: number, spreadMul: number, ignoreWalls: boolean) {
    const W = WEAPONS[shooter.weapon];
    const pierce = ignoreWalls || W.id === "railgun";
    const all: PState[] = [...this.targets()];
    if (this.me.alive) all.push(this.me);
    for (let i = 0; i < W.pellets; i++) {
      const a = aim + (Math.random() - 0.5) * W.spread * 2 * spreadMul;
      const dx = Math.cos(a), dy = Math.sin(a);
      const sx = shooter.x + dx * (PLAYER_R + 2), sy = shooter.y + dy * (PLAYER_R + 2);
      const wallT = pierce ? W.range : rayWalls(sx, sy, dx, dy, W.range);
      let best = wallT; let victim: PState | null = null;
      for (const t of all) {
        if (t.id === shooter.id) continue;
        const d = rayCircle(sx, sy, dx, dy, t.x, t.y, PLAYER_R);
        if (d < best) { best = d; victim = t; }
      }
      const tr = { x1: sx, y1: sy, x2: sx + dx * best, y2: sy + dy * best, c: shooter.color };
      this.tracers.push({ ...tr, t: performance.now() });
      this.send({ t: "shot", ...tr });
      if (victim) this.hit(victim.id, W.dmg, W.id, shooter.id);
    }
  }

  pub(p: PState): PState {
    const { id, name, color, x, y, a, hp, alive, weapon, kills, deaths, cheats } = p;
    return { id, name, color, x, y, a, hp, alive, weapon, kills, deaths, cheats, ...(p.bot ? { bot: true } : {}) };
  }

  update(dt: number, now: number) {
    const me = this.me; const W = WEAPONS[me.weapon];
    // remotes
    for (const [id, r] of this.remotes) {
      r.rx += (r.x - r.rx) * Math.min(1, dt * 15); r.ry += (r.y - r.ry) * Math.min(1, dt * 15);
      if (now - r.seen > 4000) this.remotes.delete(id);
    }
    if (me.alive) {
      let mx = 0, my = 0;
      if (this.keys.has("w")) my--; if (this.keys.has("s")) my++;
      if (this.keys.has("a")) mx--; if (this.keys.has("d")) mx++;
      const len = Math.hypot(mx, my) || 1;
      const sp = 260 * W.speed * (this.has("speedhack") ? 2 : 1);
      let nx = me.x + (mx / len) * sp * dt, ny = me.y + (my / len) * sp * dt;
      if (!this.has("noclip")) { const c = collide(nx, ny, PLAYER_R); nx = c.x; ny = c.y; }
      else { nx = Math.max(PLAYER_R, Math.min(MAP_W - PLAYER_R, nx)); ny = Math.max(PLAYER_R, Math.min(MAP_H - PLAYER_R, ny)); }
      me.x = nx; me.y = ny;
      const wx = this.mouse.x + this.cam.x - (this.canvas?.width ?? 0) / 2;
      const wy = this.mouse.y + this.cam.y - (this.canvas?.height ?? 0) / 2;
      this.aim = Math.atan2(wy - me.y, wx - me.x);
      const magic = this.has("magicbullets") || W.id === "railgun";
      if (this.has("aimbot")) {
        let best: PState | null = null, bd = Infinity;
        for (const t of this.targets()) {
          const d = Math.hypot(t.x - me.x, t.y - me.y);
          if (d < bd && d < W.range && (magic || lineOfSight(me.x, me.y, t.x, t.y))) { bd = d; best = t; }
        }
        if (best) this.aim = Math.atan2(best.y - me.y, best.x - me.x);
      }
      let trig = false;
      if (this.has("triggerbot")) {
        const dx = Math.cos(this.aim), dy = Math.sin(this.aim);
        const wallT = magic ? W.range : rayWalls(me.x, me.y, dx, dy, W.range);
        trig = this.targets().some((t) => rayCircle(me.x, me.y, dx, dy, t.x, t.y, PLAYER_R + 4) < wallT);
      }
      me.a = this.has("spinbot") ? now / 25 : this.aim;
      this.cool -= dt;
      if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.ammo = W.mag; }
      if (this.keys.has("r") && this.reloadT <= 0 && this.ammo < W.mag && !this.has("infammo")) this.reloadT = W.reload;
      if ((this.mouse.down || trig) && this.cool <= 0 && this.reloadT <= 0 && this.ammo > 0) {
        this.cool = 1 / (W.rate * (this.has("rapidfire") ? 3 : 1));
        this.fire(me, this.aim, this.has("nospread") ? 0 : 1, this.has("magicbullets"));
        if (!this.has("infammo")) { this.ammo--; if (this.ammo <= 0) this.reloadT = W.reload; }
      }
      this.cam.x = me.x; this.cam.y = me.y;
    }
    // bots (host only)
    for (const b of this.bots) {
      if (!b.alive) {
        b.respawn -= dt;
        if (b.respawn <= 0) { const p = randomSpawn(); Object.assign(b, { x: p.x, y: p.y, hp: 100, alive: true, tx: p.x, ty: p.y }); }
        continue;
      }
      const BW = WEAPONS[b.weapon];
      const all = this.targets().filter((t) => t.id !== b.id);
      if (this.me.alive) all.push(this.me);
      let tgt: PState | null = null, bd = Infinity;
      for (const t of all) {
        const d = Math.hypot(t.x - b.x, t.y - b.y);
        if (d < bd && d < Math.min(BW.range, 800) && lineOfSight(b.x, b.y, t.x, t.y)) { bd = d; tgt = t; }
      }
      if (Math.hypot(b.tx - b.x, b.ty - b.y) < 20) { const p = randomSpawn(); b.tx = p.x; b.ty = p.y; }
      const ang = Math.atan2(b.ty - b.y, b.tx - b.x);
      const before = { x: b.x, y: b.y };
      const c = collide(b.x + Math.cos(ang) * 180 * BW.speed * dt, b.y + Math.sin(ang) * 180 * BW.speed * dt, PLAYER_R);
      b.x = c.x; b.y = c.y;
      if (Math.hypot(b.x - before.x, b.y - before.y) < 0.5) { const p = randomSpawn(); b.tx = p.x; b.ty = p.y; }
      b.cool -= dt;
      let aim = ang;
      if (tgt) {
        aim = Math.atan2(tgt.y - b.y, tgt.x - b.x) + (Math.random() - 0.5) * 0.25;
        if (b.cool <= 0) { b.cool = 1 / BW.rate + 0.15; this.fire(b, aim, 1, false); }
      }
      b.a = b.cheats.includes("spinbot") ? now / 25 : aim;
    }
    this.tracers = this.tracers.filter((t) => now - t.t < 120);
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 0.05;
      this.send({ t: "state", s: this.pub(me) });
      for (const b of this.bots) this.send({ t: "state", s: this.pub(b) });
    }
  }

  draw(now: number) {
    const cv = this.canvas; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const me = this.me;
    const ox = cv.width / 2 - this.cam.x, oy = cv.height / 2 - this.cam.y;
    ctx.fillStyle = "#07090d"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.save(); ctx.translate(ox, oy);
    ctx.fillStyle = "#0e131b"; ctx.fillRect(0, 0, MAP_W, MAP_H);
    ctx.strokeStyle = "rgba(80,255,180,0.05)"; ctx.lineWidth = 1;
    for (let x = 0; x <= MAP_W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, MAP_H); ctx.stroke(); }
    for (let y = 0; y <= MAP_H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(MAP_W, y); ctx.stroke(); }
    ctx.fillStyle = "#1e2836"; ctx.strokeStyle = "#3bffb4"; ctx.lineWidth = 2;
    for (const w of WALLS) { ctx.fillRect(w.x, w.y, w.w, w.h); ctx.globalAlpha = 0.35; ctx.strokeRect(w.x, w.y, w.w, w.h); ctx.globalAlpha = 1; }
    for (const t of this.tracers) {
      ctx.globalAlpha = 1 - (now - t.t) / 120; ctx.strokeStyle = t.c; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(t.x1, t.y1); ctx.lineTo(t.x2, t.y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const wh = this.has("wallhack"), esp = this.has("esp");
    for (const t of this.targets()) {
      const vis = !me.alive || lineOfSight(me.x, me.y, t.x, t.y);
      if (!vis && !wh) continue;
      if (esp && me.alive) {
        ctx.strokeStyle = "rgba(255,230,51,0.45)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(t.x, t.y); ctx.stroke();
      }
      ctx.globalAlpha = vis ? 1 : 0.55;
      this.drawPlayer(ctx, t, !vis);
      ctx.globalAlpha = 1;
      if (esp) {
        ctx.strokeStyle = "#ffe633"; ctx.lineWidth = 1.5; ctx.strokeRect(t.x - 24, t.y - 24, 48, 48);
        ctx.fillStyle = "#000"; ctx.fillRect(t.x - 24, t.y + 28, 48, 5);
        ctx.fillStyle = t.hp > 50 ? "#a6ff3b" : t.hp > 25 ? "#ffb020" : "#ff3b6b"; ctx.fillRect(t.x - 24, t.y + 28, 48 * Math.max(0, t.hp) / 100, 5);
        ctx.fillStyle = "#ffe633"; ctx.font = "11px monospace"; ctx.textAlign = "center";
        ctx.fillText(`${WEAPONS[t.weapon].name} ${Math.round(Math.hypot(t.x - me.x, t.y - me.y) / 10)}m`, t.x, t.y + 46);
      }
      ctx.fillStyle = "#fff"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(t.name, t.x, t.y - 28);
    }
    if (me.alive) {
      this.drawPlayer(ctx, me, false);
      const W = WEAPONS[me.weapon];
      ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.setLineDash([6, 8]);
      ctx.beginPath(); ctx.moveTo(me.x, me.y); ctx.lineTo(me.x + Math.cos(this.aim) * Math.min(W.range, 500), me.y + Math.sin(this.aim) * Math.min(W.range, 500)); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    if (me.alive) {
      // crosshair
      ctx.strokeStyle = "#3bffb4"; ctx.lineWidth = 2;
      const { x, y } = this.mouse;
      ctx.beginPath(); ctx.moveTo(x - 10, y); ctx.lineTo(x - 4, y); ctx.moveTo(x + 4, y); ctx.lineTo(x + 10, y);
      ctx.moveTo(x, y - 10); ctx.lineTo(x, y - 4); ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 10); ctx.stroke();
    }
    // minimap
    const mw = 220, mh = (mw * MAP_H) / MAP_W, mx = cv.width - mw - 16, my = cv.height - mh - 16, s = mw / MAP_W;
    ctx.fillStyle = "rgba(7,9,13,0.85)"; ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = "rgba(59,255,180,0.5)"; ctx.strokeRect(mx, my, mw, mh);
    ctx.fillStyle = "#2a3646"; for (const w of WALLS) ctx.fillRect(mx + w.x * s, my + w.y * s, Math.max(1, w.w * s), Math.max(1, w.h * s));
    if (this.has("radar")) for (const t of this.targets()) { ctx.fillStyle = t.color; ctx.beginPath(); ctx.arc(mx + t.x * s, my + t.y * s, 3, 0, 7); ctx.fill(); }
    if (me.alive) { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(mx + me.x * s, my + me.y * s, 3.5, 0, 7); ctx.fill(); }
  }

  drawPlayer(ctx: CanvasRenderingContext2D, p: PState, ghost: boolean) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
    ctx.fillStyle = "#cfd6e0"; ctx.fillRect(PLAYER_R - 4, -4, p.weapon === "sniper" || p.weapon === "railgun" ? 26 : 16, 8);
    ctx.beginPath(); ctx.arc(0, 0, PLAYER_R, 0, Math.PI * 2);
    ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = ghost ? 0 : 14; ctx.fill();
    ctx.shadowBlur = 0; ctx.lineWidth = 3; ctx.strokeStyle = ghost ? "#ff3b6b" : "#07090d"; ctx.stroke();
    ctx.restore();
  }

  loop = (t: number) => {
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000); this.last = t;
    this.update(dt, t); this.draw(t);
    this.raf = requestAnimationFrame(this.loop);
  };

  run(cv: HTMLCanvasElement) { this.canvas = cv; this.raf = requestAnimationFrame(this.loop); }

  snapshot(): UiSnapshot {
    const players = [this.pub(this.me), ...this.bots.map((b) => this.pub(b)), ...[...this.remotes.values()].map((r) => this.pub(r))];
    const ids = new Set<string>();
    return {
      me: this.pub(this.me), ammo: this.ammo, reloading: this.reloadT > 0,
      deadFor: this.me.alive ? 0 : (performance.now() - this.deadAt) / 1000,
      players: players.filter((p) => (ids.has(p.id) ? false : (ids.add(p.id), true))).sort((a, b) => b.kills - a.kills),
      feed: this.feed.filter((f) => performance.now() - f.t < 6000),
      peers: this.isHost ? this.conns.length : this.remotes.size, status: this.status,
    };
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.send({ t: "leave", id: this.me.id });
    this.peer?.destroy();
  }
}

export { CHEATS };
