"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { useBrowserTimeZone } from "@/lib/use-browser-time-zone";

import { signIn, signUp, type AuthFormState } from "./actions";

type Mode = "login" | "signup";

const COPY = {
  login: {
    title: "Log in",
    description: "Welcome back. Enter your email and password.",
    submit: "Log in",
    pending: "Logging in…",
    switchText: "New here?",
    switchLink: { href: "/signup", label: "Create an account" },
  },
  signup: {
    title: "Create your account",
    description: "Next, you'll connect Instagram and add what you sell.",
    submit: "Create account",
    pending: "Creating account…",
    switchText: "Already have an account?",
    switchLink: { href: "/login", label: "Log in" },
  },
} as const;

export function AuthForm({ mode }: { mode: Mode }) {
  const action = mode === "login" ? signIn : signUp;
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    action,
    {},
  );
  const timeZone = useBrowserTimeZone();
  const copy = COPY[mode];

  if (state.message) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <h1>Check your email</h1>
          </CardTitle>
          <CardDescription>{state.message}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1>{copy.title}</h1>
        </CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <form action={formAction}>
        <CardContent className="flex flex-col gap-4">
          {mode === "signup" && (
            <>
              <input type="hidden" name="timeZone" value={timeZone ?? ""} />
              <Field label="Your name" htmlFor="fullName">
                <Input
                  id="fullName"
                  name="fullName"
                  autoComplete="name"
                  required
                />
              </Field>
            </>
          )}
          <Field label="Email" htmlFor="email">
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              defaultValue={state.email}
              required
            />
          </Field>
          <Field
            label="Password"
            htmlFor="password"
            hint={mode === "signup" ? "At least 8 characters." : undefined}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              minLength={mode === "signup" ? 8 : undefined}
              required
            />
          </Field>
          {state.error && <Notice tone="error">{state.error}</Notice>}
        </CardContent>
        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending ? copy.pending : copy.submit}
          </Button>
          <p className="text-sm text-muted-foreground">
            {copy.switchText}{" "}
            <Link
              href={copy.switchLink.href}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {copy.switchLink.label}
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
