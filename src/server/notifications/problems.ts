export const PROBLEM_KINDS = [
  "draft_failed",
  "send_failed",
  "instagram_access",
  "indexing_failed",
] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];

export const PROBLEM_EMAIL_PERIOD = "6h";

export type OwnerProblem = {
  title: string;
  text: string;
  button: string;
  path: string;
};

export const PROBLEMS: Record<
  ProblemKind,
  {
    admin: { title: string; text: string };
    owner: OwnerProblem | null;
  }
> = {
  draft_failed: {
    admin: {
      title: "Drafting a reply failed",
      text: "The AI couldn't write a reply after every retry. The owner can try again from their dashboard.",
    },
    owner: {
      title: "A customer message has no reply yet",
      text: "The AI couldn't write a reply after several tries. The message is safe on your dashboard, where you can try again. Other messages may be affected too.",
      button: "Open the dashboard",
      path: "/dashboard",
    },
  },
  send_failed: {
    admin: {
      title: "Sending an approved reply failed",
      text: "An approved reply couldn't be sent to Instagram. The owner can try again from their inbox.",
    },
    owner: {
      title: "An approved reply wasn't sent",
      text: "A reply you approved couldn't be sent to Instagram. It's in your inbox, where you can try again. Other replies may be affected too.",
      button: "Open the inbox",
      path: "/dashboard/inbox",
    },
  },
  instagram_access: {
    admin: {
      title: "Renewing Instagram access failed",
      text: "The account's Instagram token has under 3 days left, or has run out, and couldn't be renewed. The owner may need to reconnect.",
    },
    owner: {
      title: "Reconnect your Instagram account",
      text: "The app couldn't renew its access to your Instagram account. Once access runs out, it can't receive messages or send replies until you reconnect.",
      button: "Open the dashboard",
      path: "/dashboard",
    },
  },
  indexing_failed: {
    admin: {
      title: "Indexing knowledge failed",
      text: "Some knowledge entries have no vectors for smart search. Replies still work, but with a large knowledge base the AI may miss facts in those entries. The app keeps trying.",
    },
    owner: null,
  },
};
