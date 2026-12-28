import {
  ADMIN,
  APP_URL,
  GEMINI_PORT,
  INNGEST_PORT,
  PASSWORD,
  SUPABASE_PORT,
} from "./settings";
import { startGemini } from "./stand-ins/gemini";
import { startSupabase } from "./stand-ins/supabase";

export default async function globalSetup() {
  const supabase = await startSupabase(SUPABASE_PORT);
  const gemini = await startGemini(GEMINI_PORT);
  const admin = await supabase.addUser(ADMIN, PASSWORD, "Asha Admin");
  await supabase.db.rows(
    "insert into public.account_access (user_id, status) values ($1, 'approved')",
    [admin.id],
  );

  await fetch(`${APP_URL}/api/inngest`, { method: "PUT" });
  for (let i = 0; ; i++) {
    const response = await fetch(`http://127.0.0.1:${INNGEST_PORT}/dev`);
    const { functions } = (await response.json()) as { functions?: unknown[] };
    if (functions?.length) break;
    if (i === 60) throw new Error("The job runner didn't find the app's jobs.");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  return async () => {
    supabase.server.closeAllConnections();
    gemini.closeAllConnections();
    supabase.server.close();
    gemini.close();
    await supabase.db.close();
  };
}
