import { z } from "zod";

export const INSTAGRAM_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
] as const;

export const WEBHOOK_FIELDS = ["messages", "comments"] as const;

const AUTHORIZE_URL = "https://www.instagram.com/oauth/authorize";
const TOKEN_URL = "https://api.instagram.com/oauth/access_token";
const GRAPH_URL = "https://graph.instagram.com";

export class InstagramApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
    this.name = "InstagramApiError";
  }
}

type Fetch = typeof fetch;

export type InstagramApiOptions = {
  appId: string;
  appSecret: string;
  graphVersion: string;
  fetch?: Fetch;
};

const shortLivedTokenSchema = z.object({
  access_token: z.string(),
  user_id: z.union([z.string(), z.number()]).transform(String),
  permissions: z.union([z.string(), z.array(z.string())]).optional(),
});

const longLivedTokenSchema = z.object({
  access_token: z.string(),
  expires_in: z.number(),
});

const profileSchema = z.object({
  id: z.string(),
  user_id: z.union([z.string(), z.number()]).transform(String),
  username: z.string(),
  name: z.string().optional(),
  profile_picture_url: z.string().optional(),
  account_type: z.string().optional(),
});

export type InstagramProfile = z.infer<typeof profileSchema>;

function unwrap(body: unknown): unknown {
  if (
    typeof body === "object" &&
    body !== null &&
    "data" in body &&
    Array.isArray((body as { data: unknown }).data)
  ) {
    return (body as { data: unknown[] }).data[0];
  }
  return body;
}

function errorMessage(body: unknown, fallback: string) {
  if (typeof body === "object" && body !== null) {
    const b = body as Record<string, unknown>;
    const nested = b.error as Record<string, unknown> | undefined;
    const message = nested?.message ?? b.error_message ?? b.message;
    if (typeof message === "string") return message;
  }
  return fallback;
}

export function createInstagramApi(options: InstagramApiOptions) {
  const doFetch = options.fetch ?? fetch;
  const graph = (path: string) => `${GRAPH_URL}/${options.graphVersion}${path}`;

  async function request<T>(
    url: string,
    init: RequestInit,
    schema: z.ZodType<T>,
    what: string,
  ): Promise<T> {
    const response = await doFetch(url, { ...init, cache: "no-store" });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new InstagramApiError(
        `${what} failed: ${errorMessage(body, response.statusText)}`,
        response.status,
        body,
      );
    }
    const parsed = schema.safeParse(unwrap(body));
    if (!parsed.success) {
      throw new InstagramApiError(
        `${what} returned an unexpected response`,
        response.status,
        body,
      );
    }
    return parsed.data;
  }

  return {
    authorizeUrl(redirectUri: string, state: string) {
      const url = new URL(AUTHORIZE_URL);
      url.searchParams.set("client_id", options.appId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", INSTAGRAM_SCOPES.join(","));
      url.searchParams.set("state", state);
      url.searchParams.set("enable_fb_login", "false");
      return url.toString();
    },

    exchangeCode(code: string, redirectUri: string) {
      const body = new URLSearchParams({
        client_id: options.appId,
        client_secret: options.appSecret,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        // Instagram sometimes appends "#_" to the code in the redirect.
        code: code.replace(/#_$/, ""),
      });
      return request(
        TOKEN_URL,
        { method: "POST", body },
        shortLivedTokenSchema,
        "Exchanging the authorization code",
      );
    },

    exchangeForLongLivedToken(shortLivedToken: string) {
      const url = new URL(`${GRAPH_URL}/access_token`);
      url.searchParams.set("grant_type", "ig_exchange_token");
      url.searchParams.set("client_secret", options.appSecret);
      url.searchParams.set("access_token", shortLivedToken);
      return request(
        url.toString(),
        { method: "GET" },
        longLivedTokenSchema,
        "Getting a long-lived token",
      );
    },

    refreshLongLivedToken(token: string) {
      const url = new URL(`${GRAPH_URL}/refresh_access_token`);
      url.searchParams.set("grant_type", "ig_refresh_token");
      url.searchParams.set("access_token", token);
      return request(
        url.toString(),
        { method: "GET" },
        longLivedTokenSchema,
        "Refreshing the access token",
      );
    },

    getProfile(token: string) {
      const url = new URL(graph("/me"));
      url.searchParams.set(
        "fields",
        "id,user_id,username,name,profile_picture_url,account_type",
      );
      url.searchParams.set("access_token", token);
      return request(
        url.toString(),
        { method: "GET" },
        profileSchema,
        "Loading the Instagram profile",
      );
    },

    getMedia(token: string, mediaId: string) {
      const url = new URL(graph(`/${encodeURIComponent(mediaId)}`));
      url.searchParams.set("fields", "id,caption,media_type,permalink");
      url.searchParams.set("access_token", token);
      return request(
        url.toString(),
        { method: "GET" },
        z
          .object({
            id: z.string(),
            caption: z.string().optional(),
            media_type: z.string().optional(),
            permalink: z.string().optional(),
          })
          .loose(),
        "Loading the post",
      );
    },

    subscribeToWebhooks(token: string) {
      const url = new URL(graph("/me/subscribed_apps"));
      url.searchParams.set("subscribed_fields", WEBHOOK_FIELDS.join(","));
      url.searchParams.set("access_token", token);
      return request(
        url.toString(),
        { method: "POST" },
        z.object({ success: z.boolean() }).loose(),
        "Subscribing to webhooks",
      );
    },

    sendMessage(
      token: string,
      recipient: { id: string } | { comment_id: string },
      text: string,
    ) {
      return request(
        graph("/me/messages"),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ recipient, message: { text } }),
        },
        z
          .object({
            message_id: z.string(),
            recipient_id: z.string().optional(),
          })
          .loose(),
        "Sending the message",
      );
    },

    replyToComment(token: string, commentId: string, text: string) {
      return request(
        graph(`/${encodeURIComponent(commentId)}/replies`),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ message: text }),
        },
        z.object({ id: z.string() }).loose(),
        "Replying to the comment",
      );
    },
  };
}

export type InstagramApi = ReturnType<typeof createInstagramApi>;
