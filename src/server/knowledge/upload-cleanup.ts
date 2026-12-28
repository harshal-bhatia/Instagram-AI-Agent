import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";
import { isOwnUploadPath } from "@/lib/knowledge-uploads";

type Bucket = ReturnType<SupabaseClient<Database>["storage"]["from"]>;

const PAGE = 1000;

async function list(bucket: Bucket, folder: string) {
  const { data, error } = await bucket.list(folder, { limit: PAGE });
  if (error) throw new Error(`Listing uploads: ${error.message}`);
  return data;
}

export async function removeStaleUploads(
  bucket: Bucket,
  olderThan: Date,
): Promise<number> {
  const stale: string[] = [];
  // One folder per user, holding that user's uploads.
  for (const folder of await list(bucket, "")) {
    for (const file of await list(bucket, folder.name)) {
      const path = `${folder.name}/${file.name}`;
      if (
        file.created_at &&
        new Date(file.created_at) < olderThan &&
        isOwnUploadPath(folder.name, path)
      ) {
        stale.push(path);
      }
    }
  }
  for (let i = 0; i < stale.length; i += PAGE) {
    const { error } = await bucket.remove(stale.slice(i, i + PAGE));
    if (error) throw new Error(`Deleting uploads: ${error.message}`);
  }
  return stale.length;
}
