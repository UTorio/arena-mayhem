// Shared content (weapons and maps) in the project's Supabase database.
// No accounts: the game is only shared with friends, so anyone with the link can read, publish and delete.
// Plain fetch against the REST and auth endpoints, so there is no extra dependency.
import { cleanMap, forgetLocalMap, setCloudMaps, type MapDef } from "./maps";
import { forgetLocalWeapon, setCloudWeapons, type Weapon } from "./weapons";

export const CLOUD_URL = "https://nxldzasiqiosdtkafqvn.supabase.co";
/** The public (anon / publishable) key. It is meant to be in the browser; the database rules are what protect the data. */
const ENV_KEY = (import.meta as { env?: Record<string, string | undefined> }).env?.["VITE_SUPABASE_PUBLISHABLE_KEY"];
const PUBLIC_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im54bGR6YXNpcWlvc2R0a2FmcXZuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyMzg4MDcsImV4cCI6MjExMjgxNDgwN30.8sXsYptSFwDVCqzI18hPS1rdXdicDvxbR-WmOpaUEsc"; // anon key of this project (role "anon"): public by design
let CLOUD_KEY: string = ENV_KEY ?? PUBLIC_KEY;
/** Set the key at runtime (used by the tests; the app reads VITE_SUPABASE_PUBLISHABLE_KEY). */
export const setCloudKey = (k: string) => { CLOUD_KEY = k; };

export const cloudConfigured = () => CLOUD_KEY.length > 20;

type Kind = "weapons" | "maps";
async function rest(path: string, init: RequestInit) {
  const r = await fetch(`${CLOUD_URL}/rest/v1/${path}`, { ...init, headers: { apikey: CLOUD_KEY, Authorization: `Bearer ${CLOUD_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  if (!r.ok) {
    const j = (await r.json().catch(() => ({}))) as { message?: string };
    throw new Error(j.message ?? `Cloud error (${r.status})`);
  }
  return r;
}

/** Download the shared weapons and maps into the live lists. Returns false when the cloud can't be reached (the game then just uses local content). */
export async function syncCloud(): Promise<boolean> {
  if (!cloudConfigured()) return false;
  try {
    const [w, m] = await Promise.all([
      rest("weapons?select=id,data", { method: "GET" }).then((r) => r.json() as Promise<{ id: string; data: unknown }[]>),
      rest("maps?select=id,data", { method: "GET" }).then((r) => r.json() as Promise<{ id: string; data: unknown }[]>),
    ]);
    setCloudWeapons(Object.fromEntries(w.map((x) => [x.id, x.data])));
    setCloudMaps(m.map((x) => (x.data && typeof x.data === "object" ? { ...(x.data as object), id: x.id } : null)));
    return true;
  } catch { return false; }
}

async function upsert(kind: Kind, id: string, data: unknown) {
  await rest(`${kind}?on_conflict=id`, {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ id, data, updated_at: new Date().toISOString() }),
  });
}
export const publishWeapon = async (w: Weapon) => { await upsert("weapons", w.id, w); if (await syncCloud()) forgetLocalWeapon(w.id); };
export const publishMap = async (m: MapDef) => {
  const clean = cleanMap(m); if (!clean) throw new Error("This map is not valid");
  await upsert("maps", clean.id, clean); if (await syncCloud()) forgetLocalMap(clean.id);
};
export const deleteFromCloud = async (kind: Kind, id: string) => {
  await rest(`${kind}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  await syncCloud();
};
