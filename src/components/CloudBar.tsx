import { cloudConfigured } from "@/game/cloud";

/** Short note at the top of the weapon and map editors about the shared content. */
export default function CloudBar() {
  if (!cloudConfigured()) {
    return <p className="mt-3 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">Cloud saving is not set up yet (missing Supabase key), so everything stays on this device.</p>;
  }
  return <p className="mt-3 rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-xs">Shared content is on: Publish sends your version to everyone who plays, and it replaces the previous one.</p>;
}
