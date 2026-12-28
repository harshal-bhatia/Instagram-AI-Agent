import { Wrench } from "lucide-react";

import { getCurrentUser } from "@/lib/auth/dal";
import { cn } from "@/lib/utils";

export async function AdminOnly({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return user.isAdmin ? <>{children}</> : null;
}

export function AdminDetail({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <AdminOnly>
      <div
        className={cn(
          "flex items-start gap-2 rounded-lg border border-dashed border-input px-2.5 py-1.5 text-xs text-muted-foreground",
          className,
        )}
        title="Only admins see this"
      >
        <Wrench className="mt-0.5 size-3 shrink-0" aria-hidden />
        <span className="sr-only">Admin detail:</span>
        <div className="min-w-0 break-words">{children}</div>
      </div>
    </AdminOnly>
  );
}
