import { Check } from "lucide-react";
import Link from "next/link";

import { AdminDetail } from "@/components/admin/admin-only";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type SetupStep = {
  title: string;
  description: string;
  done: boolean;
  action: { label: string; href: string } | null;
};

export function setupSteps(progress: {
  instagram: boolean;
  brand: boolean;
  facts: boolean;
  firstReply: boolean;
  canConnect: boolean;
}): SetupStep[] {
  return [
    {
      title: "Connect your Instagram account",
      description: progress.canConnect
        ? "Use your Business or Creator account, so we can see new DMs and comments."
        : "This isn't available just yet. You can do the next steps in the meantime.",
      done: progress.instagram,
      action: progress.canConnect
        ? { label: "Connect Instagram", href: "/api/instagram/connect" }
        : null,
    },
    {
      title: "Introduce your brand",
      description: "Your name, what you sell, and how replies should sound.",
      done: progress.brand,
      action: { label: "Add your brand", href: "/dashboard/knowledge" },
    },
    {
      title: "Add your products, FAQs and policies",
      description:
        "The AI only answers from what you add here. Upload a file or type it in.",
      done: progress.facts,
      action: {
        label: "Add products",
        href: "/dashboard/knowledge?tab=product",
      },
    },
    {
      title: "Send your first reply",
      description:
        "When a message arrives, check the suggested reply in your Inbox and send it.",
      done: progress.firstReply,
      action: { label: "Open the Inbox", href: "/dashboard/inbox" },
    },
  ];
}

export function SetupGuide({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done && step.action);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Get set up</CardTitle>
        <CardDescription>
          {done} of {steps.length} steps done
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex gap-1.5" aria-hidden>
          {steps.map((step) => (
            <span
              key={step.title}
              className={cn(
                "h-1.5 flex-1 rounded-full",
                step.done ? "bg-primary" : "bg-muted",
              )}
            />
          ))}
        </div>
        <ol className="flex flex-col divide-y">
          {steps.map((step, i) => (
            <li
              key={step.title}
              className="flex flex-wrap items-center gap-x-3 gap-y-3 py-3.5 first:pt-1 last:pb-0"
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-medium",
                  step.done
                    ? "bg-success-soft text-success"
                    : step === next
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                )}
                aria-hidden
              >
                {step.done ? <Check className="size-4" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1 basis-56">
                <p
                  className={cn(
                    "font-medium",
                    step.done && "text-muted-foreground",
                  )}
                >
                  {step.title}
                  <span className="sr-only">
                    {step.done ? " (done)" : " (to do)"}
                  </span>
                </p>
                {!step.done && (
                  <p className="text-muted-foreground">{step.description}</p>
                )}
              </div>
              {step === next && step.action && <StepLink {...step.action} />}
            </li>
          ))}
        </ol>
        {!steps[0]!.done && !steps[0]!.action && (
          <AdminDetail>
            Connecting needs INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET on the
            server. Until then, create a test account in{" "}
            <Link href="/dashboard/admin/testing" className="underline">
              Test tools
            </Link>
            .
          </AdminDetail>
        )}
      </CardContent>
    </Card>
  );
}

function StepLink({ label, href }: { label: string; href: string }) {
  // API routes redirect to Instagram, so they mustn't be prefetched.
  return href.startsWith("/api/") ? (
    <a href={href} className={buttonVariants()}>
      {label}
    </a>
  ) : (
    <Link href={href} className={buttonVariants()}>
      {label}
    </Link>
  );
}
