import { Suspense } from "react";

import { AdminOnly } from "@/components/admin/admin-only";
import { Brand } from "@/components/layout/brand";
import { LiveUpdatesProvider } from "@/components/live/live-updates";
import { Badge } from "@/components/ui/badge";
import { Toaster } from "@/components/ui/sonner";

import { AccessBanner } from "./access-banner";
import { countPendingDrafts } from "./dashboard/inbox/data";
import { AdminStripLinks, BottomBarLinks, SidebarLinks } from "./nav";
import { LogOutButton, UserCard, UserCardSkeleton } from "./user-menu";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const badge = (
    <Suspense fallback={null}>
      <PendingBadge />
    </Suspense>
  );

  return (
    <LiveUpdatesProvider>
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 overflow-y-auto border-r bg-sidebar p-4 text-sidebar-foreground md:flex">
          <Brand href="/dashboard" className="px-2 pt-1 text-foreground" />
          <nav aria-label="Main">
            <SidebarLinks menu="main" badge={badge} />
          </nav>
          <Suspense fallback={null}>
            <AdminOnly>
              <nav aria-label="Admin" className="flex flex-col gap-2">
                <p className="px-3 text-xs font-medium text-muted-foreground">
                  Admin
                </p>
                <SidebarLinks menu="admin" />
              </nav>
            </AdminOnly>
          </Suspense>
          <div className="mt-auto">
            <Suspense fallback={<UserCardSkeleton />}>
              <UserCard />
            </Suspense>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex flex-col border-b bg-card md:hidden">
            <div className="flex h-14 items-center justify-between px-4">
              <Brand href="/dashboard" />
              <LogOutButton />
            </div>
            <Suspense fallback={null}>
              <AdminOnly>
                <nav aria-label="Admin" className="border-t">
                  <AdminStripLinks menu="admin" />
                </nav>
              </AdminOnly>
            </Suspense>
          </header>
          <main className="flex-1 px-4 pt-6 pb-28 sm:px-8 md:py-10">
            <Suspense fallback={null}>
              <AccessBanner />
            </Suspense>
            {children}
          </main>
        </div>

        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <BottomBarLinks menu="main" badge={badge} />
        </nav>
      </div>
      <Toaster position="bottom-center" mobileOffset={{ bottom: 88 }} />
    </LiveUpdatesProvider>
  );
}

async function PendingBadge() {
  const count = await countPendingDrafts();
  if (count === 0) return null;
  return (
    <Badge aria-label={`${count} waiting for you`}>
      {count > 99 ? "99+" : count}
    </Badge>
  );
}
