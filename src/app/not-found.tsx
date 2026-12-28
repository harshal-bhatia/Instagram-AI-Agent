import { SearchX } from "lucide-react";
import Link from "next/link";

import { Brand } from "@/components/layout/brand";
import { EmptyState } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-6 px-6 py-16">
      <Brand href="/" className="self-center" />
      <EmptyState
        icon={SearchX}
        title="We couldn't find that page"
        action={
          <Link href="/" className={buttonVariants()}>
            Go to the start page
          </Link>
        }
      >
        It may have been removed, or the link may be wrong.
      </EmptyState>
    </main>
  );
}
