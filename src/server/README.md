# src/server

Business logic lives here: AI drafting, the Instagram client, approval rules and notification adapters. Code arrives from phase 1 onward.

**Rule:** nothing in this folder imports from `next/*`. Routes in `src/app/` call into these modules, never the other way round. That keeps the logic easy to unit test and lets it move to a separate worker later without changes.
