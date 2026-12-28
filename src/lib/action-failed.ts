import "server-only";

import type { CurrentUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/form-state";

import { GENERIC_ERROR } from "./friendly-errors";

export function actionFailed(
  user: CurrentUser,
  what: string,
  error: unknown,
): FormState & { error: string } {
  const detail =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : String(error);
  console.error(`[actions] ${what} failed`, detail);
  return {
    error: user.isAdmin ? `${GENERIC_ERROR} (Admin: ${detail})` : GENERIC_ERROR,
  };
}
