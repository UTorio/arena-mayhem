import { useEffect, useRef, useState } from "react";
import { Game, type UiSnapshot } from "@/game/game";
import { CHEATS, type CheatId } from "@/game/engine";
import { DEFAULT_LOADOUT, SLOTS, SLOT_LABEL, FIRE_LABEL, getWeapon, loadWeapons, validLoadout, weaponsInSlot, type Loadout, type WeaponSlot } from "@/game/weapons";
import { CLASSIC_ID, getSelectedMapId, loadMaps, selectedMap, setSelectedMapId, type MapDef } from "@/game/maps";
import MapEditor from "@/components/MapEditor";
import WeaponEditor from "@/components/WeaponEditor";

function randomCode() {
  return Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
}

export default function GameApp() {
  const [phase, setPhase] = useState<"lobby" | "game" | "maps" | "weapons">("lobby");
  useState(() => { loadWeapons(); }); // saved weapon edits, before anything reads the weapon list
  const [maps, setMaps] = useState<MapDef[]>(() => loadMaps());
  const [mapId, setMapId] = useState(() => (loadMaps().some((m) => m.id === getSelectedMapId()) ? getSelectedMapId() : CLASSIC_ID));
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [bots, setBots] = useState(3);
  const [error, setError] = useState("");
  const gameRef = useRef<Game | null>(null);
  const [lobbyCode, setLobbyCode] = useState("");

  const begin = (mode: "host" | "join") => {
    setError("");
    const c = mode === "host" ? randomCode() : code.trim().toUpperCase();
    if (mode === "join" && c.length < 3) { setError("Enter a lobby code"); return; }
    const g = new Game(name.trim() || "Player" + Math.floor(Math.random() * 999));
    if (mode === "host") g.setMap(selectedMap()); // joiners receive the host's map instead
    g.onError = (e) => setError(e);
    gameRef.current = g;
    setLobbyCode(c);
    void g.start(mode, c, mode === "host" ? bots : 0);
    setPhase("game");
  };

  const leave = () => { gameRef.current?.destroy(); gameRef.current = null; setPhase("lobby"); };

  if (phase === "maps") return <MapEditor onBack={() => { setMaps(loadMaps()); setPhase("lobby"); }} />;
  if (phase === "weapons") return <WeaponEditor onBack={() => setPhase("lobby")} />;
  if (phase === "game" && gameRef.current) return <Arena game={gameRef.current} code={lobbyCode} error={error} onLeave={leave} />;

  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6 scanlines">
      <div className="w-full max-w-md">
        <p className="font-mono text-xs tracking-[0.3em] text-primary">PEER-TO-PEER // FREE FOR ALL</p>
        <h1 className="mt-2 font-display text-6xl font-bold leading-none">HACK<span className="text-primary">MATCH</span></h1>
        <p className="mt-3 text-muted-foreground">The FFA shooter where cheating isn't banned. It's the loadout.</p>
        <div className="mt-8 space-y-4 rounded-lg border border-border bg-card p-6">
          <label className="block">
            <span className="text-xs font-mono text-muted-foreground">CALLSIGN</span>
            <input value={name} onChange={(e) => setName(e.target.value.slice(0, 16))} placeholder="Your name"
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 outline-hidden focus:border-primary" />
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
            <label className="block">
              <span className="text-xs font-mono text-muted-foreground">BOTS IN YOUR LOBBY: {bots}</span>
              <input type="range" min={0} max={6} value={bots} onChange={(e) => setBots(Number(e.target.value))} className="mt-2 w-full accent-[var(--primary)]" />
            </label>
            <button onClick={() => begin("host")} className="rounded-md bg-primary px-5 py-2 font-bold text-primary-foreground hover:brightness-110">Create lobby</button>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground"><div className="h-px flex-1 bg-border" />OR<div className="h-px flex-1 bg-border" /></div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="LOBBY CODE" aria-label="Lobby code"
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono tracking-widest outline-hidden focus:border-primary" />
            <button onClick={() => begin("join")} className="rounded-md border border-primary px-5 py-2 font-bold text-primary hover:bg-primary/10">Join</button>
          </div>
          <label className="block">
            <span className="text-xs font-mono text-muted-foreground">MAP WHEN YOU HOST (JOINERS PLAY THE HOST'S MAP)</span>
            <select value={mapId} onChange={(e) => { setMapId(e.target.value); setSelectedMapId(e.target.value); }}
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2">
              <option value={CLASSIC_ID}>Classic arena</option>
              {maps.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button onClick={() => setPhase("maps")} className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary hover:text-primary">Map editor</button>
          <button onClick={() => setPhase("weapons")} className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary hover:text-primary">Weapon editor</button>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">WASD move · Space jump · Mouse look · Left click shoot · Right click aim down sights · R reload · 1-3 switch weapon · Tab scoreboard</p>
      </div>
    </main>
  );
}

function Arena({ game, code, error, onLeave }: { game: Game; code: string; error: string; onLeave: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<UiSnapshot>(() => game.snapshot());
  const [loadout, setLoadout] = useState<Loadout>(() => validLoadout(DEFAULT_LOADOUT));
  const [cheats, setCheats] = useState<CheatId[]>(["esp"]);
  const [board, setBoard] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    game.run(el);
    const kd = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "Tab") { e.preventDefault(); setBoard(true); }
      if (e.key === " ") { e.preventDefault(); if (!e.repeat) game.pressJump(); }
      if (!e.repeat && (e.key === "1" || e.key === "2" || e.key === "3")) game.switchSlot(Number(e.key));
      game.keys.add(e.key.toLowerCase());
    };
    const ku = (e: KeyboardEvent) => { if (e.key === "Tab") setBoard(false); game.keys.delete(e.key.toLowerCase()); };
    const mm = (e: MouseEvent) => game.look(e.movementX, e.movementY);
    const md = (e: MouseEvent) => {
      if (!game.me.alive || !el.contains(e.target as Node)) return;
      if (document.pointerLockElement !== el) { el.requestPointerLock(); return; }
      if (e.button === 0) game.setFire(true);
      if (e.button === 2) game.adsDown = true;
    };
    const mu = (e: MouseEvent) => { if (e.button === 0) game.setFire(false); if (e.button === 2) game.adsDown = false; };
    const cm = (e: MouseEvent) => e.preventDefault();
    const blur = () => { game.keys.clear(); game.setFire(false); game.adsDown = false; };
    window.addEventListener("keydown", kd); window.addEventListener("keyup", ku); window.addEventListener("contextmenu", cm);
    window.addEventListener("mousemove", mm); window.addEventListener("mousedown", md); window.addEventListener("mouseup", mu); window.addEventListener("blur", blur);
    const iv = setInterval(() => setSnap(game.snapshot()), 150);
    return () => {
      clearInterval(iv); game.detach();
      window.removeEventListener("keydown", kd); window.removeEventListener("keyup", ku); window.removeEventListener("contextmenu", cm);
      window.removeEventListener("mousemove", mm); window.removeEventListener("mousedown", md); window.removeEventListener("mouseup", mu); window.removeEventListener("blur", blur);
    };
  }, [game]);

  const W = getWeapon(snap.me.weapon);
  const canSpawn = !snap.me.alive && (snap.me.deaths === 0 || snap.deadFor > 2);
  const toggle = (c: CheatId) => setCheats((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]));

  return (
    <div className="fixed inset-0 overflow-hidden bg-background text-foreground select-none">
      <div ref={boxRef} className="absolute inset-0" />
      {snap.me.alive && !snap.locked && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 text-center font-display text-2xl font-bold drop-shadow">Click to look around</div>
      )}
      <div className="pointer-events-none absolute left-4 top-4 space-y-1 font-mono text-xs">
        <div className="pointer-events-auto flex items-center gap-2">
          <span className="rounded bg-card/80 px-2 py-1">LOBBY <b className="text-primary">{code}</b></span>
          <button onClick={() => { void navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
            className="rounded bg-card/80 px-2 py-1 hover:text-primary">{copied ? "Copied" : "Copy code"}</button>
          <button onClick={onLeave} className="rounded bg-card/80 px-2 py-1 hover:text-destructive">Leave</button>
        </div>
        <div className="rounded bg-card/80 px-2 py-1 w-fit">{snap.status} · {snap.players.length} in match</div>
        {error && <div className="rounded bg-destructive/80 px-2 py-1 w-fit">{error}</div>}
      </div>
      <div className="pointer-events-none absolute right-4 top-4 space-y-1 text-right font-mono text-xs">
        {snap.feed.map((f, i) => <div key={i + f.text} className="rounded bg-card/80 px-2 py-1">{f.text}</div>)}
      </div>
      {snap.me.alive && (
        <div className="pointer-events-none absolute bottom-4 left-4 flex items-end gap-4">
          <div className="rounded-lg bg-card/85 p-3">
            <div className="font-mono text-xs text-muted-foreground">HEALTH</div>
            <div className="font-display text-4xl font-bold">{Math.max(0, Math.round(snap.me.hp))}</div>
            <div className="mt-1 h-1.5 w-40 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${Math.max(0, snap.me.hp)}%` }} /></div>
          </div>
          <div className="rounded-lg bg-card/85 p-3">
            <div className="font-mono text-xs text-muted-foreground">{W.name.toUpperCase()}</div>
            <div className="font-display text-4xl font-bold">{W.melee || snap.me.cheats.includes("infammo") ? "∞" : snap.reloading ? "..." : `${snap.ammo}/${W.mag}`}</div>
          </div>
          <div className="rounded-lg bg-card/85 p-2 font-mono text-xs">
            {SLOTS.map((sl, i) => (
              <div key={sl} className={`flex gap-2 px-1 py-0.5 ${snap.slot === sl ? "text-primary" : "text-muted-foreground"}`}>
                <span>{i + 1}</span><span className={snap.slot === sl ? "font-bold" : ""}>{getWeapon(snap.loadout[sl]).name}</span>
              </div>
            ))}
          </div>
          {snap.me.cheats.length > 0 && (
            <div className="max-w-xs rounded-lg bg-card/85 p-3 font-mono text-[10px] text-primary">
              {snap.me.cheats.map((c) => CHEATS.find((x) => x.id === c)?.name).join(" · ")}
            </div>
          )}
        </div>
      )}
      {(board || !snap.me.alive) && (
        <div className={`absolute ${snap.me.alive ? "left-1/2 top-20 -translate-x-1/2" : "right-4 top-28"} w-80 rounded-lg border border-border bg-card/95 p-3 text-sm`}>
          <div className="mb-2 font-mono text-xs text-muted-foreground">SCOREBOARD</div>
          {snap.players.map((p) => (
            <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-0.5">
              <span className="truncate"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />{p.name}{p.id === snap.me.id ? " (you)" : ""}{p.bot ? " [bot]" : ""}
                {p.cheats.length > 0 && <span className="ml-1 text-[10px] text-destructive">{p.cheats.length} hacks</span>}</span>
              <span className="font-mono">{p.kills} / {p.deaths}</span>
            </div>
          ))}
        </div>
      )}
      {!snap.me.alive && (
        <div className="absolute inset-y-0 left-0 flex w-full max-w-xl flex-col overflow-y-auto bg-background/90 p-6 backdrop-blur-sm">
          <h2 className="font-display text-4xl font-bold">{snap.me.deaths === 0 ? "Gear up" : <span className="text-destructive">You died</span>}</h2>
          {(["primary", "secondary"] as WeaponSlot[]).map((slot) => (
            <div key={slot}>
              <h3 className="mt-5 font-mono text-xs tracking-widest text-muted-foreground">{SLOT_LABEL[slot].toUpperCase()} · KEY {slot === "primary" ? 1 : 2}</h3>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {weaponsInSlot(slot).map((w) => (
                  <button key={w.id} onClick={() => setLoadout((l) => ({ ...l, [slot]: w.id }))}
                    className={`rounded-md border p-2 text-left ${loadout[slot] === w.id ? "border-primary bg-primary/10" : "border-border hover:border-muted-foreground"}`}>
                    <div className="font-bold">{w.name}</div>
                    <div className="text-xs text-muted-foreground">{w.desc}</div>
                    <div className="mt-1 font-mono text-[10px] text-muted-foreground">{w.dmg} dmg · {FIRE_LABEL[w.fireMode]}</div>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="mt-3 text-xs text-muted-foreground">Key 3 is your knife, always equipped.</p>
          <div className="mt-5 flex items-center justify-between">
            <h3 className="font-mono text-xs tracking-widest text-muted-foreground">CHEATS</h3>
            <div className="flex gap-3 text-xs">
              <button onClick={() => setCheats(CHEATS.map((c) => c.id))} className="text-primary hover:underline">Enable all</button>
              <button onClick={() => setCheats([])} className="text-muted-foreground hover:underline">Play clean</button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {CHEATS.map((c) => {
              const on = cheats.includes(c.id);
              return (
                <button key={c.id} role="switch" aria-checked={on} onClick={() => toggle(c.id)}
                  className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border px-3 py-2 text-left ${on ? "border-primary bg-primary/10" : "border-border"}`}>
                  <span className="min-w-0"><span className="block text-sm font-bold">{c.name}</span><span className="block truncate text-xs text-muted-foreground">{c.desc}</span></span>
                  <span className={`h-5 w-9 shrink-0 rounded-full p-0.5 ${on ? "bg-primary" : "bg-muted"}`}><span className={`block h-4 w-4 rounded-full bg-background transition-transform ${on ? "translate-x-4" : ""}`} /></span>
                </button>
              );
            })}
          </div>
          <button disabled={!canSpawn} onClick={() => game.spawn(validLoadout(loadout), cheats)}
            className="mt-6 rounded-md bg-primary py-3 font-display text-xl font-bold text-primary-foreground disabled:opacity-40">
            {canSpawn ? "Spawn" : `Respawn in ${Math.max(0, 2 - snap.deadFor).toFixed(1)}s`}
          </button>
        </div>
      )}
    </div>
  );
}
