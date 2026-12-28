import "server-only";

import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { serverEnv } from "@/lib/server-env";
import { createClient } from "@/lib/supabase/server";

import { isAdminEmail } from "./admin";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string | null;
  isAdmin: boolean;
};

export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) {
    redirect("/login");
  }

  const userId = data.claims.sub;
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", userId)
    .maybeSingle();

  const email = typeof data.claims.email === "string" ? data.claims.email : "";
  return {
    id: userId,
    email,
    fullName: profile?.full_name ?? null,
    isAdmin: isAdminEmail(email, serverEnv.ADMIN_EMAIL),
  };
});

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user.isAdmin) notFound();
  return user;
}
