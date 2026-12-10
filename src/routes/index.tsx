import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const GameApp = lazy(() => import("@/components/GameApp"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "HackMatch — P2P FFA shooter with cheats" },
      { name: "description", content: "Peer-to-peer free-for-all shooter where aimbot, wallhack and spinbot are part of the loadout." },
      { property: "og:title", content: "HackMatch — P2P FFA shooter with cheats" },
      { property: "og:description", content: "Peer-to-peer free-for-all shooter where every cheat is allowed." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const fallback = <div className="min-h-screen bg-background" />;
  return (
    <ClientOnly fallback={fallback}>
      <Suspense fallback={fallback}><GameApp /></Suspense>
    </ClientOnly>
  );
}
