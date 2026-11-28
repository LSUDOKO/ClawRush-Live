"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";

const Spectator = dynamic(() => import("@/components/Spectator"), { ssr: false, loading: () => null });

function Watch() {
  const run = useSearchParams().get("run") ?? "";
  return <Spectator runId={run} />;
}
export default function Page() {
  return <Suspense fallback={null}><Watch /></Suspense>;
}
