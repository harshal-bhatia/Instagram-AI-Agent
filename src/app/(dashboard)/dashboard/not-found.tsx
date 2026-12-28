import { SearchX } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";

export default function DashboardNotFound() {
  return (
    <div className="mx-auto max-w-4xl">
      <EmptyState
        icon={SearchX}
        title="We couldn't find that page"
        action={
          <Link href="/dashboard" className={buttonVariants()}>
            Go to Home
          </Link>
        }
      >
        It may have been removed, or the link may be wrong.
      </EmptyState>
    </div>
  );
}
