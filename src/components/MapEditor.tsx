import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CELL_EMPTY, CELL_FLOOR, CELL_HIGH, CELL_LOW, autoWallCells, blankMap, loadMaps, mapIsPlayable, parseCells, saveMaps, stringifyCells,
  type CellType, type MapDef,
} from "@/game/maps";

const PX = 16; // canvas pixels per metre
const TOOLS: { id: CellType; label: string; hint: string; color: string }[] = [
  { id: CELL_FLOOR, label: "Floor", hint: "Walkable ground", color: "#8c8472" },
  { id: CELL_HIGH, label: "High wall", hint: "Too tall to jump", color: "#4f5a63" },
  { id: CELL_LOW, label: "Low wall", hint: "Can be jumped", color: "#8a6a45" },
  { id: CELL_EMPTY, label: "Erase", hint: "Right click also erases", color: "#0b0d11" },
];

export default function MapEditor({ onBack }: { onBack: () => void }) {
  const [maps, setMaps] = useState<MapDef[]>([]);
  const [map, setMap] = useState<MapDef>(() => blankMap());
  const [cells, setCells] = useState<Uint8Array>(() => parseCells(blankMap()));
  const [tool, setTool] = useState<CellType>(CELL_FLOOR);
  const [brush, setBrush] = useState(1);
  const [msg, setMsg] = useState("");
  const [dirty, setDirty] = useState(false);
  const cv = useRef<HTMLCanvasElement>(null);
  const painting = useRef<CellType | null>(null);

  useEffect(() => { setMaps(loadMaps()); }, []);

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
  }, [cells, auto, map]);

  const last = useRef<{ i: number; j: number } | null>(null);
  const paint = useCallback((e: React.PointerEvent, value: CellType) => {
    const c = cv.current; if (!c) return;
    const r = c.getBoundingClientRect();
    const ci = Math.floor(((e.clientX - r.left) / r.width) * map.w), cj = Math.floor(((e.clientY - r.top) / r.height) * map.d);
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
  }, [brush, map.w, map.d]);

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    painting.current = e.button === 2 ? CELL_EMPTY : tool;
    last.current = null;
    paint(e, painting.current);
  };
  const onMove = (e: React.PointerEvent) => { if (painting.current !== null) paint(e, painting.current); };
  const onUp = () => { painting.current = null; last.current = null; };

  const fill = (v: CellType) => { setCells(new Uint8Array(map.w * map.d).fill(v)); setDirty(true); };

  const current = (): MapDef => ({ ...map, cells: stringifyCells(cells) });
  const save = () => {
    const m = current();
    if (!mapIsPlayable(m)) { setMsg("Add at least one floor tile to spawn on."); return; }
    const next = maps.some((x) => x.id === m.id) ? maps.map((x) => (x.id === m.id ? m : x)) : [...maps, m];
    saveMaps(next); setMaps(next); setMap(m); setDirty(false); setMsg("Saved.");
  };
  const open = (m: MapDef) => { setMap(m); setCells(parseCells(m)); setDirty(false); setMsg(""); };
  const create = () => { const m = blankMap(); open(m); setDirty(true); };
  const duplicate = () => { const m = { ...current(), id: blankMap().id, name: map.name + " copy" }; open(m); setDirty(true); };
  const remove = (id: string) => {
    const next = maps.filter((x) => x.id !== id); saveMaps(next); setMaps(next);
    if (id === map.id) create();
  };

  const floorCount = useMemo(() => cells.reduce((n, v) => n + (v === CELL_FLOOR ? 1 : 0), 0), [cells]);

  return (
    <main className="min-h-screen bg-background text-foreground p-4 sm:p-6">
      <div className="mx-auto max-w-[1100px]">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-bold">Map <span className="text-primary">editor</span></h1>
          <button onClick={() => { if (!dirty || confirm("Leave without saving?")) onBack(); }} className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary hover:text-primary">Back</button>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">Top-down view, 1 square = 1 m. Any square next to a floor that has no floor gets a wall by itself. Pick your map in the lobby when you host.</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div>
            <div className="overflow-auto rounded-lg border border-border bg-card p-2">
              <canvas ref={cv} width={map.w * PX} height={map.d * PX} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
                onContextMenu={(e) => e.preventDefault()} className="block max-w-full touch-none cursor-crosshair" style={{ imageRendering: "pixelated" }} aria-label="Map canvas" />
            </div>
            <p className="mt-2 font-mono text-xs text-muted-foreground">{floorCount} floor tiles · grey squares with a diagonal line are automatic walls</p>
          </div>
          <div className="space-y-4">
            <div className="space-y-1.5">
              {TOOLS.map((t) => (
                <button key={t.id} onClick={() => setTool(t.id)} title={t.hint}
                  className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm ${tool === t.id ? "border-primary bg-primary/10" : "border-border hover:border-muted-foreground"}`}>
                  <span className="inline-block h-4 w-4 rounded-sm border border-white/20" style={{ background: t.color }} />
                  <span className="font-bold">{t.label}</span><span className="ml-auto text-[10px] text-muted-foreground">{t.hint}</span>
                </button>
              ))}
            </div>
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Brush size: {brush}</span>
              <input type="range" min={1} max={7} step={2} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="mt-1 w-full accent-[var(--primary)]" />
            </label>
            <div className="flex gap-2 text-xs">
              <button onClick={() => fill(CELL_FLOOR)} className="flex-1 rounded-md border border-border px-2 py-1.5 hover:border-primary">Fill with floor</button>
              <button onClick={() => fill(CELL_EMPTY)} className="flex-1 rounded-md border border-border px-2 py-1.5 hover:border-destructive">Clear</button>
            </div>
            <div className="space-y-2 rounded-lg border border-border bg-card p-3">
              <input value={map.name} onChange={(e) => { setMap({ ...map, name: e.target.value.slice(0, 32) }); setDirty(true); }} aria-label="Map name"
                className="w-full rounded-md border border-input bg-background px-3 py-1.5 outline-hidden focus:border-primary" />
              <div className="flex gap-2">
                <button onClick={save} className="flex-1 rounded-md bg-primary px-3 py-2 font-bold text-primary-foreground hover:brightness-110">Save{dirty ? " *" : ""}</button>
                <button onClick={duplicate} className="rounded-md border border-border px-3 py-2 text-sm hover:border-primary">Copy</button>
              </div>
              {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between font-mono text-xs tracking-widest text-muted-foreground">
                <span>YOUR MAPS</span><button onClick={create} className="text-primary hover:underline">+ New</button>
              </div>
              <div className="space-y-1">
                {maps.length === 0 && <p className="text-xs text-muted-foreground">None saved yet.</p>}
                {maps.map((m) => (
                  <div key={m.id} className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${m.id === map.id ? "border-primary" : "border-border"}`}>
                    <button className="min-w-0 flex-1 truncate text-left hover:text-primary" onClick={() => { if (!dirty || confirm("Discard unsaved changes?")) open(m); }}>{m.name}</button>
                    <button className="text-xs text-muted-foreground hover:text-destructive" onClick={() => { if (confirm(`Delete "${m.name}"?`)) remove(m.id); }}>Delete</button>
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
