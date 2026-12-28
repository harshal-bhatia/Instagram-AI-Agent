import type { LucideIcon } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function Page({
  wide = false,
  children,
}: {
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col gap-6",
        wide ? "max-w-6xl" : "max-w-4xl",
      )}
    >
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">
          {title}
        </h1>
        {description && (
          <p className="max-w-2xl text-muted-foreground">{description}</p>
        )}
      </div>
      {action}
    </header>
  );
}

export function TabLinks({
  label,
  tabs,
}: {
  label: string;
  tabs: {
    label: string;
    href: string;
    active: boolean;
    count?: number;
    highlight?: boolean;
  }[];
}) {
  return (
    <nav
      aria-label={label}
      className="flex [scrollbar-width:none] gap-1 overflow-x-auto border-b"
    >
      {tabs.map((tab) => (
        <Link
          key={tab.label}
          href={tab.href}
          aria-current={tab.active ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-sm transition-colors",
            tab.active
              ? "border-primary font-medium text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
          {tab.count !== undefined && tab.count > 0 && (
            <Badge variant={tab.highlight ? "default" : "secondary"}>
              {tab.count.toLocaleString("en-IN")}
            </Badge>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex flex-col gap-1">
        <p className="font-medium">{title}</p>
        {children && (
          <p className="max-w-sm text-sm text-muted-foreground">{children}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function StatTiles({
  tiles,
}: {
  tiles: { label: string; value: string; note?: string; href?: string }[];
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="relative flex flex-col gap-1 rounded-xl border bg-card p-4"
        >
          <dt className="text-sm text-muted-foreground">{tile.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">
            {tile.href ? (
              // Covers the tile, so all of it can be clicked.
              <Link
                href={tile.href}
                className="after:absolute after:inset-0 after:rounded-xl hover:underline"
              >
                {tile.value}
              </Link>
            ) : (
              tile.value
            )}
          </dd>
          {tile.note && (
            <dd className="text-xs text-muted-foreground">{tile.note}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

export function Initial({ name }: { name: string }) {
  const letter = name.replace(/^[^\p{L}\p{N}]+/u, "").charAt(0) || "?";
  return (
    <span
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground uppercase"
      aria-hidden
    >
      {letter}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn("h-40 animate-pulse rounded-xl bg-muted", className)} />
  );
}
