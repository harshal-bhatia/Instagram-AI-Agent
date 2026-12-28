export const GENERIC_ERROR =
  "Something went wrong on our side, so nothing was changed. Please try again.";

export function sendProblem(error: string | null): {
  text: string;
  reconnect: boolean;
} {
  const raw = error ?? "";
  if (
    /access expired|disconnected|access token|session has (been invalidated|expired)/i.test(
      raw,
    )
  ) {
    return {
      text: "This reply wasn't sent because your Instagram account needs to be connected again.",
      reconnect: true,
    };
  }
  if (/outside.*window|24.?hour/i.test(raw)) {
    return {
      text: "This reply wasn't sent because Instagram only accepts a DM reply within 24 hours. You can still answer in the Instagram app.",
      reconnect: false,
    };
  }
  return {
    text: "This reply wasn't sent. Try again, or answer in the Instagram app.",
    reconnect: false,
  };
}

export const DRAFT_PROBLEM =
  "We couldn't write a reply to this one. Try again in a few minutes, or answer in the Instagram app.";

export function authProblem(code: string | undefined): string {
  switch (code) {
    case "invalid_credentials":
      return "That email and password don't match. Check them and try again.";
    case "email_not_confirmed":
      return "Confirm your email first: open the link we sent you when you signed up.";
    case "user_already_exists":
    case "email_exists":
      return "There's already an account with this email. Log in instead.";
    case "weak_password":
      return "That password is too easy to guess. Try a longer one.";
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return "Too many tries in a short time. Wait a few minutes, then try again.";
    default:
      return "That didn't work. Please try again in a moment.";
  }
}
