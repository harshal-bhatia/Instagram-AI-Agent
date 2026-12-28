# Architecture

The knowledge base and search part is explained in the [README](../README.md). This file is about how the rest fits together and why I did things a certain way.

## Flow

```
customer DMs or comments
   │
   ▼
/api/webhooks/instagram   check signature, save once, answer Meta right away
   │
   ▼
Inngest "draft-reply"     cheap checks → pick knowledge → Gemini → guardrails → save
   │
   ├─ auto send allowed ──► "send-reply" job ──► Instagram
   │
   └─ needs the owner ──► inbox (live) + email with approve / edit / reject
                              │
                              ▼
                         "send-reply" job ──► Instagram
```

## Why these tools

- **Inngest**: Meta wants the webhook answered in a few seconds, Gemini's free tier throws 429s that need retries, and an approval can take hours. Inngest gives retries, throttling and steps that don't repeat finished work, without running my own worker on serverless.
- **Supabase**: Postgres, auth, realtime and pgvector on one free tier, and row level security keeps every client's data apart.
- **Gemini through the AI SDK**: free tier to build on, and switching model later is basically one line.
- **Next.js**: dashboard, API routes and the webhook in one codebase.

## Instagram

- Instagram API with Instagram Login, so no Facebook page is needed. The OAuth callback swaps the code for a 60 day token, encrypts it (AES-256-GCM) and subscribes the account to the `messages` and `comments` webhooks. A daily job renews tokens before they expire.
- Webhooks are checked against `X-Hub-Signature-256` on the raw body. Every message has a unique key on its Instagram ID, so Meta retrying a webhook doesn't create duplicates.
- Instagram also sends us copies of what the shop itself sends. Those are stored as owner replies, used as context for the AI and never answered.
- In a comment thread the customer is whoever wrote the top level comment. Someone replying under it doesn't take the conversation over.
- Meta's deauthorize and data deletion callbacks are there and verify the `signed_request`. The privacy policy and data deletion pages are in `archive/legal-pages.zip` for now, they need to come back before App Review.

## Drafting

- Steps run in this order on purpose: the cheap checks first (account approved, Instagram connected, sender not stopped, message has text), so a message that won't be answered never costs a Gemini call.
- Gemini calls are throttled to the free tier's 5 a minute, and a 429 waits a minute and retries.
- Every draft saves the prompt version, the model and which knowledge entries were sent, so if a reply is wrong I can see if the right entry was missing.
- If a message can't be embedded (no key, Gemini down, rate limit) the search falls back to keywords instead of failing.
- No HNSW index on the vectors, on purpose. Every search is for one account (max 5,000 entries), which Postgres compares exactly in milliseconds, and an approximate index filters by account after searching, so it can return too few matches.

## Approving and sending

- A draft only moves out of `pending` if it's still pending, and the send job only claims it if nobody else did (conditional updates). So a double click, or a click racing auto send, can't send twice.
- The inbox and the email review page decide through the same function, same rules.
- Email links are signed, work for one draft, expire after 8 days, and opening one decides nothing, because email scanners open links on their own.
- Instagram deadlines: DMs 24 hours after the customer's last message, private replies 7 days after the comment. An hourly job expires drafts past that.
- If the owner already replied in the Instagram app after the message, the waiting draft shows a warning and is never auto sent.
- Auto send is off by default and never applies to complaints, refunds, collaborations or anything under 80% confidence.

## Live updates

Drafts stream into the inbox while Gemini writes them:

```
Gemini ──stream──► Inngest job ──rpc──► realtime.send() ──websocket──► browser
```

The job sends the reply so far at most every 250 ms on a private channel per user (`user:<id>`), protected by a policy on `realtime.messages`. Triggers on messages and drafts announce every change, so pages refresh without polling. Streamed text isn't checked by the guardrails yet, so there's no approve button until the draft is saved.

## Accounts and access

- New accounts wait for my approval before any AI or email runs for them. I get an email per sign-up and approve or stop accounts on the clients page.
- The admin is whoever signs in with `ADMIN_EMAIL`. Every admin page checks that itself and answers "not found" to everyone else.
- Clients never see technical stuff (confidence, token counts, raw errors), that's rendered on the server only for the admin.

## Data

| Table                               | What's in it                                                             |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `ig_accounts`                       | connected Instagram accounts, encrypted token                            |
| `conversations`                     | one per DM customer or per top level comment                             |
| `events`                            | every incoming DM or comment                                             |
| `drafts`                            | AI reply, intent, confidence, the owner's edit and decision, send result |
| `knowledge_base`                    | products, FAQs, policies, document sections, with vectors                |
| `owner_replies`                     | what the shop wrote itself in the Instagram app                          |
| `posts`                             | reel captions, refreshed weekly                                          |
| `stopped_senders`                   | Instagram accounts the owner doesn't want replies for                    |
| `account_access`                    | which accounts I approved or stopped                                     |
| `settings`, `profiles`, `audit_log` | the usual                                                                |

After 30 days a daily job erases what messages said and who sent them, but keeps the counts, so insights still work.

## Security

- Row level security on every table, and explicit grants, because new Supabase projects don't grant anything by default. Users only write their own profile, settings, knowledge and stopped list. Everything from Instagram is written by the server.
- The token column can't be selected from the browser at all, even by its owner.
- Every env variable is validated with zod when the server starts.
- Customer messages go to Gemini. On the free tier Google can use them to improve its models, so a real client should be on a paid key.

## Code layout

- `src/app`: routes only, kept thin.
- `src/server`: the actual logic (drafting, retrieval, Instagram, approvals, emails). It doesn't import anything from Next.js, so it's easy to test and could move to a separate worker later.
- `src/lib`: glue, like env, Supabase clients, auth.
