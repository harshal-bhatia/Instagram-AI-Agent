import { z } from "zod";

function isOriginOnly(value: string) {
  return new URL(value).pathname.replace(/\/+$/, "") === "";
}

const optionalString = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const optionalFraction = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.coerce
    .number()
    .min(0, "Use a number from 0 to 1, such as 0.62.")
    .max(1, "Use a number from 0 to 1, such as 0.62.")
    .optional(),
);

export const envSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_URL: z
    .url()
    .refine((value) => !URL.canParse(value) || isOriginOnly(value), {
      message:
        "Use only the project URL, such as https://abc.supabase.co, without /rest/v1 or any other path.",
    }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export const serverEnvSchema = z.object({
  SUPABASE_SECRET_KEY: z.string().min(1),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .refine((value) => Buffer.from(value, "base64").length === 32, {
      message:
        "Must be 32 random bytes encoded as base64. Generate one with: node -e \"console.log(require('crypto').randomBytes(32).toString('base64'))\"",
    }),

  INSTAGRAM_APP_ID: optionalString,
  INSTAGRAM_APP_SECRET: optionalString,
  INSTAGRAM_WEBHOOK_VERIFY_TOKEN: optionalString,
  META_APP_SECRET: optionalString,
  INSTAGRAM_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, "Use a version such as v27.0.")
    .default("v27.0"),

  GOOGLE_GENERATIVE_AI_API_KEY: optionalString,
  GEMINI_BASE_URL: optionalString.pipe(z.url().optional()),
  GEMINI_MODEL: z.string().min(1).default("gemini-flash-latest"),
  GEMINI_THINKING_LEVEL: z
    .enum(["default", "minimal", "low", "medium", "high"])
    .default("low"),
  GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
  SMART_SEARCH_FROM_TOKENS: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z.coerce
      .number()
      .int("Use a whole number of tokens, such as 8000.")
      .min(0, "Use 0 or more.")
      .max(250_000, "Use at most 250000.")
      .default(8_000),
  ),
  SEARCH_MIN_SIMILARITY: optionalFraction,
  SEARCH_SIMILARITY_MARGIN: optionalFraction,
  GEMINI_REQUESTS_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .default(5),

  // Email notifications. Switch on once RESEND_API_KEY is set.
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z
    .string()
    .min(3)
    .default("Insta Reply Agent <onboarding@resend.dev>"),
  ADMIN_EMAIL: optionalString.pipe(z.email().optional()),
});

export type Env = z.infer<typeof envSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

export type EnvSource = Record<string, string | undefined>;

function parseWith<T extends z.ZodType>(
  schema: T,
  source: EnvSource,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(
      `Invalid or missing environment variables:\n${problems}\n` +
        "Copy .env.example to .env.local and fill in the values.",
    );
  }
  return result.data;
}

export function parseEnv(source: EnvSource): Env {
  return parseWith(envSchema, source);
}

export function parseServerEnv(source: EnvSource): ServerEnv {
  return parseWith(serverEnvSchema, source);
}

export function shouldSkipEnvValidation(source: EnvSource = process.env) {
  return source.SKIP_ENV_VALIDATION === "1";
}
