import * as THREE from "three";
import {
  BOXES, CHEATS, COLORS, EYE, FLOORS, GRAVITY, JUMP_V, MAP_D, MAP_W, PH, PR, RUN_SPEED,
  type CheatId, type V3, type WeaponId, type WeaponSlot, type Loadout,
  applyMap, collide, computeSpread, damageAt, floorAt, getWeapon, lineOfSight, randomSpawn, rayPlayer, rayWorld, spinbotYaw, weaponSpeed,
} from "./engine";
import { DEFAULT_LOADOUT, SLOTS, validLoadout } from "./weapons";
import { type MapDef, cleanMap, compileMap, sameMap } from "./maps";
import type { DataConnection, Peer as PeerT } from "peerjs";

export type PState = {
  id: string; name: string; color: string; x: number; y: number; z: number; yaw: number; pitch: number;
  hp: number; alive: boolean; weapon: WeaponId; kills: number; deaths: number; cheats: CheatId[]; bot?: boolean;
};
type Remote = PState & { rx: number; ry: number; rz: number; seen: number };
type Msg =
  | { t: "state"; s: PState }
  | { t: "shot"; a: V3; b: V3; c: string }
  | { t: "hit"; target: string; from: string; dmg: number; w: WeaponId }
  | { t: "kill"; killer: string; victim: string; w: WeaponId; wn?: string; head: boolean }
  | { t: "hello" }
  | { t: "map"; m: MapDef | null }
  | { t: "leave"; id: string };
type Bot = PState & { tx: number; tz: number; cool: number; respawn: number };
type Avatar = { g: THREE.Group; mats: THREE.MeshStandardMaterial[] };

export type UiSnapshot = {
  me: PState; ammo: number; reloading: boolean; deadFor: number;
  players: PState[]; feed: { text: string; t: number }[]; peers: number; status: string; locked: boolean;
  loadout: Loadout; slot: WeaponSlot;
};

const PREFIX = "ffa-cheatlobby-";
const BASE_FOV = 80;

export class Game {
  peer: PeerT | null = null;
  conns: DataConnection[] = [];
  host: DataConnection | null = null;
  isHost = false;
  code = "";
  status = "Connecting...";
  me: PState;
  vel = { x: 0, y: 0, z: 0 };
  grounded = true;
  aimYaw = 0; aimPitch = 0;
  remotes = new Map<string, Remote>();
  bots: Bot[] = [];
  keys = new Set<string>();
  fireDown = false; fireQueued = false; jumpQueued = false; adsDown = false;
  ads = 0; bloom = 0; spread = 0;
  slot: WeaponSlot = "secondary"; loadout: Loadout = { ...DEFAULT_LOADOUT };
  ammoBy: Record<WeaponSlot, number> = { primary: 0, secondary: 0, knife: 0 }; burstLeft = 0;
  mapDef: MapDef | null = null; gotMap = false; helloTimer: ReturnType<typeof setInterval> | null = null;
  ammo = 12; reloadT = 0; cool = 0; deadAt = 0; hitT = 0; hurtT = 0; headHit = false; flashT = 0;
  feed: { text: string; t: number }[] = [];
  raf = 0; last = 0; sendT = 0;
  onError: (e: string) => void = () => {};
  // three
  el: HTMLElement | null = null;
  renderer: THREE.WebGLRenderer | null = null;
  overlay: HTMLCanvasElement | null = null;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 400);
  avatars = new Map<string, Avatar>();
  tracers: { line: THREE.Line; t: number }[] = [];
  view = new THREE.Group();
  viewWeapon: WeaponId | null = null;
  flash: THREE.Mesh;
  mapGroup = new THREE.Group();
  laser: THREE.Mesh;

  constructor(name: string) {
    const id = Math.random().toString(36).slice(2, 10);
    this.me = {
      id, name: name || "Player", color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? "#ff3b6b",
      x: MAP_W / 2, y: 0, z: 4, yaw: 0, pitch: 0, hp: 100, alive: false, weapon: "pistol", kills: 0, deaths: 0, cheats: [],
    };
    this.camera.rotation.order = "YXZ";
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    this.laser = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2020 }));
    this.laser.visible = false;
    this.buildWorld();
  }

  buildWorld() {
    const s = this.scene;
    s.background = new THREE.Color(0xa9c4d6);
    s.fog = new THREE.Fog(0xa9c4d6, 30, 110);
    s.add(new THREE.HemisphereLight(0xdfeeff, 0x4a3f33, 1.4));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2); sun.position.set(20, 40, 10); s.add(sun);
    s.add(this.mapGroup, this.laser);
    this.buildMap();
    this.camera.add(this.view); s.add(this.camera);
  }

  /** (Re)build the floor and walls of the active map. */
  buildMap() {
    const g = this.mapGroup;
    for (const o of [...g.children]) {
      g.remove(o);
      o.traverse((c) => { const m = c as THREE.Mesh; m.geometry?.dispose(); const mat = m.material; if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose()); });
    }
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x9b917f, roughness: 1 });
    if (!FLOORS) {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(MAP_W + 2, MAP_D + 2), floorMat);
      ground.rotation.x = -Math.PI / 2; ground.position.set(MAP_W / 2, 0, MAP_D / 2); g.add(ground);
      const grid = new THREE.GridHelper(Math.max(MAP_W, MAP_D), Math.max(MAP_W, MAP_D) / 2, 0x7d7465, 0x8a8170);
      grid.position.set(MAP_W / 2, 0.01, MAP_D / 2); g.add(grid);
    } else {
      for (const f of FLOORS) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(f.w, f.d), floorMat);
        m.rotation.x = -Math.PI / 2; m.position.set(f.x + f.w / 2, 0, f.z + f.d / 2); g.add(m);
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(f.w, f.d)), new THREE.LineBasicMaterial({ color: 0x8a8170 }));
        e.rotation.x = -Math.PI / 2; e.position.set(f.x + f.w / 2, 0.01, f.z + f.d / 2); g.add(e);
      }
    }
    for (const b of BOXES) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), new THREE.MeshStandardMaterial({ color: b.c, roughness: 0.9 }));
      m.position.set(b.x + b.w / 2, b.h / 2, b.z + b.d / 2); g.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color: 0x2b2f35 }));
      e.position.copy(m.position); g.add(e);
    }
  }

  /** Play on a map (null = classic arena). Joiners get this from the host. */
  setMap(def: MapDef | null) {
    if (this.gotMap && sameMap(def, this.mapDef)) return;
    this.mapDef = def; this.gotMap = true;
    applyMap(def ? compileMap(def) : null);
    this.buildMap();
    // anyone already standing somewhere may now be inside a wall
    if (this.me.alive) { const p = randomSpawn(); this.me.x = p.x; this.me.z = p.z; this.me.y = 0; }
    for (const b of this.bots) { const p = randomSpawn(); b.x = p.x; b.z = p.z; b.tx = p.x; b.tz = p.z; }
  }

  buildViewmodel(wid: WeaponId) {
    this.view.clear();
    const W = getWeapon(wid);
    const metal = new THREE.MeshStandardMaterial({ color: 0x2c2f33, metalness: 0.6, roughness: 0.4 });
    const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(this.me.color), roughness: 0.6 });
    if (W.melee) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.05, W.len), new THREE.MeshStandardMaterial({ color: 0xcfd6dd, metalness: 0.8, roughness: 0.25 }));
      blade.position.set(0, 0, -W.len / 2 - 0.05);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.04, 0.13), accent); handle.position.set(0, -0.005, 0.02);
      this.view.add(blade, handle);
      this.viewWeapon = wid;
      return;
    }
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, W.len), metal); body.position.z = -W.len / 2;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.06), accent); grip.position.set(0, -0.09, -0.04); grip.rotation.x = 0.3;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 8), metal); barrel.rotation.x = Math.PI / 2; barrel.position.z = -W.len - 0.08;
    this.view.add(body, grip, barrel);
    if (W.aim === "scope") {
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.25, 12), metal); scope.rotation.x = Math.PI / 2; scope.position.set(0, 0.08, -0.3);
      this.view.add(scope);
    }
    this.flash.position.set(0, 0, -W.len - 0.2); this.flash.visible = false; this.view.add(this.flash);
    this.viewWeapon = wid;
  }

  makeAvatar(p: PState): Avatar {
    const g = new THREE.Group();
    const col = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.color), roughness: 0.6 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 0.8, 4, 12), col); body.position.y = 0.75;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), skin); head.position.y = 1.58;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.1), dark); visor.position.set(0, 1.6, -0.18);
    const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.6), dark); gun.position.set(0.25, 1.2, -0.35);
    g.add(body, head, visor, gun); this.scene.add(g);
    return { g, mats: [col, skin, dark] };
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
        c.on("open", () => {
          this.status = "Connected";
          // ask for the host's map until it arrives (the data channel is unreliable)
          this.helloTimer = setInterval(() => { if (this.gotMap) { this.stopHello(); return; } if (c.open) c.send({ t: "hello" }); }, 700);
          c.send({ t: "hello" });
        });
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
      color: COLORS[(i + 3) % COLORS.length] ?? "#fff", x: p.x, y: 0, z: p.z, yaw: 0, pitch: 0, hp: 100, alive: true,
      weapon: (["smg", "shotgun", "pistol", "minigun", "sniper"] as WeaponId[])[i % 5] ?? "smg",
      kills: 0, deaths: 0, cheats: i % 2 ? ["spinbot"] : [], tx: p.x, tz: p.z, cool: 1, respawn: 0,
    });
  }

  send(m: Msg) {
    if (this.isHost) for (const c of this.conns) { if (c.open) c.send(m); }
    else if (this.host?.open) this.host.send(m);
  }

  handle(m: Msg, from: DataConnection | null) {
    if (m.t === "hello") { if (this.isHost && from?.open) from.send({ t: "map", m: this.mapDef }); return; }
    if (m.t === "map") { if (!this.isHost) { const def = m.m === null ? null : cleanMap(m.m); if (m.m === null || def) { this.setMap(def); this.stopHello(); } } return; }
    if (this.isHost && from) for (const c of this.conns) if (c !== from && c.open) c.send(m);
    if (m.t === "state") {
      if (m.s.id === this.me.id) return;
      const r = this.remotes.get(m.s.id);
      if (r) Object.assign(r, m.s, { seen: performance.now() });
      else this.remotes.set(m.s.id, { ...m.s, rx: m.s.x, ry: m.s.y, rz: m.s.z, seen: performance.now() });
    } else if (m.t === "shot") this.addTracer(m.a, m.b, m.c);
    else if (m.t === "hit") this.receiveHit(m.target, m.from, m.dmg, m.w, false);
    else if (m.t === "kill") this.onKill(m.killer, m.victim, m.w, m.head, m.wn);
    else if (m.t === "leave") this.remotes.delete(m.id);
  }

  nameOf(id: string) {
    if (id === this.me.id) return this.me.name;
    return this.bots.find((b) => b.id === id)?.name ?? this.remotes.get(id)?.name ?? "???";
  }

  stopHello() { if (this.helloTimer) { clearInterval(this.helloTimer); this.helloTimer = null; } }

  onKill(killer: string, victim: string, w: WeaponId, head: boolean, wn?: string) {
    if (killer === this.me.id) this.me.kills++;
    const b = this.bots.find((x) => x.id === killer); if (b) b.kills++;
    this.feed.push({ text: `${this.nameOf(killer)} [${wn ?? getWeapon(w).name}${head ? " ✛HS" : ""}] ${this.nameOf(victim)}`, t: performance.now() });
    if (this.feed.length > 6) this.feed.shift();
  }

  receiveHit(target: string, from: string, dmg: number, w: WeaponId, head: boolean) {
    if (target === this.me.id) {
      if (!this.me.alive || this.me.cheats.includes("godmode")) return;
      this.me.hp -= dmg; this.hurtT = performance.now();
      if (this.me.hp <= 0) this.die(this.me, from, w, head || dmg >= 50);
      return;
    }
    const b = this.bots.find((x) => x.id === target);
    if (b && b.alive) { b.hp -= dmg; if (b.hp <= 0) { this.die(b, from, w, head); b.respawn = 3; } }
  }

  die(p: PState, killer: string, w: WeaponId, head: boolean) {
    p.hp = 0; p.alive = false; p.deaths++;
    if (p === this.me) { this.burstLeft = 0; this.fireQueued = false; this.jumpQueued = false; this.deadAt = performance.now(); this.fireDown = false; this.adsDown = false; if (document.pointerLockElement) void document.exitPointerLock(); }
    this.send({ t: "kill", killer, victim: p.id, w, wn: getWeapon(w).name, head }); this.onKill(killer, p.id, w, head);
    this.send({ t: "state", s: this.pub(p) });
  }

  hit(target: string, dmg: number, w: WeaponId, shooter: string, head: boolean) {
    if (shooter === this.me.id) { this.hitT = performance.now(); this.headHit = head; }
    if (target === this.me.id || this.bots.some((b) => b.id === target)) this.receiveHit(target, shooter, dmg, w, head);
    else this.send({ t: "hit", target, from: shooter, dmg, w });
  }

  /** Spawn with a full loadout, or with one weapon id (it goes in its own slot and starts in hand). */
  spawn(sel: WeaponId | Partial<Loadout>, cheats: CheatId[]) {
    const p = randomSpawn();
    if (typeof sel === "string") {
      const slot = getWeapon(sel).slot;
      this.loadout = validLoadout({ ...this.loadout, ...(slot === "knife" ? {} : { [slot]: sel }) });
      this.slot = slot;
    } else { this.loadout = validLoadout(sel); this.slot = "primary"; }
    for (const sl of SLOTS) this.ammoBy[sl] = getWeapon(this.loadout[sl]).mag;
    const weapon = this.loadout[this.slot];
    Object.assign(this.me, { x: p.x, y: 0, z: p.z, hp: 100, alive: true, weapon, cheats });
    this.vel = { x: 0, y: 0, z: 0 }; this.bloom = 0; this.ads = 0; this.burstLeft = 0; this.fireQueued = false; this.jumpQueued = false;
    this.aimYaw = Math.atan2(p.x - MAP_W / 2, p.z - MAP_D / 2); this.aimPitch = 0;
    this.ammo = this.ammoBy[this.slot]; this.reloadT = 0; this.cool = 0.3;
    this.buildViewmodel(weapon);
    this.el?.requestPointerLock();
  }

  /** Take out the weapon in slot 1 (primary), 2 (secondary) or 3 (knife). */
  switchSlot(n: number) {
    const slot = SLOTS[n - 1];
    if (!slot || !this.me.alive || slot === this.slot) return;
    this.ammoBy[this.slot] = this.ammo;
    this.slot = slot; this.ammo = this.ammoBy[slot];
    const id = this.loadout[slot];
    this.me.weapon = id; this.reloadT = 0; this.burstLeft = 0; this.fireQueued = false; this.ads = 0;
    this.cool = 0.35; // draw time
    this.bloom = 0;
    this.buildViewmodel(id);
  }

  /** Mouse button 1 went down or up. Single and burst weapons need a fresh click for every trigger pull. */
  setFire(down: boolean) { this.fireDown = down; if (down) this.fireQueued = true; }

  /** Space was pressed (not held): jump now, or in mid-air with the Infinite jumps cheat. */
  pressJump() { this.jumpQueued = true; }

  has(c: CheatId) { return this.me.cheats.includes(c); }

  look(dx: number, dy: number) {
    if (!this.me.alive || document.pointerLockElement !== this.el) return;
    const sens = 0.0022 * (1 - this.ads * (1 - 1 / getWeapon(this.me.weapon).zoom));
    this.aimYaw -= dx * sens;
    this.aimPitch = Math.max(-1.5, Math.min(1.5, this.aimPitch - dy * sens));
  }

  targets(): PState[] {
    const out: PState[] = [];
    for (const r of this.remotes.values()) if (r.alive) out.push({ ...r, x: r.rx, y: r.ry, z: r.rz });
    for (const b of this.bots) if (b.alive) out.push(b);
    return out;
  }

  eye(p: PState): V3 { return { x: p.x, y: p.y + EYE, z: p.z }; }

  /** Fire one trigger pull along (yaw, pitch) with a spread cone half-angle. */
  fire(shooter: PState, yaw: number, pitch: number, spread: number, ignoreWalls: boolean) {
    const W = getWeapon(shooter.weapon);
    const pierce = ignoreWalls || W.id === "railgun";
    const all: PState[] = this.targets();
    if (this.me.alive) all.push(this.me);
    const o = this.eye(shooter);
    for (let i = 0; i < W.pellets; i++) {
      const r = spread * Math.sqrt(Math.random()), th = Math.random() * Math.PI * 2;
      const py = pitch + Math.sin(th) * r, yw = yaw + Math.cos(th) * r / Math.max(0.2, Math.cos(pitch));
      const d = { x: -Math.sin(yw) * Math.cos(py), y: Math.sin(py), z: -Math.cos(yw) * Math.cos(py) };
      const wallT = pierce ? W.range : rayWorld(o, d, W.range);
      let best = wallT, victim: PState | null = null, head = false;
      for (const t of all) {
        if (t.id === shooter.id) continue;
        const h = rayPlayer(o, d, t);
        if (h.t < best) { best = h.t; victim = t; head = h.head; }
      }
      if (!W.melee) {
        const start = shooter === this.me ? this.muzzleWorld() : { x: o.x, y: o.y - 0.35, z: o.z };
        const end = { x: o.x + d.x * best, y: o.y + d.y * best, z: o.z + d.z * best };
        this.addTracer(start, end, shooter.color);
        this.send({ t: "shot", a: start, b: end, c: shooter.color });
      }
      if (victim) this.hit(victim.id, damageAt(W, best, head), W.id, shooter.id, head);
    }
  }

  muzzleWorld(): V3 {
    const v = new THREE.Vector3(); this.flash.getWorldPosition(v);
    return { x: v.x, y: v.y, z: v.z };
  }

  addTracer(a: V3, b: V3, c: string) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z)]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(c), transparent: true }));
    this.scene.add(line); this.tracers.push({ line, t: performance.now() });
  }

  pub(p: PState): PState {
    const { id, name, color, x, y, z, yaw, pitch, hp, alive, weapon, kills, deaths, cheats } = p;
    return { id, name, color, x, y, z, yaw, pitch, hp, alive, weapon, kills, deaths, cheats, ...(p.bot ? { bot: true } : {}) };
  }

  update(dt: number, now: number) {
    const me = this.me; const W = getWeapon(me.weapon);
    for (const [id, r] of this.remotes) {
      const k = Math.min(1, dt * 15);
      r.rx += (r.x - r.rx) * k; r.ry += (r.y - r.ry) * k; r.rz += (r.z - r.rz) * k;
      if (now - r.seen > 4000) this.remotes.delete(id);
    }
    if (me.alive) {
      // aim-down-sights blend
      this.ads += ((this.adsDown ? 1 : 0) - this.ads) * Math.min(1, dt * 14);
      // movement relative to look direction
      let f = 0, s = 0;
      if (this.keys.has("w")) f++; if (this.keys.has("s")) f--;
      if (this.keys.has("d")) s++; if (this.keys.has("a")) s--;
      const len = Math.hypot(f, s) || 1;
      const sp = RUN_SPEED * weaponSpeed(W) * (this.has("speedhack") ? 2 : 1) * (1 - this.ads * 0.45);
      const sy = Math.sin(this.aimYaw), cy = Math.cos(this.aimYaw);
      const wx = ((-sy * f + cy * s) / len) * sp, wz = ((-cy * f - sy * s) / len) * sp;
      const accel = this.grounded ? 14 : 2.5;
      this.vel.x += (wx - this.vel.x) * Math.min(1, accel * dt);
      this.vel.z += (wz - this.vel.z) * Math.min(1, accel * dt);
      const wantJump = this.jumpQueued || (this.keys.has(" ") && this.grounded); // holding Space on the ground keeps bunny-hopping
      this.jumpQueued = false;
      if (wantJump && (this.grounded || this.has("airjump"))) { this.vel.y = JUMP_V * (this.has("bhop") ? 1.45 : 1); this.grounded = false; }
      this.vel.y -= GRAVITY * dt;
      let nx = me.x + this.vel.x * dt, nz = me.z + this.vel.z * dt;
      if (!this.has("noclip")) { const c = collide(nx, nz, me.y); nx = c.x; nz = c.z; }
      else { nx = Math.max(PR, Math.min(MAP_W - PR, nx)); nz = Math.max(PR, Math.min(MAP_D - PR, nz)); }
      me.x = nx; me.z = nz;
      me.y += this.vel.y * dt;
      const fl = this.has("noclip") ? 0 : floorAt(me.x, me.z, me.y);
      if (me.y <= fl) { me.y = fl; this.vel.y = 0; this.grounded = true; } else this.grounded = false;

      // Spinbot rotates bullets and the avatar only; camera and WASD keep using the player's own aim.
      const magic = this.has("magicbullets") || W.id === "railgun";
      const eye = this.eye(me);
      if (this.has("aimbot")) {
        let best: PState | null = null, bd = Infinity;
        for (const t of this.targets()) {
          const head = { x: t.x, y: t.y + 1.58, z: t.z };
          const d = Math.hypot(head.x - eye.x, head.y - eye.y, head.z - eye.z);
          if (d < bd && d < W.range && (magic || lineOfSight(eye, head))) { bd = d; best = t; }
        }
        if (best) {
          const dx = best.x - eye.x, dy = best.y + 1.58 - eye.y, dz = best.z - eye.z;
          this.aimYaw = Math.atan2(-dx, -dz); this.aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
        }
      }
      const shotYaw = this.has("spinbot") ? spinbotYaw(now) : this.aimYaw;
      const shotPitch = this.aimPitch;
      const fwd = { x: -Math.sin(shotYaw) * Math.cos(shotPitch), y: Math.sin(shotPitch), z: -Math.cos(shotYaw) * Math.cos(shotPitch) };
      let trig = false;
      if (this.has("triggerbot")) {
        const wallT = magic ? W.range : rayWorld(eye, fwd, W.range);
        trig = this.targets().some((t) => rayPlayer(eye, fwd, t).t < wallT);
      }

      // spread: bloom from consecutive shots recovers over time; moving and jumping add on top
      this.bloom = Math.max(0, this.bloom - W.recover * dt);
      const hs = Math.hypot(this.vel.x, this.vel.z) / (RUN_SPEED * weaponSpeed(W) || 1);
      this.spread = this.has("nospread") ? 0 : computeSpread(W, { bloom: this.bloom, speedFrac: hs, airborne: !this.grounded, ads: this.ads });

      this.cool -= dt;
      if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.ammo = W.mag; }
      if (this.keys.has("r") && !W.melee && this.reloadT <= 0 && this.ammo < W.mag && !this.has("infammo")) { this.reloadT = W.reload; this.burstLeft = 0; }
      const canShoot = this.reloadT <= 0 && (W.melee || this.ammo > 0);
      const auto = W.fireMode === "auto";
      const pull = auto ? this.fireDown : this.fireQueued;
      let shoot = false;
      if (this.cool <= 0 && canShoot) {
        if (this.burstLeft > 0) shoot = true; // a started burst finishes by itself
        else if (pull || trig) { shoot = true; if (W.fireMode === "burst") this.burstLeft = W.burstCount; }
      }
      if (shoot) {
        const rapid = this.has("rapidfire") ? 3 : 1;
        this.fireQueued = false;
        this.fire(me, shotYaw, shotPitch, W.melee ? 0 : this.spread, this.has("magicbullets"));
        if (W.fireMode === "burst") { this.burstLeft--; this.cool = this.burstLeft > 0 ? 1 / (W.rate * rapid) : W.burstGap / rapid; }
        else this.cool = 1 / (W.rate * rapid);
        this.bloom = Math.min(W.max, this.bloom + W.bloom);
        if (!this.has("aimbot")) this.aimPitch = Math.min(1.5, this.aimPitch + W.kick * (1 - this.ads * 0.5));
        this.flashT = now;
        if (!W.melee && !this.has("infammo")) { this.ammo--; if (this.ammo <= 0) { this.reloadT = W.reload; this.burstLeft = 0; } }
      } else if (!canShoot) { this.burstLeft = 0; this.fireQueued = false; }
      if (auto) this.fireQueued = false;
      me.yaw = shotYaw; me.pitch = this.aimPitch;
    }

    // bots (host only)
    for (const b of this.bots) {
      if (!b.alive) {
        b.respawn -= dt;
        if (b.respawn <= 0) { const p = randomSpawn(); Object.assign(b, { x: p.x, y: 0, z: p.z, hp: 100, alive: true, tx: p.x, tz: p.z }); }
        continue;
      }
      const BW = getWeapon(b.weapon);
      const all = this.targets().filter((t) => t.id !== b.id);
      if (this.me.alive) all.push(this.me);
      const be = this.eye(b);
      let tgt: PState | null = null, bd = Infinity;
      for (const t of all) {
        const d = Math.hypot(t.x - b.x, t.z - b.z);
        if (d < bd && d < Math.min(BW.range, 45) && lineOfSight(be, { x: t.x, y: t.y + 1.2, z: t.z })) { bd = d; tgt = t; }
      }
      if (Math.hypot(b.tx - b.x, b.tz - b.z) < 1) { const p = randomSpawn(); b.tx = p.x; b.tz = p.z; }
      const ang = Math.atan2(-(b.tx - b.x), -(b.tz - b.z));
      const ox = b.x, oz = b.z;
      const mv = 4 * weaponSpeed(BW) * dt * (tgt ? 0.5 : 1);
      const c = collide(b.x - Math.sin(ang) * mv, b.z - Math.cos(ang) * mv, 0);
      b.x = c.x; b.z = c.z;
      if (Math.hypot(b.x - ox, b.z - oz) < mv * 0.3) { const p = randomSpawn(); b.tx = p.x; b.tz = p.z; }
      b.cool -= dt;
      let yaw = ang, pitch = 0;
      if (tgt) {
        const dx = tgt.x - b.x, dy = tgt.y + 1.2 - be.y, dz = tgt.z - b.z;
        yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, Math.hypot(dx, dz));
        if (b.cool <= 0) { b.cool = 1 / BW.rate + 0.25; this.fire(b, yaw, pitch, BW.base + 0.03, false); }
      }
      b.yaw = b.cheats.includes("spinbot") ? now / 40 : yaw; b.pitch = pitch;
    }

    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 0.05;
      this.send({ t: "state", s: this.pub(me) });
      for (const b of this.bots) this.send({ t: "state", s: this.pub(b) });
    }
  }

  render(now: number) {
    const r = this.renderer, el = this.el; if (!r || !el) return;
    const me = this.me, W = getWeapon(me.weapon);
    // camera
    const cam = this.camera;
    cam.position.set(me.x, me.y + EYE, me.z);
    if (me.alive) cam.rotation.set(this.aimPitch, this.aimYaw, 0);
    else { cam.position.set(MAP_W / 2, 26, MAP_D / 2 + 30); cam.lookAt(MAP_W / 2, 0, MAP_D / 2); }
    const fov = BASE_FOV / (1 + this.ads * (W.zoom - 1));
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    // viewmodel: hip -> sights, with a little bob
    const bob = this.grounded ? Math.sin(now / 90) * Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 6) * 0.012 : 0;
    const kick = Math.max(0, 1 - (now - this.flashT) / 80);
    this.view.visible = me.alive && !(W.aim === "scope" && this.ads > 0.85);
    // laser dot: where the weapon points, shown while aiming down sights
    if (me.alive && W.aim === "laser" && this.ads > 0.3) {
      const eyeP = this.eye(me), cp = Math.cos(this.aimPitch);
      const dir = { x: -Math.sin(this.aimYaw) * cp, y: Math.sin(this.aimPitch), z: -Math.cos(this.aimYaw) * cp };
      const t = Math.max(0.1, rayWorld(eyeP, dir, W.range) - 0.03);
      this.laser.position.set(eyeP.x + dir.x * t, eyeP.y + dir.y * t, eyeP.z + dir.z * t);
      this.laser.scale.setScalar(Math.max(1, t / 12));
      this.laser.visible = true;
    } else this.laser.visible = false;
    this.view.position.set(0.22 * (1 - this.ads), -0.2 + 0.1 * this.ads + bob, -0.35 + kick * 0.05);
    this.flash.visible = kick > 0.4;
    // avatars
    const ts = this.targets(), wh = this.has("wallhack"), seen = new Set<string>();
    for (const t of ts) {
      seen.add(t.id);
      let a = this.avatars.get(t.id);
      if (!a) { a = this.makeAvatar(t); this.avatars.set(t.id, a); }
      a.g.position.set(t.x, t.y, t.z); a.g.rotation.y = t.yaw;
      a.g.visible = true;
      for (const m of a.mats) { if (m.depthTest === wh) { m.depthTest = !wh; m.needsUpdate = true; } }
      a.g.renderOrder = wh ? 10 : 0; a.g.traverse((o) => { o.renderOrder = wh ? 10 : 0; });
    }
    for (const [id, a] of this.avatars) if (!seen.has(id)) { this.scene.remove(a.g); this.avatars.delete(id); }
    // tracers
    this.tracers = this.tracers.filter((t) => {
      const age = (now - t.t) / 90;
      if (age >= 1) { this.scene.remove(t.line); t.line.geometry.dispose(); (t.line.material as THREE.Material).dispose(); return false; }
      (t.line.material as THREE.LineBasicMaterial).opacity = 1 - age; return true;
    });
    r.render(this.scene, cam);
    this.drawOverlay(now, ts);
  }

  drawOverlay(now: number, ts: PState[]) {
    const cv = this.overlay; if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const w = cv.width, h = cv.height, me = this.me, W = getWeapon(me.weapon);
    ctx.clearRect(0, 0, w, h);
    const cam = this.camera;
    const proj = (x: number, y: number, z: number) => {
      const v = new THREE.Vector3(x, y, z).project(cam);
      if (v.z > 1) return null;
      return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h };
    };
    const eye = this.eye(me), esp = this.has("esp"), wh = this.has("wallhack");
    for (const t of ts) {
      const top = proj(t.x, t.y + PH + 0.1, t.z), foot = proj(t.x, t.y, t.z);
      if (!top || !foot) continue;
      const vis = !me.alive || lineOfSight(eye, { x: t.x, y: t.y + 1.5, z: t.z });
      const bh = foot.y - top.y, bw = bh * 0.5, dist = Math.hypot(t.x - me.x, t.z - me.z);
      if (esp && me.alive) {
        ctx.strokeStyle = "rgba(255,230,51,0.5)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(w / 2, h); ctx.lineTo(foot.x, foot.y); ctx.stroke();
      }
      if (esp) {
        ctx.strokeStyle = vis ? "#ffe633" : "#ff3b6b"; ctx.lineWidth = 1.5; ctx.strokeRect(top.x - bw / 2, top.y, bw, bh);
        ctx.fillStyle = "#000"; ctx.fillRect(top.x - bw / 2 - 6, top.y, 4, bh);
        ctx.fillStyle = t.hp > 50 ? "#a6ff3b" : t.hp > 25 ? "#ffb020" : "#ff3b6b";
        const hf = Math.max(0, t.hp) / 100; ctx.fillRect(top.x - bw / 2 - 6, top.y + bh * (1 - hf), 4, bh * hf);
        ctx.fillStyle = "#ffe633"; ctx.font = "11px monospace"; ctx.textAlign = "center";
        ctx.fillText(`${getWeapon(t.weapon).name} ${Math.round(dist)}m`, foot.x, foot.y + 13);
      }
      if (vis || wh || esp) {
        ctx.fillStyle = "#fff"; ctx.font = "bold 12px sans-serif"; ctx.textAlign = "center";
        ctx.shadowColor = "#000"; ctx.shadowBlur = 3; ctx.fillText(t.name, top.x, top.y - 4); ctx.shadowBlur = 0;
      }
    }
    if (me.alive) {
      const cx = w / 2, cy = h / 2;
      const scoped = W.aim === "scope" && this.ads > 0.85;
      if (scoped) {
        const rad = Math.min(w, h) * 0.42;
        ctx.fillStyle = "#000"; ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.arc(cx, cy, rad, 0, Math.PI * 2, true); ctx.fill();
        ctx.strokeStyle = "#000"; ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(cx - rad, cy); ctx.lineTo(cx + rad, cy); ctx.moveTo(cx, cy - rad); ctx.lineTo(cx, cy + rad); ctx.stroke();
      }
      // dynamic crosshair: gap matches the real spread cone on screen
      const gap = 3 + Math.tan(this.spread) / Math.tan((cam.fov * Math.PI) / 360) * (h / 2);
      const len = 7;
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.shadowColor = "#000"; ctx.shadowBlur = 2;
      if (!scoped || this.spread > 0.004) {
        ctx.beginPath();
        ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
        ctx.moveTo(cx, cy - gap - len); ctx.lineTo(cx, cy - gap); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
        ctx.stroke();
      }
      ctx.fillStyle = "#fff"; ctx.fillRect(cx - 1, cy - 1, 2, 2); ctx.shadowBlur = 0;
      const ha = now - this.hitT;
      if (ha < 180) {
        ctx.strokeStyle = this.headHit ? "#ff3b6b" : "#fff"; ctx.lineWidth = 2; const s = 6, o = 5;
        ctx.beginPath();
        ctx.moveTo(cx - o, cy - o); ctx.lineTo(cx - o - s, cy - o - s); ctx.moveTo(cx + o, cy - o); ctx.lineTo(cx + o + s, cy - o - s);
        ctx.moveTo(cx - o, cy + o); ctx.lineTo(cx - o - s, cy + o + s); ctx.moveTo(cx + o, cy + o); ctx.lineTo(cx + o + s, cy + o + s);
        ctx.stroke();
      }
      const hu = now - this.hurtT;
      if (hu < 300) {
        const g = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.3, cx, cy, Math.max(w, h) * 0.7);
        g.addColorStop(0, "rgba(255,0,0,0)"); g.addColorStop(1, `rgba(255,0,40,${0.45 * (1 - hu / 300)})`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      }
    }
    // minimap
    const mw = 200, s = mw / MAP_W, mh = MAP_D * s, mx = w - mw - 16, my = h - mh - 16;
    ctx.fillStyle = "rgba(10,12,16,0.75)"; ctx.fillRect(mx, my, mw, mh);
    if (FLOORS) { ctx.fillStyle = "rgba(120,128,138,0.28)"; for (const f of FLOORS) ctx.fillRect(mx + f.x * s, my + f.z * s, f.w * s, f.d * s); }
    ctx.fillStyle = "#59616b"; for (const b of BOXES) ctx.fillRect(mx + b.x * s, my + b.z * s, Math.max(1, b.w * s), Math.max(1, b.d * s));
    if (this.has("radar")) for (const t of ts) { ctx.fillStyle = t.color; ctx.beginPath(); ctx.arc(mx + t.x * s, my + t.z * s, 3, 0, 7); ctx.fill(); }
    if (me.alive) {
      const px = mx + me.x * s, pz = my + me.z * s;
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(px, pz, 3.5, 0, 7); ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(px, pz); ctx.lineTo(px - Math.sin(this.aimYaw) * 10, pz - Math.cos(this.aimYaw) * 10); ctx.stroke();
    }
  }

  resize = () => {
    const el = this.el; if (!el || !this.renderer || !this.overlay) return;
    const w = el.clientWidth, h = el.clientHeight;
    this.renderer.setSize(w, h); this.overlay.width = w; this.overlay.height = h;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  };

  loop = (t: number) => {
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000); this.last = t;
    this.update(dt, t); this.render(t);
    this.raf = requestAnimationFrame(this.loop);
  };

  /** Stop rendering and remove the canvases, without leaving the lobby (safe to call twice). */
  detach() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.renderer?.dispose();
    this.renderer?.domElement.remove(); this.overlay?.remove();
    this.renderer = null; this.overlay = null; this.last = 0;
  }

  run(el: HTMLElement) {
    this.detach();
    this.el = el;
    const r = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.domElement.style.display = "block";
    el.appendChild(r.domElement); this.renderer = r;
    const ov = document.createElement("canvas");
    ov.style.cssText = "position:absolute;inset:0;pointer-events:none";
    el.appendChild(ov); this.overlay = ov;
    this.resize(); window.addEventListener("resize", this.resize);
    el.dataset["sceneReady"] = "1";
    this.raf = requestAnimationFrame(this.loop);
  }

  snapshot(): UiSnapshot {
    const players = [this.pub(this.me), ...this.bots.map((b) => this.pub(b)), ...[...this.remotes.values()].map((r) => this.pub(r))];
    const ids = new Set<string>();
    return {
      me: this.pub(this.me), ammo: this.ammo, reloading: this.reloadT > 0,
      deadFor: this.me.alive ? 0 : (performance.now() - this.deadAt) / 1000,
      players: players.filter((p) => (ids.has(p.id) ? false : (ids.add(p.id), true))).sort((a, b) => b.kills - a.kills),
      feed: this.feed.filter((f) => performance.now() - f.t < 6000),
      peers: this.isHost ? this.conns.length : this.remotes.size, status: this.status,
      locked: typeof document !== "undefined" && !!this.el && document.pointerLockElement === this.el,
      loadout: this.loadout, slot: this.slot,
    };
  }

  destroy() {
    this.detach(); this.stopHello();
    this.send({ t: "leave", id: this.me.id });
    this.peer?.destroy();
  }
}

export { CHEATS };
