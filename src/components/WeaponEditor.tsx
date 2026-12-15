import CloudBar from "@/components/CloudBar";
import { cloudConfigured, deleteFromCloud, publishWeapon } from "@/game/cloud";

import { useState } from "react";
import {
  AIM_LABEL, DOT_LABEL, FIRE_LABEL, SLOT_LABEL, WEAPONS, cloudWeapon, isBuiltin, isInCloud, newCustomWeapon, removeWeapon, saveWeapon, weaponsInSlot,
  type AimStyle, type FireMode, type Weapon, type WeaponSlot,
} from "@/game/weapons";

const DEG = 180 / Math.PI;
type NumField = { kind: "num"; key: keyof Weapon; label: string; min: number; max: number; step: number; scale?: number; unit?: string; show?: (w: Weapon) => boolean; hint?: string };
type SelField = { kind: "sel"; key: keyof Weapon; label: string; options: [string, string][]; show?: (w: Weapon) => boolean; locked?: (w: Weapon) => boolean };
type Field = NumField | SelField;

const gun = (w: Weapon) => !w.melee;
const FIELDS: { title: string; fields: Field[] }[] = [
  { title: "Type", fields: [
    { kind: "sel", key: "slot", label: "Slot", options: [["primary", "Primary"], ["secondary", "Secondary"]], locked: (w) => w.melee },
    { kind: "sel", key: "fireMode", label: "Fire mode", options: Object.entries(FIRE_LABEL), show: gun },
    { kind: "num", key: "burstCount", label: "Shots per burst", min: 2, max: 10, step: 1, show: (w) => gun(w) && w.fireMode === "burst" },
    { kind: "num", key: "burstGap", label: "Pause between bursts", min: 0.05, max: 3, step: 0.05, unit: "s", show: (w) => gun(w) && w.fireMode === "burst" },
  ] },
  { title: "Damage", fields: [
    { kind: "num", key: "dmg", label: "Damage", min: 0, max: 500, step: 1 },
    { kind: "num", key: "headDmg", label: "Headshot damage", min: 0, max: 1000, step: 1 },
    { kind: "num", key: "falloffRange", label: "Damage drops beyond", min: 0, max: 500, step: 1, unit: "m", show: gun, hint: "0 = never drops" },
    { kind: "num", key: "falloffPct", label: "Damage reduction", min: 0, max: 100, step: 1, unit: "%", show: (w) => gun(w) && w.falloffRange > 0 },
    { kind: "num", key: "pellets", label: "Buckshot pellets", min: 1, max: 40, step: 1, show: gun },
    { kind: "num", key: "range", label: "Max range", min: 1, max: 500, step: 1, unit: "m" },
  ] },
  { title: "Fire", fields: [
    { kind: "num", key: "rate", label: "Fire rate", min: 0.1, max: 60, step: 0.1, unit: "shots/s" },
    { kind: "num", key: "mag", label: "Max bullets", min: 1, max: 999, step: 1, show: gun },
    { kind: "num", key: "reload", label: "Reload time", min: 0, max: 10, step: 0.1, unit: "s", show: gun },
  ] },
  { title: "Spread", fields: [
    { kind: "num", key: "base", label: "Base spread", min: 0, max: 30, step: 0.05, scale: DEG, unit: "°", show: gun },
    { kind: "num", key: "bloom", label: "Spread per consecutive shot", min: 0, max: 10, step: 0.05, scale: DEG, unit: "°", show: gun },
    { kind: "num", key: "max", label: "Max spread from shooting", min: 0, max: 30, step: 0.1, scale: DEG, unit: "°", show: gun },
    { kind: "num", key: "move", label: "Extra spread when moving", min: 0, max: 30, step: 0.05, scale: DEG, unit: "°", show: gun },
    { kind: "num", key: "air", label: "Extra spread when jumping", min: 0, max: 30, step: 0.05, scale: DEG, unit: "°", show: gun },
  ] },
  { title: "Recoil (camera kick)", fields: [
    { kind: "num", key: "kick", label: "Vertical recoil per shot", min: 0, max: 11, step: 0.05, scale: DEG, unit: "°", show: gun },
    { kind: "num", key: "kickH", label: "Horizontal recoil per shot", min: 0, max: 11, step: 0.05, scale: DEG, unit: "°", show: gun },
    { kind: "num", key: "ramp", label: "Shots in a row until full recoil", min: 1, max: 40, step: 1, show: gun },
  ] },
  { title: "Aiming and handling", fields: [
    { kind: "sel", key: "aim", label: "Right click", options: Object.entries(AIM_LABEL), show: gun },
    { kind: "sel", key: "dot", label: "Dot colour", options: Object.entries(DOT_LABEL), show: (w) => gun(w) && w.aim === "reddot" },
    { kind: "num", key: "zoom", label: "Zoom", min: 1, max: 8, step: 0.05, unit: "x", show: gun },
    { kind: "num", key: "slow", label: "Speed reduction while held", min: 0, max: 90, step: 1, unit: "%" },
  ] },
];

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Number box that keeps what you type until it is a valid value, and snaps back on blur. */
function NumInput({ value, min, max, step, onCommit }: { value: number; min: number; max: number; step: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input type="number" min={min} max={max} step={step} value={draft ?? String(round(value))}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) onCommit(v);
      }}
      onBlur={() => setDraft(null)}
      className="mt-0.5 w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono outline-hidden focus:border-primary" />
  );
}

export default function WeaponEditor({ onBack }: { onBack: () => void }) {
  const [note, setNote] = useState("");
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);
  const [selId, setSelId] = useState("smg");
  const list = [...weaponsInSlot("primary"), ...weaponsInSlot("secondary"), ...weaponsInSlot("knife")];
  const w = WEAPONS[selId] ?? list[0];

  const update = (patch: Partial<Weapon>) => { if (!w) return; saveWeapon({ ...w, ...patch }); refresh(); };
  const duplicate = () => { if (!w || w.melee) return; const c = saveWeapon(newCustomWeapon(w)); setSelId(c.id); refresh(); };
  const remove = () => { if (!w || w.melee) return; removeWeapon(w.id); if (!isBuiltin(w.id) && !isInCloud(w.id)) setSelId("smg"); refresh(); };
  const cloudAction = async (what: "publish" | "delete") => {
    if (!w) return;
    setNote(what === "publish" ? "Publishing..." : "Deleting...");
    try {
      if (what === "publish") { await publishWeapon(w); setNote(`Published "${w.name}" for everyone.`); }
      else { await deleteFromCloud("weapons", w.id); setNote(isBuiltin(w.id) ? "Back to the built-in version for everyone." : "Deleted from the cloud."); }
    } catch (e) { setNote(e instanceof Error ? e.message : "Cloud error"); }
    refresh();
  };
  const sameAsCloud = w && cloudWeapon(w.id) && JSON.stringify(cloudWeapon(w.id)) === JSON.stringify(w);

  return (
    <main className="min-h-screen bg-background text-foreground p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-bold">Weapon <span className="text-primary">editor</span></h1>
          <button onClick={onBack} className="rounded-md border border-border px-4 py-2 text-sm hover:border-primary hover:text-primary">Back</button>
        </div>
        <CloudBar />
        <p className="mt-2 text-sm text-muted-foreground">Edits are saved on this device; Publish shares them with everyone. You need a primary and a secondary to spawn; the knife is always equipped. Keys 1, 2 and 3 switch between them in a match.</p>
        <div className="mt-5 grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="space-y-4">
            {(["primary", "secondary", "knife"] as WeaponSlot[]).map((slot) => (
              <div key={slot}>
                <div className="mb-1 font-mono text-xs tracking-widest text-muted-foreground">{SLOT_LABEL[slot].toUpperCase()}</div>
                <div className="space-y-1">
                  {list.filter((x) => x.slot === slot).map((x) => (
                    <button key={x.id} onClick={() => setSelId(x.id)}
                      className={`w-full rounded-md border px-3 py-2 text-left text-sm ${x.id === w?.id ? "border-primary bg-primary/10" : "border-border hover:border-muted-foreground"}`}>
                      <span className="font-bold">{x.name}</span>
                      {!isBuiltin(x.id) && <span className="ml-2 text-[10px] text-primary">CUSTOM</span>}
                      {isInCloud(x.id) && <span className="ml-2 text-[10px] text-muted-foreground">CLOUD</span>}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {w && (
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <input value={w.name} onChange={(e) => update({ name: e.target.value })} aria-label="Weapon name"
                  className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 font-display text-xl font-bold outline-hidden focus:border-primary" />
                {!w.melee && <button onClick={duplicate} className="rounded-md border border-border px-3 py-2 text-sm hover:border-primary">New from this</button>}
                {!w.melee && <button onClick={remove} className="rounded-md border border-border px-3 py-2 text-sm hover:border-destructive hover:text-destructive">{isBuiltin(w.id) || isInCloud(w.id) ? "Reset" : "Delete"}</button>}
              </div>
              {cloudConfigured() && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <button onClick={() => void cloudAction("publish")} disabled={!!sameAsCloud} className="rounded-md bg-primary px-3 py-1.5 font-bold text-primary-foreground disabled:opacity-40">{sameAsCloud ? "Published" : "Publish to cloud"}</button>
                  {isInCloud(w.id) && <button onClick={() => void cloudAction("delete")} className="rounded-md border border-border px-3 py-1.5 hover:border-destructive hover:text-destructive">{isBuiltin(w.id) ? "Remove cloud edits" : "Delete from cloud"}</button>}
                  {note && <span className="text-xs text-muted-foreground">{note}</span>}
                </div>
              )}
              <input value={w.desc} onChange={(e) => update({ desc: e.target.value })} aria-label="Description" placeholder="Short description"
                className="mt-2 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm outline-hidden focus:border-primary" />
              {w.melee && <p className="mt-2 text-xs text-muted-foreground">The knife can't be added, removed or chosen: everyone carries exactly one. Only its numbers can change.</p>}
              <div className="mt-4 space-y-5">
                {FIELDS.map((g) => {
                  const shown = g.fields.filter((f) => !f.show || f.show(w));
                  if (!shown.length) return null;
                  return (
                    <section key={g.title}>
                      <h2 className="mb-2 font-mono text-xs tracking-widest text-muted-foreground">{g.title.toUpperCase()}</h2>
                      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
                        {shown.map((f) => f.kind === "sel" ? (
                          <label key={f.key} className="block text-sm">
                            <span className="text-xs text-muted-foreground">{f.label}</span>
                            <select value={String(w[f.key])} disabled={f.locked?.(w)} onChange={(e) => update({ [f.key]: e.target.value as FireMode & AimStyle & WeaponSlot } as Partial<Weapon>)}
                              className="mt-0.5 w-full rounded-md border border-input bg-background px-2 py-1.5 disabled:opacity-50">
                              {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                            </select>
                          </label>
                        ) : (
                          <label key={f.key} className="block text-sm">
                            <span className="text-xs text-muted-foreground">{f.label}{f.unit ? ` (${f.unit})` : ""}{f.hint ? ` · ${f.hint}` : ""}</span>
                            <NumInput value={(w[f.key] as number) * (f.scale ?? 1)} min={f.min} max={f.max} step={f.step}
                              onCommit={(v) => update({ [f.key]: v / (f.scale ?? 1) } as Partial<Weapon>)} />
                          </label>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
