"use client";

import { useSyncExternalStore } from "react";

import { modernTimeZoneName } from "@/lib/time";

const noSubscribe = () => () => {};

export function useBrowserTimeZone() {
  return useSyncExternalStore(
    noSubscribe,
    () => modernTimeZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone),
    () => null,
  );
}
