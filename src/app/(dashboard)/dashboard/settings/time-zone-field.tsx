"use client";

import { useRef } from "react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useBrowserTimeZone } from "@/lib/use-browser-time-zone";

export function TimeZoneField({
  zones,
  current,
}: {
  zones: string[];
  current: string;
}) {
  const select = useRef<HTMLSelectElement>(null);
  const browserZone = useBrowserTimeZone();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          ref={select}
          aria-label="Time zone"
          name="timezone"
          defaultValue={current}
          className="max-w-xs"
        >
          {browserZone && !zones.includes(browserZone) && (
            <option value={browserZone}>
              {browserZone.replaceAll("_", " ")}
            </option>
          )}
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll("_", " ")}
            </option>
          ))}
        </Select>
        {browserZone && browserZone !== current && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (select.current) select.current.value = browserZone;
            }}
          >
            Use this device&apos;s time zone ({browserZone.replaceAll("_", " ")}
            )
          </Button>
        )}
      </div>
    </div>
  );
}
