import {
  parseEnv,
  shouldSkipEnvValidation,
  type Env,
  type EnvSource,
} from "./env-schema";

const rawEnv: EnvSource = {
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
};

export const env: Env = shouldSkipEnvValidation()
  ? (rawEnv as Env)
  : parseEnv(rawEnv);
