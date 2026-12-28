# Email notifications

When a draft waits for the owner, they get an email with the customer's message, the suggested reply and approve, edit and reject buttons. Auto sent replies don't send an email.

## Setup

1. Create an API key at [resend.com](https://resend.com) and put it in `.env.local` as `RESEND_API_KEY`.
2. Restart `npm run dev` and `npm run dev:inngest`.
3. Press **Send a test email** in Settings → Notifications.

With the default sender (`onboarding@resend.dev`) Resend only delivers to the email you signed up to Resend with. To email clients, verify a domain in Resend and set `EMAIL_FROM`. Free plan is 3,000 emails a month and 100 a day.

## Review links

The buttons open a page for that one draft that works without signing in, for 8 days. The link is signed, so it can't be changed to point at another draft. Opening it doesn't decide anything, you have to press the button on the page, because email scanners open links automatically.

While `NEXT_PUBLIC_APP_URL` is localhost, the links only open on the computer running the app.

## Quiet hours

Off by default. During the owner's quiet hours drafts are still written, but instead of one email per draft they get one summary when quiet hours end.

## When something breaks

If a job fails after all retries, whoever can act on it is told, max once every six hours per account and problem:

| Problem                           | Owner            | Admin |
| --------------------------------- | ---------------- | ----- |
| The AI couldn't answer a message  | yes, plain words | yes   |
| An approved reply wasn't sent     | yes, plain words | yes   |
| Instagram access can't be renewed | yes, plain words | yes   |
| Knowledge couldn't be indexed     | no               | yes   |

The owner never sees the technical error. The admin (`ADMIN_EMAIL`) gets the error and the account, any time of day. The admin also gets an email for every new sign-up waiting for approval.
