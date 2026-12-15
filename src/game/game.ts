import * as THREE from "three";
import {
  BOXES, CHEATS, COLORS, EYE, FLOORS, GRAVITY, JUMP_V, MAP_D, MAP_W, PH, PR, RUN_SPEED,
  type CheatId, type V3, type WeaponId, type WeaponSlot, type Loadout,
  applyMap, collide, computeSpread, damageAt, floorAt, getWeapon, lineOfSight, randomSpawn, rayPlayer, rayWorld, spinbotYaw, weaponSpeed,
} from "./engine";
import { DEFAULT_LOADOUT, SLOTS, validLoadout } from "./weapons";
import { type MapDef, bombReady, cleanMap, compileMap, sameMap } from "./maps";
import {
  DEFUSE_RANGE, DEFUSE_TIME, PLANT_TIME, Referee, TEAM_COLORS, cleanRound, zoneIndexAt,
  type RoundMsg, type Team,
} from "./bomb";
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
  | { t: "map"; m: MapDef | null; mode?: GameMode }
  | { t: "round"; r: RoundMsg }
  | { t: "plant"; by: string; zone: number; x: number; z: number }
  | { t: "defuse"; by: string }
  | { t: "leave"; id: string };
type Bot = PState & { tx: number; tz: number; cool: number; respawn: number };
type Avatar = { g: THREE.Group; mats: THREE.MeshStandardMaterial[] };

export type GameMode = "ffa" | "bomb";
/** Half-angle of the invisible Aimbot cone around where you point. */
export const AIMBOT_CONE = (7 * Math.PI) / 180;

export type BombUi = {
  phase: RoundMsg["phase"]; left: number; scores: [number, number]; roundNo: number;
  team: Team | null; role: "bomb" | "disarm" | null; bombTeam: Team;
  /** I carry the bomb */ carrier: boolean;
  /** letter of the zone I am standing in, if any */ zone: string | null;
  channel: { kind: "plant" | "defuse"; p: number } | null;
  planted: string | null; winner: Team | -1; reason: string; matchOver: boolean; waiting: boolean;
};

export type UiSnapshot = {
  bomb: BombUi | null;
  me: PState; ammo: number; reloading: boolean; deadFor: number;
  players: (PState & { team?: Team | null })[]; feed: { text: string; t: number }[]; peers: number; status: string; locked: boolean;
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
  /** shots fired in a row (it drains while you are not shooting): recoil is weak at the start of a spray and grows with it, whatever is left in the magazine */
  streak = 0; kickDir = 1;
  slot: WeaponSlot = "secondary"; loadout: Loadout = { ...DEFAULT_LOADOUT };
  ammoBy: Record<WeaponSlot, number> = { primary: 0, secondary: 0, knife: 0 }; burstLeft = 0;
  mode: GameMode = "ffa"; teams = new Map<string, 0 | 1>();
  /** bomb mode: the rules (host only), the last round state we heard, and when we heard it */
  ref: Referee | null = null; round: RoundMsg | null = null; roundAt = 0; lastRoundN = 0; lastRoundSent = 0; lastRoundSig = "";
  /** what to spawn with at the start of each bomb round (set by the UI) */
  bombGear: { loadout: Partial<Loadout>; cheats: CheatId[] } = { loadout: {}, cheats: [] };
  channel: { kind: "plant" | "defuse"; p: number } | null = null;
  pendingAction: { msg: Msg; phase: RoundMsg["phase"]; next: number; until: number } | null = null;
  bombMesh: THREE.Group | null = null;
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

  constructor(name: string) {
    const id = Math.random().toString(36).slice(2, 10);
    this.me = {
      id, name: name || "Player", color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? "#ff3b6b",
      x: MAP_W / 2, y: 0, z: 4, yaw: 0, pitch: 0, hp: 100, alive: false, weapon: "pistol", kills: 0, deaths: 0, cheats: [],
    };
    this.camera.rotation.order = "YXZ";
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
    this.buildWorld();
  }

  buildWorld() {
    const s = this.scene;
    s.background = new THREE.Color(0xa9c4d6);
    s.fog = new THREE.Fog(0xa9c4d6, 30, 110);
    s.add(new THREE.HemisphereLight(0xdfeeff, 0x4a3f33, 1.4));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2); sun.position.set(20, 40, 10); s.add(sun);
    s.add(this.mapGroup);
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
    // bomb zones: a yellow patch on the floor and a big letter floating above it
    const cfg = this.bombCfg();
    cfg?.zones.forEach((z, i) => {
      const patch = new THREE.Mesh(new THREE.PlaneGeometry(z.w, z.d), new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0.28, depthWrite: false }));
      patch.rotation.x = -Math.PI / 2; patch.position.set(z.x + z.w / 2, 0.02, z.z + z.d / 2); g.add(patch);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(z.w, z.d)), new THREE.LineBasicMaterial({ color: 0xffd60a }));
      edge.rotation.x = -Math.PI / 2; edge.position.set(z.x + z.w / 2, 0.03, z.z + z.d / 2); g.add(edge);
      if (typeof document !== "undefined") {
        const cv = document.createElement("canvas"); cv.width = cv.height = 128;
        const c2 = cv.getContext("2d");
        if (c2) {
          c2.fillStyle = "#ffd60a"; c2.font = "bold 100px sans-serif"; c2.textAlign = "center"; c2.textBaseline = "middle";
          c2.shadowColor = "#000"; c2.shadowBlur = 8; c2.fillText(String.fromCharCode(65 + i), 64, 70);
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }));
          sp.scale.set(2.4, 2.4, 1); sp.position.set(z.x + z.w / 2, 2.6, z.z + z.d / 2); g.add(sp);
        }
      }
    });
  }

  /** Free for all or bomb mode. Joiners get this from the host together with the map. */
  setMode(mode: GameMode) {
    if (mode === this.mode) return;
    this.mode = mode; this.ref = null; this.round = null; this.lastRoundN = 0; this.channel = null;
    if (mode === "ffa") this.teams.clear();
    this.buildMap();
  }

  /** Bomb setup of the current map, when we are in bomb mode and the map has one. */
  bombCfg() { return this.mode === "bomb" && bombReady(this.mapDef) ? this.mapDef.bomb : null; }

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
    if (W.aim === "reddot") {
      // small open sight on top of the weapon: dark frame, clear glass, one glowing dot
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.04), metal); frame.position.set(0, 0.075, -W.len * 0.55);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.036, 0.024), new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide }));
      glass.position.set(0, 0.078, -W.len * 0.55 + 0.021);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshBasicMaterial({ color: W.dot === "green" ? 0x29ff5a : 0xff2a2a }));
      dot.position.set(0, 0.078, -W.len * 0.55 + 0.024);
      this.view.add(frame, glass, dot);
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
    if (this.mode === "bomb") return; // bomb mode is players only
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
    if (m.t === "hello") { if (this.isHost && from?.open) from.send({ t: "map", m: this.mapDef, mode: this.mode }); return; }
    if (m.t === "map") {
      if (!this.isHost) {
        const def = m.m === null ? null : cleanMap(m.m);
        if (m.m === null || def) { this.setMap(def); this.setMode(m.mode === "bomb" && bombReady(def) ? "bomb" : "ffa"); this.stopHello(); }
      }
      return;
    }
    // bomb mode control messages go to the referee (the host) or to the display (everyone else); they are not relayed
    if (m.t === "round") { if (!this.isHost && this.mode === "bomb") { const r = cleanRound(m.r); if (r) this.applyRound(r, performance.now()); } return; }
    if (m.t === "plant") { if (this.isHost) this.ref?.planted(m.by, m.zone, m.x, m.z, performance.now()); return; }
    if (m.t === "defuse") { if (this.isHost) this.ref?.defused(m.by, performance.now()); return; }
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
    const team = this.teamOf(this.me.id), cfg = this.bombCfg();
    if (cfg && team !== null) this.me.color = TEAM_COLORS[team];
    const p = cfg && team !== null && this.round ? this.teamSpawn(cfg, team) : randomSpawn();
    if (typeof sel === "string") {
      const slot = getWeapon(sel).slot;
      this.loadout = validLoadout({ ...this.loadout, ...(slot === "knife" ? {} : { [slot]: sel }) });
      this.slot = slot;
    } else { this.loadout = validLoadout(sel); this.slot = "primary"; }
    for (const sl of SLOTS) this.ammoBy[sl] = getWeapon(this.loadout[sl]).mag;
    const weapon = this.loadout[this.slot];
    Object.assign(this.me, { x: p.x, y: 0, z: p.z, hp: 100, alive: true, weapon, cheats });
    this.vel = { x: 0, y: 0, z: 0 }; this.streak = 0; this.bloom = 0; this.ads = 0; this.burstLeft = 0; this.fireQueued = false; this.jumpQueued = false;
    const z0 = cfg?.zones[0], fx = z0 ? z0.x + z0.w / 2 : MAP_W / 2, fz = z0 ? z0.z + z0.d / 2 : MAP_D / 2; // bomb rounds start facing a zone
    this.aimYaw = Math.atan2(p.x - fx, p.z - fz); this.aimPitch = 0;
    this.channel = null;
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
    this.bloom = 0; this.streak = 0;
    this.buildViewmodel(id);
  }

  /** A spawn point of this round's role (bomb or disarm side), with a little spread so nobody stacks. */
  teamSpawn(cfg: NonNullable<ReturnType<Game["bombCfg"]>>, team: Team): { x: number; z: number } {
    const list = this.round && team === this.round.bombTeam ? cfg.bombSpawns : cfg.disarmSpawns;
    const base = list[Math.floor(Math.random() * list.length)] ?? { x: 1, z: 1 };
    for (let i = 0; i < 12; i++) {
      const x = base.x + 0.5 + (i ? (Math.random() - 0.5) * 2.4 : 0), z = base.z + 0.5 + (i ? (Math.random() - 0.5) * 2.4 : 0);
      const c = collide(x, z, 0);
      if (Math.abs(c.x - x) < 0.01 && Math.abs(c.z - z) < 0.01) return { x, z };
    }
    return { x: base.x + 0.5, z: base.z + 0.5 };
  }

  /** Hear the host's round state (the host feeds its own referee through here too). */
  applyRound(r: RoundMsg, now: number) {
    const prevPhase = this.round?.phase;
    this.round = r; this.roundAt = now;
    this.teams = new Map(r.teams);
    if (this.pendingAction && r.phase !== this.pendingAction.phase) this.pendingAction = null; // the host took our report
    if (r.n !== this.lastRoundN) {
      this.lastRoundN = r.n;
      // a new round: everyone gets spawned. (A round we hear about late, past the first seconds, we sit out.)
      if (r.phase === "freeze" || (r.phase === "live" && r.age < 3)) this.beginRound();
    }
    if (prevPhase !== r.phase && r.phase === "ended") { this.channel = null; this.burstLeft = 0; }
  }

  /** Spawn for the new round with the gear picked in the menu. */
  beginRound() {
    if (this.mode !== "bomb" || this.teamOf(this.me.id) === null) return;
    this.spawn(this.bombGear.loadout, this.bombGear.cheats);
  }

  /** Index of the bomb zone I'm in (-1 when none). */
  myZone(): number { const c = this.bombCfg(); return c ? zoneIndexAt(c, this.me.x, this.me.z) : -1; }

  /** Hold E to plant (bomb carrier inside a zone) or to defuse (defender next to the planted bomb). */
  updateChannel(dt: number, now: number) {
    const r = this.round, me = this.me;
    let want: "plant" | "defuse" | null = null;
    if (r && me.alive && this.keys.has("e")) {
      const mine = this.teamOf(me.id);
      if (r.phase === "live" && r.carrier === me.id && mine === r.bombTeam && this.myZone() >= 0) want = "plant";
      else if (r.phase === "planted" && r.bomb && mine !== null && mine !== r.bombTeam && Math.hypot(me.x - r.bomb.x, me.z - r.bomb.z) <= DEFUSE_RANGE) want = "defuse";
    }
    if (!want) { this.channel = null; return; }
    if (this.channel?.kind !== want) this.channel = { kind: want, p: 0 };
    this.channel.p += dt / (want === "plant" ? PLANT_TIME : DEFUSE_TIME);
    if (this.channel.p < 1) return;
    this.channel = null;
    const msg: Msg = want === "plant" ? { t: "plant", by: me.id, zone: this.myZone(), x: me.x, z: me.z } : { t: "defuse", by: me.id };
    this.report(msg, r!.phase, now);
  }

  /** Tell the referee. The data channel can drop messages, so a client repeats the report until the round state moves on. */
  report(msg: Msg, phase: RoundMsg["phase"], now: number) {
    if (this.isHost) {
      if (msg.t === "plant") this.ref?.planted(msg.by, msg.zone, msg.x, msg.z, now);
      else if (msg.t === "defuse") this.ref?.defused(msg.by, now);
      return;
    }
    this.send(msg);
    this.pendingAction = { msg, phase, next: now + 300, until: now + 3000 };
  }

  /** Host only: run the rules and tell everyone. */
  hostRound(now: number) {
    const cfg = this.bombCfg();
    if (!cfg) return;
    this.ref ??= new Referee(cfg);
    const players = [{ id: this.me.id, alive: this.me.alive }, ...[...this.remotes.values()].map((r) => ({ id: r.id, alive: r.alive }))];
    this.ref.tick(now, players);
    const msg = this.ref.message(now);
    const sig = [msg.n, msg.phase, msg.carrier, msg.bomb?.zone, msg.winner, msg.scores.join(), msg.teams.join()].join("|");
    this.applyRound(msg, now);
    if (sig !== this.lastRoundSig || now - this.lastRoundSent > 250) {
      this.lastRoundSig = sig; this.lastRoundSent = now;
      this.send({ t: "round", r: msg });
    }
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

  /** Team of a player in bomb mode (the host's assignment), or null in free for all. */
  teamOf(id: string): 0 | 1 | null { return this.mode === "bomb" ? this.teams.get(id) ?? null : null; }
  isAlly(p: PState): boolean { const t = this.teamOf(p.id); return t !== null && t === this.teamOf(this.me.id); }
  /** Everyone you are allowed to hurt: all other players in free for all, only the other team in bomb mode. */
  foes(): PState[] { return this.targets().filter((t) => !this.isAlly(t)); }

  /**
   * Aimbot: the enemy whose head is closest to where you point, if it is inside the invisible cone and visible.
   * Returns the yaw/pitch that would hit that head; the camera is never moved.
   */
  aimbotSnap(eye: V3, yaw: number, pitch: number, range: number, ignoreWalls: boolean): { yaw: number; pitch: number } | null {
    const fwd = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
    let best: { yaw: number; pitch: number } | null = null, bestAng = AIMBOT_CONE;
    for (const t of this.foes()) {
      const head = { x: t.x, y: t.y + 1.58, z: t.z };
      const dx = head.x - eye.x, dy = head.y - eye.y, dz = head.z - eye.z, d = Math.hypot(dx, dy, dz);
      if (d < 0.01 || d > range) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (fwd.x * dx + fwd.y * dy + fwd.z * dz) / d)));
      if (ang > bestAng) continue;
      if (!ignoreWalls && !lineOfSight(eye, head)) continue;
      bestAng = ang; best = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
    }
    return best;
  }

  /** Fire one trigger pull along (yaw, pitch) with a spread cone half-angle. */
  fire(shooter: PState, yaw: number, pitch: number, spread: number, ignoreWalls: boolean) {
    const W = getWeapon(shooter.weapon);
    const pierce = ignoreWalls || W.id === "railgun";
    const all: PState[] = shooter === this.me ? this.foes() : this.targets();
    if (this.me.alive && shooter !== this.me) all.push(this.me);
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
    // bomb mode: the host runs the rules; everyone keeps still while the round is frozen
    if (this.mode === "bomb") {
      if (this.isHost) this.hostRound(now);
      const pa = this.pendingAction;
      if (pa) { if (now > pa.until) this.pendingAction = null; else if (now >= pa.next) { this.send(pa.msg); pa.next = now + 300; } }
    }
    const frozen = this.mode === "bomb" && this.round?.phase === "freeze";
    if (me.alive) {
      if (this.mode === "bomb") this.updateChannel(dt, now);
      // aim-down-sights blend
      this.ads += ((this.adsDown ? 1 : 0) - this.ads) * Math.min(1, dt * 14);
      // movement relative to look direction
      let f = 0, s = 0;
      if (!frozen) {
        if (this.keys.has("w")) f++; if (this.keys.has("s")) f--;
        if (this.keys.has("d")) s++; if (this.keys.has("a")) s--;
      }
      if (this.channel) { f = 0; s = 0; } // planting or defusing: stand still
      const len = Math.hypot(f, s) || 1;
      const sp = RUN_SPEED * weaponSpeed(W) * (this.has("speedhack") ? 2 : 1) * (1 - this.ads * 0.45);
      const sy = Math.sin(this.aimYaw), cy = Math.cos(this.aimYaw);
      const wx = ((-sy * f + cy * s) / len) * sp, wz = ((-cy * f - sy * s) / len) * sp;
      const accel = this.grounded ? 14 : 2.5;
      this.vel.x += (wx - this.vel.x) * Math.min(1, accel * dt);
      this.vel.z += (wz - this.vel.z) * Math.min(1, accel * dt);
      const wantJump = !frozen && this.jumpQueued || (this.keys.has(" ") && this.grounded); // holding Space on the ground keeps bunny-hopping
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
      let shotYaw = this.has("spinbot") ? spinbotYaw(now) : this.aimYaw;
      let shotPitch = this.aimPitch;
      const fwd = { x: -Math.sin(shotYaw) * Math.cos(shotPitch), y: Math.sin(shotPitch), z: -Math.cos(shotYaw) * Math.cos(shotPitch) };
      let trig = false;
      if (this.has("triggerbot")) {
        const wallT = magic ? W.range : rayWorld(eye, fwd, W.range);
        trig = this.foes().some((t) => rayPlayer(eye, fwd, t).t < wallT);
      }
      // Aimbot: leave the camera alone, but a shot fired with an enemy inside the invisible cone goes to his head
      const snap = this.has("aimbot") ? this.aimbotSnap(eye, this.aimYaw, this.aimPitch, W.range, magic) : null;
      if (snap) { shotYaw = snap.yaw; shotPitch = snap.pitch; }

      // spread: bloom from consecutive shots recovers over time; moving and jumping add on top
      this.bloom = Math.max(0, this.bloom - W.recover * dt);
      this.streak = Math.max(0, this.streak - 3 * dt);
      const hs = Math.hypot(this.vel.x, this.vel.z) / (RUN_SPEED * weaponSpeed(W) || 1);
      this.spread = this.has("nospread") ? 0 : computeSpread(W, { bloom: this.bloom, speedFrac: hs, airborne: !this.grounded, ads: this.ads });

      this.cool -= dt;
      if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) this.ammo = W.mag; }
      if (this.keys.has("r") && !W.melee && this.reloadT <= 0 && this.ammo < W.mag && !this.has("infammo")) { this.reloadT = W.reload; this.burstLeft = 0; }
      const canShoot = this.reloadT <= 0 && (W.melee || this.ammo > 0);
      const auto = W.fireMode === "auto";
      const pull = auto ? this.fireDown : W.fireMode === "burst" ? this.fireDown || this.fireQueued : this.fireQueued; // holding the button repeats bursts
      let shoot = false;
      if (this.cool <= 0 && canShoot && !frozen) {
        if (this.burstLeft > 0) shoot = true; // a started burst finishes by itself
        else if (pull || trig) { shoot = true; if (W.fireMode === "burst") this.burstLeft = W.burstCount; }
      }
      if (shoot) {
        const rapid = this.has("rapidfire") ? 3 : 1;
        this.fireQueued = false;
        this.fire(me, shotYaw, shotPitch, W.melee || snap ? (snap && W.pellets > 1 ? this.spread * 0.25 : 0) : this.spread, this.has("magicbullets"));
        if (W.fireMode === "burst") { this.burstLeft--; this.cool = this.burstLeft > 0 ? 1 / (W.rate * rapid) : W.burstGap / rapid; }
        else this.cool = 1 / (W.rate * rapid);
        this.bloom = Math.min(W.max, this.bloom + W.bloom);
        if (!this.has("norecoil")) {
          if (this.streak < 0.5) this.kickDir = Math.random() < 0.5 ? -1 : 1; // each spray drifts to a side
          const m = 0.3 + 0.7 * Math.min(1, this.streak / Math.max(1, W.ramp));
          const ads = 1 - this.ads * 0.5;
          this.aimPitch = Math.min(1.5, this.aimPitch + W.kick * m * ads);
          this.aimYaw += W.kickH * m * ads * (this.kickDir * 0.7 + (Math.random() - 0.5) * 0.6);
        }
        this.streak += 1;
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
    // the planted bomb: a red box that blinks faster as the fuse burns down
    const rb = this.round?.phase === "planted" ? this.round.bomb : null;
    if (rb && !this.bombMesh) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.32), new THREE.MeshBasicMaterial({ color: 0x1b1d22 })));
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff2a2a })).translateY(0.15));
      this.scene.add(g); this.bombMesh = g;
    }
    if (this.bombMesh) {
      if (!rb) { this.scene.remove(this.bombMesh); this.bombMesh = null; }
      else {
        const left = Math.max(0, this.round!.left - (now - this.roundAt) / 1000);
        this.bombMesh.position.set(rb.x, 0.12, rb.z);
        const led = this.bombMesh.children[1] as THREE.Mesh;
        led.visible = Math.sin(now / 1000 * (4 + 24 / (1 + left / 4)) * Math.PI) > 0;
      }
    }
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
      // red dot sight: see-through window with a glowing dot; the normal crosshair steps aside
      const rd = W.aim === "reddot" ? Math.min(1, Math.max(0, (this.ads - 0.15) / 0.6)) : 0;
      if (rd > 0) {
        const R = Math.min(w, h) * 0.16, col = W.dot === "green" ? "41,255,90" : "255,42,42";
        ctx.save(); ctx.globalAlpha = rd;
        ctx.strokeStyle = "rgba(8,9,11,0.92)"; ctx.lineWidth = R * 0.16;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke(); // frame, centre stays clear
        ctx.strokeStyle = "rgba(160,200,255,0.25)"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx, cy, R * 0.93, 0, Math.PI * 2); ctx.stroke();
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 14);
        glow.addColorStop(0, `rgba(${col},0.9)`); glow.addColorStop(0.35, `rgba(${col},0.35)`); glow.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgb(${col})`; ctx.beginPath(); ctx.arc(cx, cy, 2.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // dynamic crosshair: gap matches the real spread cone on screen
      const gap = 3 + Math.tan(this.spread) / Math.tan((cam.fov * Math.PI) / 360) * (h / 2);
      const len = 7;
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.shadowColor = "#000"; ctx.shadowBlur = 2;
      if (rd < 0.5 && (!scoped || this.spread > 0.004)) {
        ctx.beginPath();
        ctx.moveTo(cx - gap - len, cy); ctx.lineTo(cx - gap, cy); ctx.moveTo(cx + gap, cy); ctx.lineTo(cx + gap + len, cy);
        ctx.moveTo(cx, cy - gap - len); ctx.lineTo(cx, cy - gap); ctx.moveTo(cx, cy + gap); ctx.lineTo(cx, cy + gap + len);
        ctx.stroke();
      }
      if (rd < 0.5) { ctx.fillStyle = "#fff"; ctx.fillRect(cx - 1, cy - 1, 2, 2); }
      ctx.shadowBlur = 0;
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
    const bc = this.bombCfg();
    if (bc) {
      bc.zones.forEach((z, i) => {
        ctx.fillStyle = "rgba(255,214,10,0.35)"; ctx.fillRect(mx + z.x * s, my + z.z * s, z.w * s, z.d * s);
        ctx.fillStyle = "#ffd60a"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String.fromCharCode(65 + i), mx + (z.x + z.w / 2) * s, my + (z.z + z.d / 2) * s);
      });
      const bb = this.round?.phase === "planted" ? this.round.bomb : null;
      if (bb && Math.floor(now / 300) % 2 === 0) { ctx.fillStyle = "#ff2a2a"; ctx.beginPath(); ctx.arc(mx + bb.x * s, my + bb.z * s, 4, 0, 7); ctx.fill(); }
      for (const t of ts) if (this.isAlly(t) && t.id !== me.id) { ctx.fillStyle = t.color; ctx.beginPath(); ctx.arc(mx + t.x * s, my + t.z * s, 3, 0, 7); ctx.fill(); }
      ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
    }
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

  /** What the HUD needs to show about the bomb round, with the clock counted down locally between host updates. */
  bombUi(): BombUi | null {
    const r = this.round;
    if (this.mode !== "bomb" || !r) return this.mode === "bomb" ? { phase: "waiting" as RoundMsg["phase"], left: 0, scores: [0, 0], roundNo: 0, team: this.teamOf(this.me.id), role: null, bombTeam: 0, carrier: false, zone: null, channel: null, planted: null, winner: -1, reason: "", matchOver: false, waiting: true } : null;
    const team = this.teamOf(this.me.id);
    const zi = this.myZone();
    const left = Math.max(0, r.left - (performance.now() - this.roundAt) / 1000);
    return {
      phase: r.phase, left, scores: r.scores, roundNo: r.n, team, role: team === null ? null : team === r.bombTeam ? "bomb" : "disarm",
      bombTeam: r.bombTeam, carrier: r.carrier === this.me.id && this.me.alive, zone: zi >= 0 ? String.fromCharCode(65 + zi) : null,
      channel: this.channel, planted: r.bomb ? String.fromCharCode(65 + r.bomb.zone) : null,
      winner: r.winner, reason: r.reason, matchOver: r.matchOver, waiting: r.phase === "waiting",
    };
  }

  snapshot(): UiSnapshot {
    const players = [this.pub(this.me), ...this.bots.map((b) => this.pub(b)), ...[...this.remotes.values()].map((r) => this.pub(r))];
    const ids = new Set<string>();
    return {
      me: this.pub(this.me), ammo: this.ammo, reloading: this.reloadT > 0,
      deadFor: this.me.alive ? 0 : (performance.now() - this.deadAt) / 1000,
      players: players.map((p) => ({ ...p, team: this.teamOf(p.id) })).filter((p) => (ids.has(p.id) ? false : (ids.add(p.id), true))).sort((a, b) => b.kills - a.kills),
      feed: this.feed.filter((f) => performance.now() - f.t < 6000),
      peers: this.isHost ? this.conns.length : this.remotes.size, status: this.status,
      locked: typeof document !== "undefined" && !!this.el && document.pointerLockElement === this.el,
      loadout: this.loadout, slot: this.slot,
      bomb: this.bombUi(),
    };
  }

  destroy() {
    this.detach(); this.stopHello();
    this.send({ t: "leave", id: this.me.id });
    this.peer?.destroy();
  }
}

export { CHEATS };
