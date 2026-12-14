// Shared content (weapons and maps) in the project's Supabase database.
// Everyone can read it, so the base content loads without logging in; signed-in editors can publish and delete.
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

export type Session = { access: string; refresh: string; expiresAt: number; email: string };
const SKEY = "arena-mayhem.cloud.session";
let session: Session | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());
export const onSessionChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

function load() {
  if (loaded) return; loaded = true;
  try { const j = JSON.parse(localStorage.getItem(SKEY) ?? "null") as Session | null; if (j?.access && j.refresh) session = j; } catch { /* no saved session */ }
}
function keep(s: Session | null) {
  session = s; loaded = true;
  try { if (s) localStorage.setItem(SKEY, JSON.stringify(s)); else localStorage.removeItem(SKEY); } catch { /* ignore */ }
  notify();
}
export function currentSession(): Session | null { load(); return session; }

type AuthReply = { access_token?: string; refresh_token?: string; expires_in?: number; user?: { email?: string }; error_description?: string; msg?: string; message?: string; error?: string };
function fromAuth(j: AuthReply, fallbackEmail: string): Session | null {
  if (!j.access_token || !j.refresh_token) return null;
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000, email: j.user?.email ?? fallbackEmail };
}
async function auth(path: string, body: unknown): Promise<AuthReply> {
  const r = await fetch(`${CLOUD_URL}/auth/v1/${path}`, { method: "POST", headers: { apikey: CLOUD_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as AuthReply;
  if (!r.ok) throw new Error(j.error_description ?? j.msg ?? j.message ?? j.error ?? `Login failed (${r.status})`);
  return j;
}

export async function signIn(email: string, password: string) {
  const s = fromAuth(await auth("token?grant_type=password", { email, password }), email);
  if (!s) throw new Error("Login failed");
  keep(s);
}
/** Returns true when signed in straight away, false when the project wants the email confirmed first. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const s = fromAuth(await auth("signup", { email, password }), email);
  if (!s) return false;
  keep(s); return true;
}
export function signOut() { keep(null); }

/** A valid access token, refreshing it shortly before it expires. */
async function token(): Promise<string> {
  const s = currentSession();
  if (!s) throw new Error("Sign in first");
  if (Date.now() < s.expiresAt - 30_000) return s.access;
  try {
    const n = fromAuth(await auth("token?grant_type=refresh_token", { refresh_token: s.refresh }), s.email);
    if (!n) throw new Error("expired");
    keep(n); return n.access;
  } catch { keep(null); throw new Error("Your session expired, sign in again"); }
}

type Kind = "weapons" | "maps";
async function rest(path: string, init: RequestInit, signed: boolean) {
  const bearer = signed ? await token() : CLOUD_KEY;
  const r = await fetch(`${CLOUD_URL}/rest/v1/${path}`, { ...init, headers: { apikey: CLOUD_KEY, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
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
      rest("weapons?select=id,data", { method: "GET" }, false).then((r) => r.json() as Promise<{ id: string; data: unknown }[]>),
      rest("maps?select=id,data", { method: "GET" }, false).then((r) => r.json() as Promise<{ id: string; data: unknown }[]>),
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
  }, true);
}
export const publishWeapon = async (w: Weapon) => { await upsert("weapons", w.id, w); if (await syncCloud()) forgetLocalWeapon(w.id); };
export const publishMap = async (m: MapDef) => {
  const clean = cleanMap(m); if (!clean) throw new Error("This map is not valid");
  await upsert("maps", clean.id, clean); if (await syncCloud()) forgetLocalMap(clean.id);
};
export const deleteFromCloud = async (kind: Kind, id: string) => {
  await rest(`${kind}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } }, true);
  await syncCloud();
};
