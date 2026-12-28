import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

const SUPABASE = `
  create schema extensions;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public, extensions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    raw_user_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

  create schema storage;
  grant usage on schema storage to authenticated, service_role;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text
  );
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to authenticated, service_role;
  create function storage.foldername(name text) returns text[] language sql
    immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;

  create schema realtime;
  grant usage on schema realtime to authenticated, service_role;
  create table realtime.messages (
    id bigint generated always as identity, topic text, extension text,
    event text, payload jsonb, private boolean
  );
  alter table realtime.messages enable row level security;
  grant select on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql stable as
    $$ select current_setting('realtime.topic', true) $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language sql as
    $$ insert into realtime.messages (payload, event, topic, private, extension)
       values (payload, event, topic, private, 'broadcast') $$;
`;

export const MIGRATIONS = path.resolve("supabase/migrations");

export type TestDatabase = Awaited<ReturnType<typeof createDatabase>>;

export async function createDatabase() {
  const db = new PGlite({ extensions: { vector } });
  await db.exec(SUPABASE);
  for (const file of readdirSync(MIGRATIONS).sort()) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${String(error)}`);
    }
  }

  type Params = unknown[];
  const rows = async <T>(sql: string, params: Params = []) =>
    (await db.query<T>(sql, params)).rows;

  const runAs = (role: string, userId: string) =>
    async function run<T = Record<string, unknown>>(
      sql: string,
      params: Params = [],
    ): Promise<T[]> {
      return db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
          userId,
        ]);
        await tx.query("select set_config('realtime.topic', $1, true)", [
          `user:${userId}`,
        ]);
        await tx.exec(`set local role ${role}`);
        return (await tx.query<T>(sql, params)).rows;
      });
    };

  return {
    rows,
    asUser: (userId: string) => runAs("authenticated", userId),
    asVisitor: runAs("anon", ""),
    asServer: runAs("service_role", ""),
    async addUser(email: string) {
      const [user] = await rows<{ id: string }>(
        "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
        [email, { full_name: email.split("@")[0] }],
      );
      return user!.id;
    },
    async addAccount(userId: string, { test = false } = {}) {
      const [account] = await rows<{ id: string }>(
        `insert into public.ig_accounts
           (user_id, ig_user_id, username, access_token_encrypted, token_expires_at, is_test)
         values ($1, gen_random_uuid()::text, 'shop', 'secret-token', now() + interval '60 days', $2)
         returning id`,
        [userId, test],
      );
      return account!.id;
    },
    close: () => db.close(),
  };
}
