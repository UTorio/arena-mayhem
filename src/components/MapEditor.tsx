import CloudBar, { useCloudSession } from "@/components/CloudBar";
import { deleteFromCloud, publishMap } from "@/game/cloud";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CELL_EMPTY, CELL_FLOOR, CELL_HIGH, CELL_LOW, MAX_SPAWNS, MAX_ZONES, autoWallCells, blankBomb, blankMap, bombMissing, allMaps, isMapInCloud, loadMaps, mapIsPlayable,
  parseCells, saveMaps, stringifyCells, zoneLabel, type BombConfig, type CellType, type MapDef, type Zone,
} from "@/game/maps";

const PX = 16; // canvas pixels per metre
type Tool = CellType | "bomb" | "disarm" | "zone";
const TERRAIN: { id: CellType; label: string; hint: string; color: string }[] = [
  { id: CELL_FLOOR, label: "Floor", hint: "Walkable ground", color: "#8c8472" },
  { id: CELL_HIGH, label: "High wall", hint: "Too tall to jump", color: "#4f5a63" },
  { id: CELL_LOW, label: "Low wall", hint: "Can be jumped", color: "#8a6a45" },
  { id: CELL_EMPTY, label: "Erase", hint: "Right click also erases", color: "#0b0d11" },
];
const BOMB_COLOR = "#ff9b3b", DISARM_COLOR = "#3b9bff", ZONE_COLOR = "#ffd60a";
const BOMB_TOOLS: { id: Tool; label: string; hint: string; color: string }[] = [
  { id: "bomb", label: "Bomb team spawn", hint: "Click to place or remove", color: BOMB_COLOR },
  { id: "disarm", label: "Disarm team spawn", hint: "Click to place or remove", color: DISARM_COLOR },
  { id: "zone", label: "Bomb zone", hint: "Drag a rectangle", color: ZONE_COLOR },
];

export default function MapEditor({ onBack }: { onBack: () => void }) {
  const [maps, setMaps] = useState<MapDef[]>([]);
  const [map, setMap] = useState<MapDef>(() => blankMap());
  const [cells, setCells] = useState<Uint8Array>(() => parseCells(blankMap()));
  const [bomb, setBomb] = useState<BombConfig>(() => blankBomb());
  const [tool, setTool] = useState<Tool>(CELL_FLOOR);
  const [brush, setBrush] = useState(1);
  const [msg, setMsg] = useState("");
  const [dirty, setDirty] = useState(false);
  const [drag, setDrag] = useState<Zone | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const painting = useRef<CellType | null>(null);
  const zoneStart = useRef<{ i: number; j: number } | null>(null);
  const last = useRef<{ i: number; j: number } | null>(null);

  const session = useCloudSession();
  const [cloudNote, setCloudNote] = useState("");
  useEffect(() => { setMaps(allMaps()); }, []);

  const auto = useMemo(() => autoWallCells(cells, map.w, map.d), [cells, map.w, map.d]);

  // draw
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const ctx = c.getContext("2d"); if (!ctx) return;
    const { w, d } = map;
    ctx.fillStyle = "#0b0d11"; ctx.fillRect(0, 0, w * PX, d * PX);
    for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) {
      const v = cells[j * w + i]!;
      if (v === CELL_FLOOR) ctx.fillStyle = "#8c8472";
      else if (v === CELL_HIGH) ctx.fillStyle = "#4f5a63";
      else if (v === CELL_LOW) ctx.fillStyle = "#8a6a45";
      else if (auto.has((j + 1) * (w + 2) + (i + 1))) ctx.fillStyle = "#6b6f76";
      else continue;
      ctx.fillRect(i * PX, j * PX, PX, PX);
      if (v === CELL_HIGH) { ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(i * PX + 4, j * PX + 4, PX - 8, PX - 8); }
      if (v === CELL_LOW) { ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(i * PX + 4, j * PX + 4, PX - 8, PX - 8); }
      if (v === 0) { ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.beginPath(); ctx.moveTo(i * PX, j * PX + PX); ctx.lineTo(i * PX + PX, j * PX); ctx.stroke(); }
    }
    ctx.strokeStyle = "rgba(255,255,255,0.07)"; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 0; i <= w; i++) { ctx.moveTo(i * PX + 0.5, 0); ctx.lineTo(i * PX + 0.5, d * PX); }
    for (let j = 0; j <= d; j++) { ctx.moveTo(0, j * PX + 0.5); ctx.lineTo(w * PX, j * PX + 0.5); }
    ctx.stroke();
    // walls that stick out beyond the map edge can't be drawn: mark edges that need them
    ctx.strokeStyle = "#6b6f76"; ctx.lineWidth = 3; ctx.beginPath();
    for (let i = 0; i < w; i++) {
      if (cells[i]) { ctx.moveTo(i * PX, 1.5); ctx.lineTo(i * PX + PX, 1.5); }
      if (cells[(d - 1) * w + i]) { ctx.moveTo(i * PX, d * PX - 1.5); ctx.lineTo(i * PX + PX, d * PX - 1.5); }
    }
    for (let j = 0; j < d; j++) {
      if (cells[j * w]) { ctx.moveTo(1.5, j * PX); ctx.lineTo(1.5, j * PX + PX); }
      if (cells[j * w + w - 1]) { ctx.moveTo(w * PX - 1.5, j * PX); ctx.lineTo(w * PX - 1.5, j * PX + PX); }
    }
    ctx.stroke();
    // bomb zones, then spawns on top
    const drawZone = (z: Zone, label: string | null, dashed: boolean) => {
      ctx.fillStyle = "rgba(255,214,10,0.22)"; ctx.fillRect(z.x * PX, z.z * PX, z.w * PX, z.d * PX);
      ctx.strokeStyle = ZONE_COLOR; ctx.lineWidth = 2; ctx.setLineDash(dashed ? [5, 4] : []);
      ctx.strokeRect(z.x * PX + 1, z.z * PX + 1, z.w * PX - 2, z.d * PX - 2); ctx.setLineDash([]);
      if (label) {
        ctx.fillStyle = "#fff"; ctx.font = `bold ${Math.min(26, Math.max(12, Math.min(z.w, z.d) * PX * 0.7))}px sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.shadowColor = "#000"; ctx.shadowBlur = 4;
        ctx.fillText(label, (z.x + z.w / 2) * PX, (z.z + z.d / 2) * PX); ctx.shadowBlur = 0;
      }
    };
    bomb.zones.forEach((z, i) => drawZone(z, zoneLabel(i), false));
    if (drag) drawZone(drag, null, true);
    const spawn = (p: { x: number; z: number }, color: string, letter: string) => {
      ctx.fillStyle = color; ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc((p.x + 0.5) * PX, (p.z + 0.5) * PX, PX * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#000"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(letter, (p.x + 0.5) * PX, (p.z + 0.5) * PX + 1);
    };
    bomb.bombSpawns.forEach((p) => spawn(p, BOMB_COLOR, "B"));
    bomb.disarmSpawns.forEach((p) => spawn(p, DISARM_COLOR, "D"));
  }, [cells, auto, map, bomb, drag]);

  const cellAt = useCallback((e: React.PointerEvent) => {
    const c = cv.current; if (!c) return null;
    const r = c.getBoundingClientRect();
    return {
      i: Math.max(0, Math.min(map.w - 1, Math.floor(((e.clientX - r.left) / r.width) * map.w))),
      j: Math.max(0, Math.min(map.d - 1, Math.floor(((e.clientY - r.top) / r.height) * map.d))),
    };
  }, [map.w, map.d]);

  const paint = useCallback((e: React.PointerEvent, value: CellType) => {
    const at = cellAt(e); if (!at) return;
    const { i: ci, j: cj } = at;
    const from = last.current ?? { i: ci, j: cj };
    last.current = { i: ci, j: cj };
    const steps = Math.max(Math.abs(ci - from.i), Math.abs(cj - from.j), 1); // fill the gap when the mouse moves fast
    const half = Math.floor(brush / 2);
    setCells((prev) => {
      let next: Uint8Array | null = null;
      for (let s = 0; s <= steps; s++) {
        const pi = Math.round(from.i + ((ci - from.i) * s) / steps), pj = Math.round(from.j + ((cj - from.j) * s) / steps);
        for (let j = pj - half; j < pj - half + brush; j++) for (let i = pi - half; i < pi - half + brush; i++) {
          if (i < 0 || j < 0 || i >= map.w || j >= map.d || (next ?? prev)[j * map.w + i] === value) continue;
          next ??= prev.slice(); next[j * map.w + i] = value;
        }
      }
      return next ?? prev;
    });
    setDirty(true);
  }, [brush, map.w, map.d, cellAt]);

  const removeZone = (zi: number) => { setBomb((b) => ({ ...b, zones: b.zones.filter((_, k) => k !== zi) })); setDirty(true); }; // letters follow the order

  /** Remove the spawn or zone under a cell, if there is one. Returns whether something was removed. */
  const removeObjectAt = (i: number, j: number): boolean => {
    const bs = bomb.bombSpawns.findIndex((p) => p.x === i && p.z === j);
    if (bs >= 0) { setBomb({ ...bomb, bombSpawns: bomb.bombSpawns.filter((_, k) => k !== bs) }); setDirty(true); return true; }
    const ds = bomb.disarmSpawns.findIndex((p) => p.x === i && p.z === j);
    if (ds >= 0) { setBomb({ ...bomb, disarmSpawns: bomb.disarmSpawns.filter((_, k) => k !== ds) }); setDirty(true); return true; }
    const zi = bomb.zones.findIndex((z) => i >= z.x && i < z.x + z.w && j >= z.z && j < z.z + z.d);
    if (zi >= 0) { removeZone(zi); return true; }
    return false;
  };

  const placeSpawn = (kind: "bomb" | "disarm", i: number, j: number) => {
    const key = kind === "bomb" ? "bombSpawns" : "disarmSpawns";
    const list = bomb[key];
    if (list.some((p) => p.x === i && p.z === j)) { setBomb({ ...bomb, [key]: list.filter((p) => !(p.x === i && p.z === j)) }); setDirty(true); return; }
    if (cells[j * map.w + i] !== CELL_FLOOR) { setMsg("Spawns go on plain floor."); return; }
    if (list.length >= MAX_SPAWNS) { setMsg(`At most ${MAX_SPAWNS} spawns per team.`); return; }
    setBomb({ ...bomb, [key]: [...list, { x: i, z: j }] }); setDirty(true); setMsg("");
  };

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const at = cellAt(e); if (!at) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    last.current = null;
    if (e.button === 2) { // right click: delete a spawn/zone first, otherwise erase terrain
      if (removeObjectAt(at.i, at.j)) return;
      painting.current = CELL_EMPTY; paint(e, CELL_EMPTY); return;
    }
    if (tool === "bomb" || tool === "disarm") { placeSpawn(tool, at.i, at.j); return; }
    if (tool === "zone") {
      if (bomb.zones.length >= MAX_ZONES) { setMsg(`At most ${MAX_ZONES} zones.`); return; }
      zoneStart.current = { i: at.i, j: at.j }; setDrag({ x: at.i, z: at.j, w: 1, d: 1 }); return;
    }
    painting.current = tool; paint(e, tool);
  };
  const onMove = (e: React.PointerEvent) => {
    if (zoneStart.current) {
      const at = cellAt(e), s = zoneStart.current; if (!at) return;
      setDrag({ x: Math.min(s.i, at.i), z: Math.min(s.j, at.j), w: Math.abs(at.i - s.i) + 1, d: Math.abs(at.j - s.j) + 1 });
    } else if (painting.current !== null) paint(e, painting.current);
  };
  const onUp = () => {
    painting.current = null; last.current = null;
    if (zoneStart.current && drag) { setBomb((b) => ({ ...b, zones: [...b.zones, drag].slice(0, MAX_ZONES) })); setDirty(true); }
    zoneStart.current = null; setDrag(null);
  };

  const fill = (v: CellType) => { setCells(new Uint8Array(map.w * map.d).fill(v)); setDirty(true); };

  const hasBombData = bomb.bombSpawns.length + bomb.disarmSpawns.length + bomb.zones.length > 0;
  const current = (): MapDef => {
    // spawns must stand on plain floor, which may have changed since they were placed
    const onFloor = (p: { x: number; z: number }) => cells[p.z * map.w + p.x] === CELL_FLOOR;
    const b = { ...bomb, bombSpawns: bomb.bombSpawns.filter(onFloor), disarmSpawns: bomb.disarmSpawns.filter(onFloor) };
    const { bomb: _old, ...rest } = map; void _old;
    return { ...rest, cells: stringifyCells(cells), ...(hasBombData ? { bomb: b } : {}) };
  };
  const save = () => {
    const m = current();
    if (!mapIsPlayable(m)) { setMsg("Add at least one floor tile to spawn on."); return; }
    const dropped = bomb.bombSpawns.length + bomb.disarmSpawns.length - ((m.bomb?.bombSpawns.length ?? 0) + (m.bomb?.disarmSpawns.length ?? 0));
    // this device's own list only: maps that come from the cloud are not copied here unless they were edited
    const local = loadMaps();
    saveMaps(local.some((x) => x.id === m.id) ? local.map((x) => (x.id === m.id ? m : x)) : [...local, m]);
    setMaps(allMaps()); setMap(m); if (m.bomb) setBomb(m.bomb); setDirty(false);
    setMsg(dropped > 0 ? `Saved. ${dropped} spawn(s) removed because they were no longer on floor.` : "Saved.");
  };
  const open = (m: MapDef) => { setMap(m); setCells(parseCells(m)); setBomb(m.bomb ?? blankBomb()); setDirty(false); setMsg(""); };
  const create = () => { const m = blankMap(); open(m); setDirty(true); };
  const duplicate = () => { const m = { ...current(), id: blankMap().id, name: map.name + " copy" }; open(m); setDirty(true); };
  const remove = (id: string) => {
    saveMaps(loadMaps().filter((x) => x.id !== id)); setMaps(allMaps());
    if (id === map.id) create();
  };

  const cloudAction = async (what: "publish" | "delete") => {
    setCloudNote(what === "publish" ? "Publishing..." : "Deleting...");
    try {
      if (what === "publish") {
        const m = current();
        if (!mapIsPlayable(m)) { setCloudNote("Add at least one floor tile first."); return; }
        await publishMap(m); setMap(m); setDirty(false); setMaps(allMaps()); setCloudNote(`Published "${m.name}" for everyone.`);
      } else { await deleteFromCloud("maps", map.id); setMaps(allMaps()); setCloudNote("Deleted from the cloud."); }
    } catch (e) { setCloudNote(e instanceof Error ? e.message : "Cloud error"); }
  };

  const floorCount = useMemo(() => cells.reduce((n, v) => n + (v === CELL_FLOOR ? 1 : 0), 0), [cells]);
  const missing = bombMissing({ ...map, bomb });
  const setTime = (key: "plantWindow" | "fuse", v: number) => { if (Number.isFinite(v)) { setBomb((b) => ({ ...b, [key]: v })); setDirty(true); } };

  const toolButton = ({ id, label, hint, color }: { id: Tool; label: string; hint: string; color: string }) => (
    <button key={String(id)} onClick={() => setTool(id)} title={hint}
      className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm ${tool === id ? "border-primary bg-primary/10" : "border-border hover:border-muted-foreground"}`}>
      <span className="inline-block h-4 w-4 rounded-sm border border-white/20" style={{ background: color }} />
      <span className="font-bold">{label}</span><span className="ml-auto text-[10px] text-muted-foreground">{hint}</span>
    </button>
  );

  return (
    <main className="min-h-screen bg-background text-foreground p-4 sm:p-6">
      <div className="mx-auto max-w-[1100px]">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-bold">Map <span className="text-primary">editor</span></h1>
          <button onClick={() => { if (!dirty || confirm("Leave without saving?")) onBack(); }} className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary hover:text-primary">Back</button>
        </div>
        <CloudBar />
        <p className="mt-2 text-sm text-muted-foreground">Top-down view, 1 square = 1 m. Any square next to a floor that has no floor gets a wall by itself. Pick your map in the lobby when you host.</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div>
            <div className="overflow-auto rounded-lg border border-border bg-card p-2">
              <canvas ref={cv} width={map.w * PX} height={map.d * PX} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                onContextMenu={(e) => e.preventDefault()} className="block max-w-full touch-none cursor-crosshair" style={{ imageRendering: "pixelated" }} aria-label="Map canvas" />
            </div>
            <p className="mt-2 font-mono text-xs text-muted-foreground">{floorCount} floor tiles · grey squares with a diagonal line are automatic walls · right click removes a spawn or zone</p>
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">{TERRAIN.map(toolButton)}</div>
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Brush size: {brush}</span>
              <input type="range" min={1} max={7} step={2} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="mt-1 w-full accent-[var(--primary)]" />
            </label>
            <div className="flex gap-2 text-xs">
              <button onClick={() => fill(CELL_FLOOR)} className="flex-1 rounded-md border border-border px-2 py-1.5 hover:border-primary">Fill with floor</button>
              <button onClick={() => fill(CELL_EMPTY)} className="flex-1 rounded-md border border-border px-2 py-1.5 hover:border-destructive">Clear</button>
            </div>

            <section className="space-y-2 rounded-lg border border-border bg-card p-3">
              <h2 className="font-mono text-xs tracking-widest text-muted-foreground">BOMB MODE</h2>
              {BOMB_TOOLS.map(toolButton)}
              <p className="font-mono text-[11px] text-muted-foreground">Spawns: {bomb.bombSpawns.length} bomb · {bomb.disarmSpawns.length} disarm</p>
              <div className="space-y-1">
                {bomb.zones.map((z, i) => (
                  <div key={i} className="flex items-center gap-2 rounded-md border border-border px-2 py-1 text-sm">
                    <span className="font-bold" style={{ color: ZONE_COLOR }}>Zone {zoneLabel(i)}</span>
                    <span className="text-xs text-muted-foreground">{z.w}×{z.d}</span>
                    <button onClick={() => removeZone(i)} className="ml-auto text-xs text-muted-foreground hover:text-destructive">Delete</button>
                  </div>
                ))}
                {bomb.zones.length === 0 && <p className="text-xs text-muted-foreground">No zones yet.</p>}
              </div>
              <label className="block text-xs text-muted-foreground">Time to plant (seconds)
                <input type="number" min={10} max={600} step={5} value={bomb.plantWindow} onChange={(e) => setTime("plantWindow", Number(e.target.value))}
                  className="mt-0.5 w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono text-sm text-foreground" />
              </label>
              <label className="block text-xs text-muted-foreground">Bomb timer after planting (seconds)
                <input type="number" min={5} max={180} step={1} value={bomb.fuse} onChange={(e) => setTime("fuse", Number(e.target.value))}
                  className="mt-0.5 w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono text-sm text-foreground" />
              </label>
              <p className={`text-xs ${missing.length ? "text-muted-foreground" : "text-primary"}`}>
                {missing.length ? `Bomb mode needs ${missing.join(", ")}.` : "Ready for bomb mode."}
              </p>
            </section>

            <div className="space-y-2 rounded-lg border border-border bg-card p-3">
              <input value={map.name} onChange={(e) => { setMap({ ...map, name: e.target.value.slice(0, 32) }); setDirty(true); }} aria-label="Map name"
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 outline-hidden focus:border-primary" />
              <div className="flex gap-2">
                <button onClick={save} className="flex-1 rounded-md bg-primary px-3 py-2 font-bold text-primary-foreground hover:brightness-110">Save{dirty ? " *" : ""}</button>
                <button onClick={duplicate} className="rounded-md border border-border px-3 py-2 text-sm hover:border-primary">Copy</button>
              </div>
              {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
              {session && (
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2 text-xs">
                  <button onClick={() => void cloudAction("publish")} className="rounded-md bg-primary px-3 py-1.5 font-bold text-primary-foreground hover:brightness-110">Publish to cloud</button>
                  {isMapInCloud(map.id) && <button onClick={() => { if (confirm(`Delete "${map.name}" for everyone?`)) void cloudAction("delete"); }} className="rounded-md border border-border px-3 py-1.5 hover:border-destructive hover:text-destructive">Delete from cloud</button>}
                  {cloudNote && <span className="basis-full text-muted-foreground">{cloudNote}</span>}
                </div>
              )}
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between font-mono text-xs tracking-widest text-muted-foreground">
                <span>MAPS</span><button onClick={create} className="text-primary hover:underline">+ New</button>
              </div>
              <div className="space-y-1">
                {maps.length === 0 && <p className="text-xs text-muted-foreground">None saved yet.</p>}
                {maps.map((m) => (
                  <div key={m.id} className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${m.id === map.id ? "border-primary" : "border-border"}`}>
                    <button className="min-w-0 flex-1 truncate text-left hover:text-primary" onClick={() => { if (!dirty || confirm("Discard unsaved changes?")) open(m); }}>{m.name}</button>
                    {isMapInCloud(m.id) && <span className="text-[10px] text-muted-foreground">CLOUD</span>}
                    {loadMaps().some((x) => x.id === m.id) && (
                      <button className="text-xs text-muted-foreground hover:text-destructive" onClick={() => { if (confirm(isMapInCloud(m.id) ? `Drop your local edits of "${m.name}"?` : `Delete "${m.name}"?`)) remove(m.id); }}>{isMapInCloud(m.id) ? "Reset" : "Delete"}</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
