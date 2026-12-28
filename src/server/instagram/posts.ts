import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";

import { isMissingTable } from "../stopped-senders";

type Db = SupabaseClient<Database>;

const DAY = 24 * 60 * 60 * 1000;
export const CAPTION_REFRESH_MS = 7 * DAY;

export function captionNeedsFetching(
  fetchedAt: string | null,
  now = Date.now(),
): boolean {
  return fetchedAt === null || now - Date.parse(fetchedAt) > CAPTION_REFRESH_MS;
}

export type PostDetails = {
  caption: string | null;
  mediaType: string | null;
  permalink: string | null;
};

export async function savePost(
  db: Db,
  input: {
    userId: string;
    igAccountId: string;
    mediaId: string;
  } & PostDetails,
) {
  const { error } = await db.from("posts").upsert(
    {
      user_id: input.userId,
      ig_account_id: input.igAccountId,
      media_id: input.mediaId,
      caption: input.caption,
      media_type: input.mediaType,
      permalink: input.permalink,
      fetched_at: new Date().toISOString(),
    },
    { onConflict: "ig_account_id,media_id" },
  );
  if (error && !isMissingTable(error)) {
    throw new Error(`Saving the post: ${error.message}`);
  }
}
