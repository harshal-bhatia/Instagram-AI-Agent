import {
  BookOpen,
  Camera,
  Check,
  CircleCheck,
  Mail,
  Pencil,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";

import { Brand } from "@/components/layout/brand";
import { Initial } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { APP_DESCRIPTION } from "@/lib/config";

const STEPS = [
  {
    icon: Camera,
    title: "Connect Instagram",
    body: "Sign in with your business or creator account.",
  },
  {
    icon: BookOpen,
    title: "Add what you sell",
    body: "Type in your products, prices and policies, or upload the lists you already have.",
  },
  {
    icon: CircleCheck,
    title: "Approve replies",
    body: "Each message arrives with a reply already written. Send it, change it or reject it.",
  },
];

const FEATURES = [
  {
    icon: Sparkles,
    title: "Answers from your own details",
    body: "Replies use the prices, stock and policies you've added, in your tone and your customer's language.",
  },
  {
    icon: ShieldCheck,
    title: "You stay in control",
    body: "Nothing is sent without you, unless you choose to let simple questions go out on their own.",
  },
  {
    icon: Mail,
    title: "Approve from your email",
    body: "Get each suggested reply by email, and approve, edit or reject it from there.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Brand href="/" />
        <nav aria-label="Account" className="flex items-center gap-2">
          <Link href="/login" className={buttonVariants({ variant: "ghost" })}>
            Log in
          </Link>
          <Link
            href="/signup"
            className={buttonVariants({ className: "hidden sm:inline-flex" })}
          >
            Create account
          </Link>
        </nav>
      </header>

      <main className="flex flex-1 flex-col">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <div className="flex flex-col gap-6">
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Reply to every Instagram message in minutes, not hours.
            </h1>
            <p className="max-w-lg text-lg text-muted-foreground">
              {APP_DESCRIPTION}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/signup" className={buttonVariants({ size: "lg" })}>
                Create your account
              </Link>
              <Link
                href="/login"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Log in
              </Link>
            </div>
          </div>
          <SampleReply />
        </section>

        <section className="border-y bg-card">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-5 py-14 sm:px-8">
            <h2 className="text-2xl font-semibold tracking-tight">
              How it works
            </h2>
            <ol className="grid gap-8 sm:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="flex flex-col gap-3">
                  <span className="flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="font-medium">
                    {i + 1}. {title}
                  </h3>
                  <p className="text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-5 py-14 sm:px-8">
          <ul className="grid gap-8 sm:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex flex-col gap-2">
                <Icon className="size-5 text-primary" aria-hidden />
                <h2 className="font-medium">{title}</h2>
                <p className="text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}

function SampleReply() {
  const button =
    "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium [&>svg]:size-4";
  return (
    <figure
      aria-label="Example of a suggested reply"
      className="flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-lg shadow-foreground/5 sm:p-6"
    >
      <div className="flex items-start gap-3">
        <Initial name="priya" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-sm font-medium">@priya.home</p>
          <p className="w-fit rounded-2xl rounded-tl-sm bg-muted px-4 py-2.5 text-sm">
            Hi! Is the blue mug still available? Do you deliver to Pune?
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border p-4">
        <p className="flex items-center gap-1.5 text-sm font-medium text-primary">
          <Sparkles className="size-4" aria-hidden />
          Suggested reply
        </p>
        <p className="text-sm">
          Hi Priya! Yes, the blue mug is in stock at ₹349. We deliver to Pune in
          3 to 5 days. Shall I share the order link?
        </p>
        <div className="flex flex-wrap gap-2" aria-hidden>
          <span className={`${button} bg-primary text-primary-foreground`}>
            <Check />
            Approve and send
          </span>
          <span className={`${button} border`}>
            <Pencil />
            Edit
          </span>
          <span className={`${button} text-muted-foreground`}>
            <X />
            Reject
          </span>
        </div>
      </div>
    </figure>
  );
}
