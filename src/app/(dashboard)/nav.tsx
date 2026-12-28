"use client";

import {
  Activity,
  BookOpen,
  ChartColumn,
  FlaskConical,
  House,
  Inbox,
  MessagesSquare,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

import { cn } from "@/lib/utils";

type NavItem = {
  label: string;
  short?: string;
  href: string;
  icon: LucideIcon;
  desktopOnly?: boolean;
  badge?: boolean;
};

const MAIN: NavItem[] = [
  { label: "Home", href: "/dashboard", icon: House },
  { label: "Inbox", href: "/dashboard/inbox", icon: Inbox, badge: true },
  {
    label: "Conversations",
    short: "Chats",
    href: "/dashboard/conversations",
    icon: MessagesSquare,
  },
  {
    label: "Knowledge base",
    short: "Knowledge",
    href: "/dashboard/knowledge",
    icon: BookOpen,
  },
  {
    label: "Insights",
    href: "/dashboard/insights",
    icon: ChartColumn,
    desktopOnly: true,
  },
  { label: "Settings", href: "/dashboard/settings", icon: Settings },
];

const ADMIN: NavItem[] = [
  { label: "Clients", href: "/dashboard/admin/clients", icon: Users },
  { label: "Usage", href: "/dashboard/admin/usage", icon: ChartColumn },
  { label: "System health", href: "/dashboard/admin/system", icon: Activity },
  { label: "Test tools", href: "/dashboard/admin/testing", icon: FlaskConical },
];

const MENUS = { main: MAIN, admin: ADMIN };
type Menu = keyof typeof MENUS;

function isActive(item: NavItem, pathname: string | null) {
  if (pathname === null) return false;
  // Home's address starts every other one, so it has to match exactly.
  return item.href === "/dashboard"
    ? pathname === item.href
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

type LinksProps = { menu: Menu; badge?: React.ReactNode };

function withPathname(
  Links: React.ComponentType<LinksProps & { pathname: string | null }>,
) {
  function Current(props: LinksProps) {
    return <Links {...props} pathname={usePathname()} />;
  }
  return function NavLinks(props: LinksProps) {
    return (
      <Suspense fallback={<Links {...props} pathname={null} />}>
        <Current {...props} />
      </Suspense>
    );
  };
}

export const SidebarLinks = withPathname(({ menu, badge, pathname }) => (
  <ul className="flex flex-col gap-1">
    {MENUS[menu].map((item) => {
      const active = isActive(item, pathname);
      return (
        <li key={item.href}>
          <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors",
              active
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "hover:bg-muted",
            )}
          >
            <item.icon className="size-4" aria-hidden />
            {item.label}
            {item.badge && <span className="ml-auto">{badge}</span>}
          </Link>
        </li>
      );
    })}
  </ul>
));

export const BottomBarLinks = withPathname(({ menu, badge, pathname }) => (
  <ul className="grid grid-cols-5">
    {MENUS[menu]
      .filter((item) => !item.desktopOnly)
      .map((item) => {
        const active = isActive(item, pathname);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-16 flex-col items-center justify-center gap-1 text-[0.7rem]",
                active ? "font-medium text-primary" : "text-muted-foreground",
              )}
            >
              <item.icon className="size-5" aria-hidden />
              {item.short ?? item.label}
              {item.badge && (
                <span className="absolute top-1.5 left-1/2 ml-1.5">
                  {badge}
                </span>
              )}
            </Link>
          </li>
        );
      })}
  </ul>
));

export const AdminStripLinks = withPathname(({ menu, pathname }) => (
  <ul className="flex gap-1 overflow-x-auto px-4 py-2">
    {MENUS[menu].map((item) => {
      const active = isActive(item, pathname);
      return (
        <li key={item.href}>
          <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full px-3 text-xs whitespace-nowrap",
              active
                ? "bg-accent font-medium text-accent-foreground"
                : "text-muted-foreground",
            )}
          >
            <item.icon className="size-3.5" aria-hidden />
            {item.label}
          </Link>
        </li>
      );
    })}
  </ul>
));
