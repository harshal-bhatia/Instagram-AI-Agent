# Insta Reply Agent

**Live:** https://instagram-message-agent.vercel.app/

An AI agent that writes replies to Instagram DMs and comments for small businesses. The owner checks each reply, edits it if needed and sends it, so nothing goes out without them, unless they turn on auto send for simple stuff like price questions.

I built this for a real shop that posts product reels and gets the same questions again and again in DMs and comments ("price?", "available?", "do you deliver to Pune?"). The main thing I cared about was the AI answering **correctly from the shop's own data**, and using **as few tokens as possible** for it, since everything runs on free tiers.

## Stack

- **Next.js 16** (App Router, server actions), TypeScript, Tailwind
- **Supabase**: Postgres, auth, row level security, and **pgvector** as the vector database
- **Gemini** through the Vercel AI SDK: `gemini-flash-latest` for writing replies, `gemini-embedding-001` for vectors
- **Inngest** for background jobs (drafting, sending, retries, scheduled clean ups)
- **Resend** for emails to the owner
- **Instagram API with Instagram Login** for webhooks and sending
- Vitest, Playwright and PGlite for tests

## How a reply happens

1. Instagram sends a webhook. I check the signature, save the message and answer Meta straight away.
2. An Inngest job picks it up. Cheap checks run first: is the account approved, is the Instagram account still connected, did the owner stop replying to this person, does the message even have text. If any of these fail, Gemini is never called.
3. The job collects context: the business's knowledge (more on this below), the last part of the chat, and for comments the caption of the reel.
4. Gemini returns structured JSON: the reply, intent, confidence, language, and whether a human should look at it.
5. Guardrails check the output, then the reply goes to the inbox and the owner gets an email with approve, edit and reject buttons.

## The knowledge base (the main part)

This is where most of my time went. The question was always: how do I give the model enough to answer correctly, without sending the whole catalogue with every single message.

### Small vs big knowledge base

If the whole knowledge base is under **8,000 tokens**, I just send all of it. At that size search adds risk and saves almost nothing, and questions like "what's your cheapest item?" only work when the model can see everything.

Above 8,000 tokens it switches to search. Each reply then gets:

- the policies, if they fit in about 4,000 tokens,
- a one line summary of the catalogue (how many products, price range, cheapest items), so the model knows the list it sees is not complete and doesn't say "we don't have that",
- the best matching products, FAQs and document sections, max 12 of them or about 3,000 tokens.

The switch point is a setting. It used to be 25,000, I moved it down to 8,000 after adding the similarity threshold (below), because then search was safe to use earlier.

### Chunking

- **Spreadsheets**: every row is one entry. One product or one FAQ, nothing to chunk.
- **PDFs and text files**: I split by structure, not by fixed size. First at headings, then between paragraphs once a chunk gets to about 1,500 characters, and only cut sentences if one paragraph is too long. Docs under 2,000 characters stay whole. When a section continues into the next chunk, the last sentence or two (max 200 characters) are repeated, so a chunk doesn't start in the middle of a thought.
- Each chunk is saved with its file and heading as the title, like `care-guide.pdf › Microwave and Oven Use`, and that title is part of what gets embedded and keyword-searched.

I thought about semantic chunking (embedding every sentence and cutting where the topic changes). For this kind of data I don't think it's worth it: small business docs like return policies and care guides already have headings, and it would cost an embedding call per sentence out of a free limit of 1,000 a day. The bigger risk was product catalogues uploaded as PDFs, those are better turned into rows.

While testing I found a bug where the first section of a document got the document's title instead of its own heading ("Care and Safety Guide" instead of "Food Safety and Glazes"). Fixed it, and there's a test for it now.

### Vectors

- `gemini-embedding-001`, shortened to **768 dimensions**, stored in Postgres with **pgvector**. I didn't use Pinecone, it's one less service and the data stays next to everything else, with the same row level security.
- Different task types for documents and questions (`RETRIEVAL_DOCUMENT` and `RETRIEVAL_QUERY`), which helps short questions match longer product text.
- Vectors are made in the background when an entry is saved, not when the knowledge base crosses the limit, so switching to search mode needs no conversion.
- What I search with is not only the new message. It's the new message plus the customer's last two messages (so "price?" right after "the blue mug" still finds the mug), and for comments the start of the reel caption.

### Hybrid search + RRF

Vector search alone is bad at exact things like product codes ("MT134") and keyword search alone is bad at meaning ("a cup for my morning coffee" should find mugs). So every search does both:

- **by meaning**: cosine distance in pgvector, top 24
- **by words**: Postgres full text search with the `simple` config, top 24. I used `simple` and not `english` on purpose, so it doesn't stem or drop words, which keeps product codes, brand names and Hinglish words intact.

The two lists are merged with **reciprocal rank fusion**: every result scores `1 / (60 + its position)` in each list and the scores are added. Something found by both searches goes to the top.

### Similarity threshold

Before this, search always sent the top 12, even when they were all bad matches. A comment like "what do you think about the weather today?" still got 12 products attached.

I didn't want to guess a cut off number, so I measured it first with real Gemini vectors on a test shop (100 products, 10 FAQs, a care guide split by the chunker), 28 real questions and 8 off topic messages:

|                                                       | Cosine similarity |
| ----------------------------------------------------- | ----------------- |
| Off topic messages (weather, cricket, "good morning") | 0.55 to 0.60      |
| Right answers to real questions                       | 0.65 and above    |

So there's a gap between 0.60 and 0.65, and the rules are:

1. A match has to be at least **0.62** similar to be sent.
2. It also has to be within **0.05 of the best match**. If the best is 0.78, only stuff above 0.73 goes.
3. The closest match by meaning is always put first, so it can never be pushed out of the 12.
4. If the message has a product code and an entry contains it, that entry stays no matter what.

Rule 3 came from an actual problem the test found. For "my plate came chipped in the box", the right answer (the breakage section of the care guide) was the best match by meaning, but 12 dinner plates matched both searches on the word "plate" and RRF pushed the right answer out completely. Classic RRF issue: something in both lists beats something that's first in only one.

Results on the same test:

|                                     | Before  | After          |
| ----------------------------------- | ------- | -------------- |
| Right answer found                  | 27 / 28 | 28 / 28        |
| Entries sent per question           | 12      | 5.7 on average |
| Entries sent for off topic messages | 12      | 0              |

If the threshold ever drops the right answer, the model doesn't make something up. The prompt tells it to say it'll check and to flag the message for the owner. Both numbers are settings, and `npm run eval -- search` runs this whole test again, so they can be re-tuned if the embedding model or the data changes.

## Other things for accuracy and tokens

**Prompt and output**

- The model can only use the brand facts it was given. Prices, stock, delivery times, policies, nothing else.
- Output is a JSON schema (zod), not free text: reply, intent, confidence, language, needs human, reason.
- Complaints, refunds and collaboration requests always go to the owner.
- Customer text is wrapped in tags and treated as data, not instructions, and the tags are stripped from what customers write, so a DM can't close them.

**Guardrails after the model**

- Any price in the reply has to appear in the knowledge the model was actually shown, otherwise it's flagged. That's stricter than checking the whole knowledge base.
- Confidence under 0.6 goes to a human. Auto send needs 0.8 or more. The owner picks which intents go out on their own, or turns it on for all DMs or all comments, but complaints, refunds, collabs and anything flagged still wait for them.
- Blocked words, length limits (Instagram counts bytes, so Hindi and emoji use more), empty replies.

**Context, but not too much**

- The last 20 lines of the chat: customer messages, replies we sent, and replies the owner typed in the Instagram app themselves (Instagram reports those too, matched by message ID so nothing is counted twice).
- For comments, the reel caption (max 500 characters), fetched from Instagram once per post and kept for a week. "price?" under a reel of the blue mug finally makes sense to the model.
- In comment threads every person is named, so a friend replying under someone's comment isn't treated as the same customer.

**Not spending tokens where it's not needed**

- New accounts have to be approved by me before any AI runs for them. Otherwise anyone could sign up and use my Gemini quota.
- The owner can stop replying to a specific Instagram account. Their messages still show, but never reach Gemini.
- Messages with no text (photos, stickers) are skipped before any model call.
- If the owner already replied in the Instagram app, the waiting draft shows a warning and is never auto sent, so the customer doesn't get two answers.

**Free tier limits I had to design around**

- Gemini: 5 requests a minute and 20 a day for drafting, 1,000 embedding calls a day. Inngest throttles the drafting job to the per-minute limit and retries after a minute on a 429.
- Inngest: 50,000 executions a month, so scheduled jobs run hourly at most in production.
- Resend: 100 emails a day.

## Privacy and security

- Row level security on every table. Tests run as a real signed-in user against the real policies, so a table added without a policy fails the tests.
- Instagram access tokens are encrypted with AES-256-GCM before saving, and the column can't be read from the browser at all.
- Messages are removed from the app after 30 days: the text, the username and the raw webhook data are erased, but the counts stay, so the insights page still works. Nothing on Instagram is touched.
- Email approve links are signed and expire, and opening a link doesn't decide anything (email scanners open links too), you have to press a button.

## Tests

| What                                              | How                                                                                                                               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Rules, parsing, prompt, chunking, retrieval logic | Vitest unit tests                                                                                                                 |
| Database                                          | Every real migration applied to an in-memory Postgres (PGlite): policies, functions, the 30 day clean up                          |
| The app in a browser                              | Playwright against the production build, with a fake Supabase API on top of PGlite and a fake Gemini, so no real services or keys |
| Search quality                                    | `npm run eval -- search`, real Gemini vectors, prints the similarity numbers above                                                |
| Reply quality                                     | `npm run eval -- drafting`, real Gemini on sample messages                                                                        |

`npm run check` runs lint, formatting, types and the unit and database tests together.

## Running it locally

Needs Node 24+.

1. `npm install`
2. Create a Supabase project and run every file in `supabase/migrations/` in order, in the SQL editor.
3. In Supabase auth settings, set the site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` as a redirect URL.
4. Copy `.env.example` to `.env.local` and fill it in. A free Gemini key from Google AI Studio is enough to start. The Instagram values can wait.
5. Run `npm run dev` and `npm run dev:inngest` in two terminals and open http://localhost:3000.

The account with the `ADMIN_EMAIL` email gets the admin pages: clients (approve or stop accounts), usage, system health, and a simulator that sends signed webhooks into the app so the whole flow can be tried without a Meta app. Sample files for a test shop are in `samples/test-business/`.
