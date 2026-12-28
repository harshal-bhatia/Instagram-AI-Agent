"use client";

import { useId, useState } from "react";

import { axisTicks } from "@/lib/chart";

export type Column = {
  label: string;
  title: string;
  values: number[];
};

const number = (n: number) => n.toLocaleString("en-IN");

export function ColumnChart({
  label,
  columns,
  series,
  firstHeading,
}: {
  label: string;
  columns: Column[];
  series: { name: string; color: string }[];
  firstHeading: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const hintId = useId();
  const totals = columns.map((c) => c.values.reduce((a, b) => a + b, 0));
  const ticks = axisTicks(Math.max(1, ...totals));
  const top = ticks[2];
  // At most seven labels, counted back so the last column always has one.
  const every = Math.ceil(columns.length / 7);
  const current = active === null ? undefined : columns[active];
  const centre = active === null ? 0 : ((active + 0.5) / columns.length) * 100;

  const move = (step: number) =>
    setActive((i) => {
      const last = columns.length - 1;
      if (i === null) return step > 0 ? 0 : last;
      return Math.min(last, Math.max(0, i + step));
    });

  return (
    <figure className="flex flex-col gap-3">
      {series.length > 1 && (
        <figcaption className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          {series.map((s) => (
            <span key={s.name} className="flex items-center gap-1.5">
              <span
                className="size-2.5 rounded-sm"
                style={{ background: s.color }}
                aria-hidden
              />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}

      <div className="flex gap-2">
        <div
          className="relative h-48 w-8 shrink-0 text-xs text-muted-foreground tabular-nums"
          aria-hidden
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: `${(tick / top) * 100}%` }}
            >
              {number(tick)}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="relative h-48 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            role="group"
            aria-label={label}
            aria-describedby={hintId}
            tabIndex={0}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setActive(null);
              if (event.key === "ArrowLeft") move(-1);
              if (event.key === "ArrowRight") move(1);
            }}
          >
            {ticks.map((tick) => (
              <div
                key={tick}
                className="absolute inset-x-0 h-px bg-border"
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
            <div className="absolute inset-0 flex">
              {columns.map((column, i) => (
                <div
                  key={column.title}
                  className="flex h-full min-w-0 flex-1 flex-col-reverse items-center gap-0.5 px-px"
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                >
                  {column.values.map((value, s) => {
                    const isTop = column.values.slice(s + 1).every((v) => !v);
                    return value > 0 ? (
                      <div
                        key={series[s]!.name}
                        className="w-full max-w-6 transition-opacity"
                        style={{
                          height: `${(value / top) * 100}%`,
                          background: series[s]!.color,
                          borderRadius: isTop ? "4px 4px 0 0" : undefined,
                          opacity: active === null || active === i ? 1 : 0.45,
                        }}
                      />
                    ) : null;
                  })}
                </div>
              ))}
            </div>

            {current && (
              <div
                className="pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-56 rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
                // Slides with the column, so it never leaves the chart.
                style={{
                  left: `${centre}%`,
                  transform: `translateX(-${centre}%)`,
                }}
                aria-hidden
              >
                <p className="text-muted-foreground">{current.title}</p>
                {series.map((s, i) => (
                  <p key={s.name} className="flex items-center gap-1.5">
                    {series.length > 1 && (
                      <span
                        className="h-0.5 w-3 rounded-full"
                        style={{ background: s.color }}
                      />
                    )}
                    <span className="font-semibold tabular-nums">
                      {number(current.values[i]!)}
                    </span>
                    <span className="text-muted-foreground">{s.name}</span>
                  </p>
                ))}
              </div>
            )}
          </div>

          <div
            className="mt-2 flex h-4 text-xs text-muted-foreground"
            aria-hidden
          >
            {columns.map((column, i) => (
              <div key={column.title} className="relative min-w-0 flex-1">
                {(columns.length - 1 - i) % every === 0 && (
                  <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">
                    {column.label}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <p id={hintId} className="sr-only">
        Use the left and right arrow keys to read each column, or open the table
        below.
      </p>
      <p className="sr-only" aria-live="polite">
        {current &&
          `${current.title}: ${series.map((s, i) => `${number(current.values[i]!)} ${s.name}`).join(", ")}`}
      </p>

      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          Show as a table
        </summary>
        <div className="mt-2 max-h-72 overflow-auto rounded-lg border">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">{firstHeading}</th>
                {series.map((s) => (
                  <th key={s.name} className="px-3 py-2 text-right font-medium">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {columns.map((column) => (
                <tr key={column.title}>
                  <td className="px-3 py-1.5">{column.title}</td>
                  {column.values.map((value, i) => (
                    <td
                      key={series[i]!.name}
                      className="px-3 py-1.5 text-right tabular-nums"
                    >
                      {number(value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
