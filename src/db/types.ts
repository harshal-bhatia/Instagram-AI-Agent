export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Channel = "dm" | "comment";
export type IgAccountStatus = "active" | "token_expired" | "disconnected";
export type EventStatus =
  "received" | "processing" | "drafted" | "ignored" | "failed";
export type ReplyType = "dm" | "comment_reply" | "private_reply";
export type DraftStatus =
  | "pending"
  | "approved"
  | "edited"
  | "sending"
  | "rejected"
  | "sent"
  | "failed"
  | "expired";
export type DecisionSource =
  "dashboard" | "email" | "slack" | "telegram" | "auto";
export type KnowledgeKind = "brand_profile" | "product" | "faq" | "policy";

type Table<Row, Optional extends keyof Row = never> = {
  Row: Row;
  Insert: Omit<Row, Optional> & Partial<Pick<Row, Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

type Timestamps = { created_at: string; updated_at: string };

export type ProfileRow = Timestamps & {
  id: string;
  full_name: string | null;
};

export type IgAccountRow = Timestamps & {
  id: string;
  user_id: string;
  ig_user_id: string;
  username: string;
  display_name: string | null;
  profile_picture_url: string | null;
  access_token_encrypted: string | null;
  token_expires_at: string;
  status: IgAccountStatus;
  connected_at: string;
  ig_app_scoped_id: string | null;
  is_test: boolean;
};

export type ConversationRow = Timestamps & {
  id: string;
  user_id: string;
  ig_account_id: string;
  channel: Channel;
  external_id: string;
  participant_ig_id: string;
  participant_username: string | null;
  media_id: string | null;
  last_message_at: string | null;
  reply_window_ends_at: string | null;
};

export type EventRow = {
  id: string;
  user_id: string;
  ig_account_id: string;
  conversation_id: string | null;
  channel: Channel;
  ig_event_id: string;
  sender_ig_id: string;
  sender_username: string | null;
  text: string | null;
  media_id: string | null;
  parent_comment_id: string | null;
  raw: Json;
  status: EventStatus;
  status_reason: string | null;
  received_at: string;
  processed_at: string | null;
  cleared_at: string | null;
};

export type DraftRow = Timestamps & {
  id: string;
  user_id: string;
  ig_account_id: string;
  event_id: string;
  reply_type: ReplyType;
  text: string;
  edited_text: string | null;
  intent: string | null;
  confidence: number | null;
  needs_human: boolean;
  ai_reason: string | null;
  status: DraftStatus;
  expires_at: string | null;
  decided_by: string | null;
  decided_via: DecisionSource | null;
  decided_at: string | null;
  sent_at: string | null;
  ig_message_id: string | null;
  error: string | null;
  model: string | null;
  prompt_version: string | null;
  language: string | null;
  knowledge: Json;
  cleared_at: string | null;
};

export type SettingsRow = Timestamps & {
  user_id: string;
  require_approval_dms: boolean;
  require_approval_comments: boolean;
  auto_send_intents: string[];
  tone: string;
  reply_language: string;
  blocked_words: string[];
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  timezone: string;
  notify_email: boolean;
  notify_slack: boolean;
  notify_telegram: boolean;
};

export type KnowledgeBaseRow = Timestamps & {
  id: string;
  user_id: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  metadata: Json;
  embedding: number[] | string | null;
  embedding_model: string | null;
  search_text: string;
  chars: number;
};

export type AuditLogRow = {
  id: number;
  user_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Json;
  created_at: string;
};

export type StoppedSenderRow = {
  id: string;
  user_id: string;
  ig_account_id: string;
  sender_ig_id: string;
  sender_username: string | null;
  created_at: string;
};

export type PostRow = {
  id: string;
  user_id: string;
  ig_account_id: string;
  media_id: string;
  caption: string | null;
  media_type: string | null;
  permalink: string | null;
  fetched_at: string;
  created_at: string;
};

export type OwnerReplyRow = {
  id: string;
  user_id: string;
  ig_account_id: string;
  channel: Channel;
  thread_id: string;
  ig_message_id: string;
  text: string | null;
  raw: Json;
  sent_at: string;
  created_at: string;
};

export type AccountAccessRow = {
  user_id: string;
  status: "approved" | "stopped";
  changed_at: string;
  changed_by: string | null;
};

export type DataDeletionRequestRow = {
  id: string;
  confirmation_code: string;
  instagram_user_id: string;
  accounts_deleted: number;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow, "full_name" | keyof Timestamps>;
      ig_accounts: Table<
        IgAccountRow,
        | "id"
        | "display_name"
        | "profile_picture_url"
        | "access_token_encrypted"
        | "status"
        | "connected_at"
        | "ig_app_scoped_id"
        | "is_test"
        | keyof Timestamps
      >;
      conversations: Table<
        ConversationRow,
        | "id"
        | "participant_username"
        | "media_id"
        | "last_message_at"
        | "reply_window_ends_at"
        | keyof Timestamps
      >;
      events: Table<
        EventRow,
        | "id"
        | "conversation_id"
        | "sender_username"
        | "text"
        | "media_id"
        | "parent_comment_id"
        | "status"
        | "status_reason"
        | "received_at"
        | "processed_at"
        | "cleared_at"
      >;
      drafts: Table<
        DraftRow,
        | "id"
        | "edited_text"
        | "intent"
        | "confidence"
        | "needs_human"
        | "ai_reason"
        | "status"
        | "expires_at"
        | "decided_by"
        | "decided_via"
        | "decided_at"
        | "sent_at"
        | "ig_message_id"
        | "error"
        | "model"
        | "prompt_version"
        | "language"
        | "knowledge"
        | "cleared_at"
        | keyof Timestamps
      >;
      settings: Table<SettingsRow, Exclude<keyof SettingsRow, "user_id">>;
      knowledge_base: Table<
        KnowledgeBaseRow,
        | "id"
        | "metadata"
        | "embedding"
        | "embedding_model"
        | "search_text"
        | "chars"
        | keyof Timestamps
      >;
      audit_log: Table<
        AuditLogRow,
        "id" | "actor_id" | "entity_id" | "details" | "created_at"
      >;
      stopped_senders: Table<
        StoppedSenderRow,
        "id" | "sender_username" | "created_at"
      >;
      posts: Table<
        PostRow,
        | "id"
        | "caption"
        | "media_type"
        | "permalink"
        | "fetched_at"
        | "created_at"
      >;
      owner_replies: Table<
        OwnerReplyRow,
        "id" | "text" | "raw" | "sent_at" | "created_at"
      >;
      account_access: Table<AccountAccessRow, "changed_at" | "changed_by">;
      data_deletion_requests: Table<
        DataDeletionRequestRow,
        "id" | "accounts_deleted" | "created_at"
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      broadcast_draft_progress: {
        Args: { user_id: string; event_id: string; reply_text: string };
        Returns: undefined;
      };
      knowledge_overview: {
        Args: { p_user_id: string };
        Returns: Json;
      };
      account_insights: {
        Args: {
          p_user_id: string | null;
          p_days: number;
          p_timezone?: string;
        };
        Returns: Json;
      };
      clear_old_messages: {
        Args: { p_days?: number };
        Returns: Json;
      };
      match_knowledge: {
        Args: {
          p_user_id: string;
          p_kinds: KnowledgeKind[];
          p_keywords: string[];
          p_embedding?: number[] | null;
          p_exclude?: string[];
          p_count?: number;
        };
        Returns: {
          id: string;
          kind: KnowledgeKind;
          title: string;
          content: string;
          metadata: Json;
          chars: number;
          semantic_rank: number | null;
          keyword_rank: number | null;
          similarity: number | null;
        }[];
      };
    };
    Enums: {
      channel: Channel;
      ig_account_status: IgAccountStatus;
      event_status: EventStatus;
      reply_type: ReplyType;
      draft_status: DraftStatus;
      decision_source: DecisionSource;
      knowledge_kind: KnowledgeKind;
    };
    CompositeTypes: { [_ in never]: never };
  };
};
