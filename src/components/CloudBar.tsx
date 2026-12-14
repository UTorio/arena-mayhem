import { useEffect, useState } from "react";
import { cloudConfigured, currentSession, onSessionChange, signIn, signOut, signUp } from "@/game/cloud";

/** Session state for the editors' cloud buttons. */
export function useCloudSession() {
  const [s, setS] = useState(() => currentSession());
  useEffect(() => onSessionChange(() => setS(currentSession())), []);
  return s;
}

/** Login box shown at the top of the weapon and map editors. */
export default function CloudBar() {
  const session = useCloudSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  if (!cloudConfigured()) {
    return <p className="mt-3 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">Cloud saving is not set up yet (missing Supabase key), so everything stays on this device.</p>;
  }
  if (session) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-xs">
        <span>Signed in as <b>{session.email}</b>. Use Publish to share with everyone.</span>
        <button onClick={signOut} className="ml-auto rounded border border-border px-2 py-1 hover:border-primary hover:text-primary">Sign out</button>
      </div>
    );
  }
  const run = async (up: boolean) => {
    if (!email.trim() || password.length < 6) { setMsg("Enter an email and a password of at least 6 characters."); return; }
    setBusy(true); setMsg("");
    try {
      if (up) { const ok = await signUp(email.trim(), password); if (!ok) setMsg("Account created. Confirm it from the email you received, then sign in."); }
      else await signIn(email.trim(), password);
    } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong"); }
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void run(false); }} className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-border px-3 py-2 text-xs">
      <span className="text-muted-foreground">Sign in to publish weapons and maps for everyone:</span>
      <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="email" aria-label="Email" autoComplete="email"
        className="w-44 rounded border border-input bg-background px-2 py-1 outline-hidden focus:border-primary" />
      <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="password" aria-label="Password" autoComplete="current-password"
        className="w-32 rounded border border-input bg-background px-2 py-1 outline-hidden focus:border-primary" />
      <button type="submit" disabled={busy} className="rounded bg-primary px-3 py-1 font-bold text-primary-foreground disabled:opacity-50">Sign in</button>
      <button type="button" disabled={busy} onClick={() => void run(true)} className="rounded border border-border px-3 py-1 hover:border-primary disabled:opacity-50">Create account</button>
      {msg && <span className="basis-full text-destructive">{msg}</span>}
    </form>
  );
}
