export const APP_PORT = 3100;
export const SUPABASE_PORT = 54399;
export const GEMINI_PORT = 54398;
export const INNGEST_PORT = 8299;

export const APP_URL = `http://localhost:${APP_PORT}`;
export const SUPABASE_URL = `http://127.0.0.1:${SUPABASE_PORT}`;

export const SECRET_KEY = "test-secret-key";
export const TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

export const PASSWORD = "password-for-tests";
export const ADMIN = "admin@example.test";

export const APP_ENV = {
  NEXT_DIST_DIR: ".next-e2e",
  NEXT_PUBLIC_APP_URL: APP_URL,
  NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
  SUPABASE_SECRET_KEY: SECRET_KEY,
  TOKEN_ENCRYPTION_KEY,
  ADMIN_EMAIL: ADMIN,
  GOOGLE_GENERATIVE_AI_API_KEY: "test-gemini-key",
  GEMINI_BASE_URL: `http://127.0.0.1:${GEMINI_PORT}`,
  GEMINI_REQUESTS_PER_MINUTE: "1000",
  SMART_SEARCH_FROM_TOKENS: "",
  INSTAGRAM_APP_ID: "",
  INSTAGRAM_APP_SECRET: "test-app-secret",
  INSTAGRAM_WEBHOOK_VERIFY_TOKEN: "",
  META_APP_SECRET: "",
  RESEND_API_KEY: "",
  INNGEST_DEV: `http://127.0.0.1:${INNGEST_PORT}`,
  INNGEST_EVENT_KEY: "test",
  INNGEST_SIGNING_KEY: "",
};
