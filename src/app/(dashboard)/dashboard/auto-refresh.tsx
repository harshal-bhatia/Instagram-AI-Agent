"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useLiveStatus } from "@/components/live/live-updates";

export function AutoRefresh({
  active,
  intervalMs = 4000,
}: {
  active: boolean;
  intervalMs?: number;
}) {
  const router = useRouter();
  const live = useLiveStatus() === "live";

  useEffect(() => {
    if (!active || live) return;
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [active, live, intervalMs, router]);

  return null;
}
