import { LogOut } from "lucide-react";

import { AdminOnly } from "@/components/admin/admin-only";
import { Initial } from "@/components/layout/page";
import { LiveIndicator } from "@/components/live/live-indicator";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/dal";

import { signOut } from "../(auth)/actions";

export async function UserCard() {
  const user = await getCurrentUser();
  const name = user.fullName || user.email;

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <AdminOnly>
        <div className="flex items-center justify-between px-2">
          <Badge variant="accent">Admin</Badge>
          <LiveIndicator />
        </div>
      </AdminOnly>
      <div className="flex items-center gap-2.5 px-1">
        <Initial name={name} />
        <div className="flex min-w-0 flex-1 flex-col text-sm leading-tight">
          <span className="truncate font-medium text-foreground">{name}</span>
          {user.fullName && (
            <span className="truncate text-xs text-muted-foreground">
              {user.email}
            </span>
          )}
        </div>
        <LogOutButton />
      </div>
    </div>
  );
}

export function LogOutButton() {
  return (
    <form action={signOut}>
      <Button
        type="submit"
        variant="ghost"
        size="icon"
        aria-label="Log out"
        title="Log out"
      >
        <LogOut aria-hidden />
      </Button>
    </form>
  );
}

export function UserCardSkeleton() {
  return <div className="h-14 animate-pulse rounded-lg bg-muted" />;
}
