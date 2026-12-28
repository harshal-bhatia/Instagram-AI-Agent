"use client";

import { CircleAlert } from "lucide-react";
import { useEffect } from "react";

import { EmptyState } from "@/components/layout/page";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-4xl">
      <EmptyState
        icon={CircleAlert}
        title="This page didn't load"
        action={<Button onClick={() => retry()}>Try again</Button>}
      >
        Your messages and settings are safe. If it keeps happening, wait a few
        minutes and try again.
      </EmptyState>
    </div>
  );
}
