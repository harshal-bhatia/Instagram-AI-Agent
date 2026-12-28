import { MessageCircleReply } from "lucide-react";
import Link from "next/link";

import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

export function Brand({
  href,
  className,
}: {
  href: "/" | "/dashboard";
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn("flex items-center gap-2.5 font-semibold", className)}
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <MessageCircleReply className="size-4.5" aria-hidden />
      </span>
      {APP_NAME}
    </Link>
  );
}
