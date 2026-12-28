import { Notice } from "@/components/ui/notice";
import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { getAccess } from "@/server/access";

export async function AccessBanner() {
  const user = await getCurrentUser();
  if (user.isAdmin) return null;
  const access = await getAccess(await createClient(), user.id);
  if (access === "approved") return null;

  return (
    <div className="mx-auto mb-6 w-full max-w-4xl">
      {access === "waiting" ? (
        <Notice tone="info">
          <span className="font-medium">
            Your account is waiting for approval.
          </span>{" "}
          You can add your products and connect Instagram now. Replies start as
          soon as you&apos;re approved.
        </Notice>
      ) : (
        <Notice tone="warning">
          <span className="font-medium">
            Replies are paused for your account.
          </span>{" "}
          Your messages are still saved here. Get in touch if you think this is
          a mistake.
        </Notice>
      )}
    </div>
  );
}
