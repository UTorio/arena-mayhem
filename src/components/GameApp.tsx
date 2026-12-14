import { useEffect, useRef, useState } from "react";
import { syncCloud } from "@/game/cloud";
import { Game, type GameMode, type UiSnapshot } from "@/game/game";
import { TEAM_COLORS, TEAM_NAMES } from "@/game/bomb";
import { CHEATS, type CheatId } from "@/game/engine";
import { DEFAULT_LOADOUT, SLOTS, SLOT_LABEL, FIRE_LABEL, getWeapon, loadWeapons, validLoadout, weaponsInSlot, type Loadout, type WeaponSlot } from "@/game/weapons";
import { CLASSIC_ID, bombReady, allMaps, getSelectedMapId, selectedMap, setSelectedMapId, type MapDef } from "@/game/maps";
import MapEditor from "@/components/MapEditor";
import WeaponEditor from "@/components/WeaponEditor";

function randomCode() {
  return Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
}

export default function GameApp() {
  const [phase, setPhase] = useState<"lobby" | "game" | "maps" | "weapons">("lobby");
  useState(() => { loadWeapons(); }); // saved weapon edits, before anything reads the weapon list
  // shared weapons and maps from the cloud; if it can't be reached the game just uses what is on this device
  useEffect(() => { void syncCloud().then((ok) => { if (ok) { setMaps(allMaps()); setCloudTick((n) => n + 1); } }); }, []);
  const [, setCloudTick] = useState(0);
  const [maps, setMaps] = useState<MapDef[]>(() => allMaps());
  const [mapId, setMapId] = useState(() => (allMaps().some((m) => m.id === getSelectedMapId()) ? getSelectedMapId() : CLASSIC_ID));
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [bots, setBots] = useState(3);
  const [gameMode, setGameMode] = useState<GameMode>("ffa");
  const [error, setError] = useState("");
  const gameRef = useRef<Game | null>(null);
  const [lobbyCode, setLobbyCode] = useState("");

  const begin = (mode: "host" | "join") => {
    setError("");
    const c = mode === "host" ? randomCode() : code.trim().toUpperCase();
    if (mode === "join" && c.length < 3) { setError("Enter a lobby code"); return; }
    const g = new Game(name.trim() || "Player" + Math.floor(Math.random() * 999));
    if (mode === "host") {
      const def = selectedMap();
      if (gameMode === "bomb" && !bombReady(def)) { setError("Pick a map with bomb spawns and zones for bomb mode"); return; }
      g.setMap(def); // joiners receive the host's map and mode instead
      g.setMode(gameMode);
    }
    g.onError = (e) => setError(e);
    gameRef.current = g;
    setLobbyCode(c);
    void g.start(mode, c, mode === "host" && gameMode === "ffa" ? bots : 0);
    setPhase("game");
  };

  const leave = () => { gameRef.current?.destroy(); gameRef.current = null; setPhase("lobby"); };

  if (phase === "maps") return <MapEditor onBack={() => { setMaps(allMaps()); setPhase("lobby"); }} />;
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
          <label className="block">
            <span className="text-xs font-mono text-muted-foreground">GAME MODE WHEN YOU HOST</span>
            <select value={gameMode} onChange={(e) => {
              const m = e.target.value as GameMode; setGameMode(m);
              const ok = m === "ffa" ? true : maps.some((x) => x.id === mapId && bombReady(x));
              if (!ok) { const first = maps.find((x) => bombReady(x)); if (first) { setMapId(first.id); setSelectedMapId(first.id); } }
            }} aria-label="Game mode"
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2">
              <option value="ffa">Free for all</option>
              <option value="bomb">Bomb: plant and defuse (teams, no bots)</option>
            </select>
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
            {gameMode === "ffa" ? (
              <label className="block">
                <span className="text-xs font-mono text-muted-foreground">BOTS IN YOUR LOBBY: {bots}</span>
                <input type="range" min={0} max={6} value={bots} onChange={(e) => setBots(Number(e.target.value))} className="mt-2 w-full accent-[var(--primary)]" />
              </label>
            ) : (
              <p className="text-xs text-muted-foreground">
                {bombReady(selectedMap()) ? "Teams are balanced automatically and swap sides every round." : "The chosen map needs bomb spawns, disarm spawns and a zone (map editor)."}
              </p>
            )}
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
              {maps.filter((m) => gameMode === "ffa" || bombReady(m)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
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
  const bomb = snap.bomb;
  // in bomb mode the game spawns you by itself at every round start with whatever is picked here
  useEffect(() => { game.bombGear = { loadout: validLoadout(loadout), cheats }; }, [game, loadout, cheats]);
  const canSpawn = !bomb && !snap.me.alive && (snap.me.deaths === 0 || snap.deadFor > 2);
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
      {bomb && (
        <div className="pointer-events-none absolute inset-x-0 top-3 flex flex-col items-center gap-1 font-mono">
          <div className="flex items-center gap-3 rounded bg-card/85 px-4 py-1.5">
            <span className="font-bold" style={{ color: TEAM_COLORS[0] }}>{TEAM_NAMES[0]} {bomb.scores[0]}</span>
            <span className="font-display text-2xl font-bold tabular-nums" style={{ color: bomb.phase === "planted" ? "#ff4040" : undefined }}>
              {bomb.waiting ? "--" : `${Math.floor(bomb.left / 60)}:${String(Math.floor(bomb.left % 60)).padStart(2, "0")}`}
            </span>
            <span className="font-bold" style={{ color: TEAM_COLORS[1] }}>{bomb.scores[1]} {TEAM_NAMES[1]}</span>
          </div>
          <div className="rounded bg-card/85 px-3 py-0.5 text-xs">
            {bomb.waiting ? "Waiting for players on both teams"
              : bomb.phase === "freeze" ? `Round ${bomb.roundNo} · get ready`
              : bomb.phase === "planted" ? `BOMB PLANTED AT ${bomb.planted}`
              : bomb.phase === "ended" ? "" : `Round ${bomb.roundNo}`}
            {bomb.role && !bomb.waiting && bomb.phase !== "ended" && <span className="ml-2 text-primary">{bomb.role === "bomb" ? "You plant the bomb" : "You defend"}</span>}
          </div>
          {bomb.phase === "ended" && (
            <div className="rounded bg-card/90 px-6 py-3 text-center">
              <div className="font-display text-3xl font-bold" style={{ color: bomb.winner === -1 ? undefined : TEAM_COLORS[bomb.winner] }}>
                {bomb.matchOver ? `${bomb.winner === -1 ? "" : TEAM_NAMES[bomb.winner]} win the match` : `${bomb.winner === -1 ? "" : TEAM_NAMES[bomb.winner]} win the round`}
              </div>
              <div className="text-xs text-muted-foreground">{bomb.reason}</div>
            </div>
          )}
        </div>
      )}
      {bomb && snap.me.alive && (
        <div className="pointer-events-none absolute inset-x-0 bottom-28 flex flex-col items-center gap-2 font-mono text-sm">
          {bomb.channel ? (
            <>
              <div>{bomb.channel.kind === "plant" ? "Planting..." : "Defusing..."}</div>
              <div className="h-2 w-56 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${Math.min(100, bomb.channel.p * 100)}%` }} /></div>
            </>
          ) : bomb.carrier && bomb.phase === "live" ? (
            <div className="rounded bg-card/85 px-3 py-1">{bomb.zone ? `Hold E to plant at ${bomb.zone}` : "You carry the bomb: reach a zone (A, B...)"}</div>
          ) : bomb.phase === "planted" && bomb.role === "disarm" ? (
            <div className="rounded bg-card/85 px-3 py-1">Stand next to the bomb and hold E to defuse</div>
          ) : null}
        </div>
      )}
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
              <span className="truncate"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.team != null ? TEAM_COLORS[p.team] : p.color }} />{p.name}{p.id === snap.me.id ? " (you)" : ""}{p.bot ? " [bot]" : ""}
                {p.cheats.length > 0 && <span className="ml-1 text-[10px] text-destructive">{p.cheats.length} hacks</span>}</span>
              <span className="font-mono">{p.kills} / {p.deaths}</span>
            </div>
          ))}
        </div>
      )}
      {!snap.me.alive && (
        <div className="absolute inset-y-0 left-0 flex w-full max-w-xl flex-col overflow-y-auto bg-background/90 p-6 backdrop-blur-sm">
          <h2 className="font-display text-4xl font-bold">{bomb ? (snap.me.deaths === 0 ? "Gear up" : <span className="text-destructive">Out for this round</span>) : snap.me.deaths === 0 ? "Gear up" : <span className="text-destructive">You died</span>}</h2>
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
          {bomb ? (
            <p className="mt-6 rounded-md border border-border py-3 text-center font-mono text-sm text-muted-foreground">
              {bomb.waiting ? "Waiting for players on both teams..." : "You spawn automatically when the next round starts with this gear."}
            </p>
          ) : (
            <button disabled={!canSpawn} onClick={() => game.spawn(validLoadout(loadout), cheats)}
              className="mt-6 rounded-md bg-primary py-3 font-display text-xl font-bold text-primary-foreground disabled:opacity-40">
              {canSpawn ? "Spawn" : `Respawn in ${Math.max(0, 2 - snap.deadFor).toFixed(1)}s`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
