import { describe, expect, it, vi } from "vitest";

import { createInstagramApi, InstagramApiError } from "@/server/instagram/api";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeApi(responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  const api = createInstagramApi({
    appId: "app-id",
    appSecret: "app-secret",
    graphVersion: "v27.0",
    fetch,
  });
  return { api, fetch };
}

describe("instagram api", () => {
  it("builds the authorize URL with the business scopes", () => {
    const { api } = makeApi([]);
    const url = new URL(
      api.authorizeUrl("https://app.example/api/instagram/callback", "xyz"),
    );
    expect(url.origin + url.pathname).toBe(
      "https://www.instagram.com/oauth/authorize",
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "app-id",
      redirect_uri: "https://app.example/api/instagram/callback",
      response_type: "code",
      state: "xyz",
      scope:
        "instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments",
    });
  });

  it("exchanges a code, unwrapping the data array and stripping #_", async () => {
    const { api, fetch } = makeApi([
      jsonResponse({
        data: [
          {
            access_token: "short",
            user_id: 12345,
            permissions: "instagram_business_basic",
          },
        ],
      }),
    ]);
    const result = await api.exchangeCode("abc#_", "https://cb");
    expect(result).toMatchObject({ access_token: "short", user_id: "12345" });

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.instagram.com/oauth/access_token");
    expect(init?.method).toBe("POST");
    expect((init?.body as URLSearchParams).get("code")).toBe("abc");
    expect((init?.body as URLSearchParams).get("grant_type")).toBe(
      "authorization_code",
    );
  });

  it("reads an unwrapped profile and keeps user_id separate from id", async () => {
    const { api, fetch } = makeApi([
      jsonResponse({
        id: "app-scoped-1",
        user_id: "17841400000000001",
        username: "shop",
      }),
    ]);
    const profile = await api.getProfile("token");
    expect(profile).toMatchObject({
      id: "app-scoped-1",
      user_id: "17841400000000001",
      username: "shop",
    });
    expect(String(fetch.mock.calls[0]![0])).toContain(
      "https://graph.instagram.com/v27.0/me?",
    );
  });

  it("raises InstagramApiError with Meta's message on failure", async () => {
    const { api } = makeApi([
      jsonResponse(
        {
          error_type: "OAuthException",
          code: 400,
          error_message: "Matching code was not found or was already used",
        },
        400,
      ),
    ]);
    const error = await api.exchangeCode("used", "https://cb").catch((e) => e);
    expect(error).toBeInstanceOf(InstagramApiError);
    expect(error.message).toMatch(/already used/);
    expect(error.status).toBe(400);
  });

  it("rejects a response with an unexpected shape", async () => {
    const { api } = makeApi([jsonResponse({ unexpected: true })]);
    await expect(api.exchangeForLongLivedToken("short")).rejects.toThrow(
      /unexpected response/,
    );
  });
});

describe("sending", () => {
  it("sends a DM with a bearer token and a JSON body", async () => {
    const { api, fetch } = makeApi([
      jsonResponse({ recipient_id: "igsid-1", message_id: "mid-1" }),
    ]);
    await expect(
      api.sendMessage("tok", { id: "igsid-1" }, "Hi there"),
    ).resolves.toMatchObject({ message_id: "mid-1" });

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://graph.instagram.com/v27.0/me/messages");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tok");
    expect(JSON.parse(String(init?.body))).toEqual({
      recipient: { id: "igsid-1" },
      message: { text: "Hi there" },
    });
  });

  it("sends a private reply to a comment", async () => {
    const { api, fetch } = makeApi([jsonResponse({ message_id: "mid-2" })]);
    await api.sendMessage("tok", { comment_id: "c-9" }, "Check your DMs");
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({
      recipient: { comment_id: "c-9" },
      message: { text: "Check your DMs" },
    });
  });

  it("posts a public comment reply", async () => {
    const { api, fetch } = makeApi([jsonResponse({ id: "1787" })]);
    await expect(api.replyToComment("tok", "c-9", "Thanks!")).resolves.toEqual({
      id: "1787",
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://graph.instagram.com/v27.0/c-9/replies");
    expect(JSON.parse(String(init?.body))).toEqual({ message: "Thanks!" });
  });

  it("surfaces Instagram's error message and status", async () => {
    const { api } = makeApi([
      jsonResponse(
        {
          error: { message: "This message is sent outside of allowed window." },
        },
        400,
      ),
    ]);
    const error = await api
      .sendMessage("tok", { id: "x" }, "late")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InstagramApiError);
    expect(error).toMatchObject({
      status: 400,
      message:
        "Sending the message failed: This message is sent outside of allowed window.",
    });
  });
});
