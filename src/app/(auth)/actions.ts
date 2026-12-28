"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { isAdminEmail } from "@/lib/auth/admin";
import { env } from "@/lib/env";
import { authProblem } from "@/lib/friendly-errors";
import { inngest, signedUpEvent } from "@/lib/inngest/client";
import { serverEnv } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isValidTimeZone } from "@/lib/time";
import { setAccess } from "@/server/access";

export type AuthFormState = {
  error?: string;
  message?: string;
  email?: string;
};

const email = z.email("Enter a valid email address.");

const signInSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
});

const signUpSchema = z.object({
  fullName: z.string().trim().min(1, "Enter your name.").max(100),
  email,
  password: z.string().min(8, "Use at least 8 characters for your password."),
  timeZone: z.string().optional(),
});

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the form and try again.";
}

export async function signIn(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      error: firstIssue(parsed.error),
      email: String(formData.get("email") ?? ""),
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { error: authProblem(error.code), email: parsed.data.email };
  }

  redirect("/dashboard");
}

export async function signUp(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      error: firstIssue(parsed.error),
      email: String(formData.get("email") ?? ""),
    };
  }

  const { fullName, timeZone, ...credentials } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...credentials,
    options: {
      data: { full_name: fullName },
      emailRedirectTo: `${env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/dashboard`,
    },
  });
  if (error) {
    console.error("[auth] signing up failed", error.code, error.message);
    return { error: authProblem(error.code), email: credentials.email };
  }

  if (data.user && timeZone && isValidTimeZone(timeZone)) {
    await saveTimeZone(data.user.id, timeZone);
  }
  // supabase hands back a user with no identities when the email is taken
  if (data.user?.identities?.length) {
    await askForApproval(data.user.id, fullName, credentials.email);
  }

  if (data.session) {
    redirect("/dashboard");
  }

  return {
    message: `We sent a confirmation link to ${credentials.email}. Open it to finish creating your account.`,
    email: credentials.email,
  };
}

async function saveTimeZone(userId: string, timezone: string) {
  const { error } = await createAdminClient()
    .from("settings")
    .update({ timezone })
    .eq("user_id", userId);
  if (error) console.error("[auth] saving the time zone:", error.message);
}

async function askForApproval(userId: string, name: string, email: string) {
  try {
    if (isAdminEmail(email, serverEnv.ADMIN_EMAIL)) {
      await setAccess(createAdminClient(), {
        userId,
        status: "approved",
        adminId: userId,
      });
      return;
    }
    await inngest.send(signedUpEvent(userId, name, email));
  } catch (error) {
    console.error("[auth] approval step failed", error);
  }
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
