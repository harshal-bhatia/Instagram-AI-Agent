import type { Metadata } from "next";
import Link from "next/link";

import { Brand } from "@/components/layout/brand";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { title: "Link expired" };

export default function AuthErrorPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <Brand href="/" />
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>That link didn&apos;t work</h1>
          </CardTitle>
          <CardDescription>
            It may have expired or already been used. Try logging in first. If
            that doesn&apos;t work, sign up again to get a new email.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Link href="/login" className={buttonVariants({ size: "lg" })}>
            Log in
          </Link>
          <Link
            href="/signup"
            className={buttonVariants({ variant: "ghost", size: "lg" })}
          >
            Sign up again
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
