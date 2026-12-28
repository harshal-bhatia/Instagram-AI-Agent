import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

export type FakeDb = SupabaseClient<Database> & {
  tables: Record<string, Row[]>;
};

function parseOr(expression: string): Filter {
  const parts = expression.split(",").map((part) => {
    const [column, op, ...rest] = part.split(".");
    const value = rest.join(".");
    if (op !== "eq") throw new Error(`fake db: unsupported or() op ${op}`);
    return (row: Row) => String(row[column]) === value;
  });
  return (row) => parts.some((test) => test(row));
}

export function createFakeDb(
  tables: Record<string, Row[]> = {},
  users: Record<string, { email: string }> = {},
): FakeDb {
  let nextId = 1;

  function builder(table: string) {
    tables[table] ??= [];
    const filters: Filter[] = [];
    let action: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: Row[] = [];
    let values: Row = {};
    let conflict: string[] = [];
    let max = Infinity;

    const run = (): { data: Row[]; error: null } => {
      const rows = tables[table];
      const matches = rows.filter((row) => filters.every((f) => f(row)));
      switch (action) {
        case "select":
          return { data: matches.slice(0, max), error: null };
        case "insert": {
          const added = payload.map((row) => ({
            id: `id-${nextId++}`,
            ...row,
          }));
          rows.push(...added);
          return { data: added, error: null };
        }
        case "update":
          for (const row of matches) Object.assign(row, values);
          return { data: matches, error: null };
        case "delete":
          tables[table] = rows.filter((row) => !matches.includes(row));
          return { data: matches, error: null };
        case "upsert": {
          const result: Row[] = [];
          for (const row of payload) {
            const existing = rows.find((r) =>
              conflict.every((column) => r[column] === row[column]),
            );
            if (existing) {
              Object.assign(existing, row);
              result.push(existing);
            } else {
              const added = { id: `id-${nextId++}`, ...row };
              rows.push(added);
              result.push(added);
            }
          }
          return { data: result, error: null };
        }
      }
    };

    const api = {
      select() {
        return api;
      },
      insert(rows: Row | Row[]) {
        action = "insert";
        payload = Array.isArray(rows) ? rows : [rows];
        return api;
      },
      update(next: Row) {
        action = "update";
        values = next;
        return api;
      },
      delete() {
        action = "delete";
        return api;
      },
      upsert(rows: Row | Row[], options?: { onConflict?: string }) {
        action = "upsert";
        payload = Array.isArray(rows) ? rows : [rows];
        conflict = options?.onConflict?.split(",") ?? ["id"];
        return api;
      },
      eq(column: string, value: unknown) {
        filters.push((row) => row[column] === value);
        return api;
      },
      neq(column: string, value: unknown) {
        filters.push((row) => row[column] !== value);
        return api;
      },
      in(column: string, list: unknown[]) {
        filters.push((row) => list.includes(row[column]));
        return api;
      },
      gt(column: string, value: string) {
        filters.push((row) => String(row[column]) > value);
        return api;
      },
      lt(column: string, value: string) {
        filters.push((row) => String(row[column]) < value);
        return api;
      },
      or(expression: string) {
        filters.push(parseOr(expression));
        return api;
      },
      order() {
        return api;
      },
      limit(n: number) {
        max = n;
        return api;
      },
      maybeSingle() {
        const { data } = run();
        return Promise.resolve({ data: data[0] ?? null, error: null });
      },
      single() {
        const { data } = run();
        return Promise.resolve(
          data[0]
            ? { data: data[0], error: null }
            : { data: null, error: { message: "No rows" } },
        );
      },
      then<T>(
        resolve: (value: { data: Row[]; error: null }) => T,
        reject?: (reason: unknown) => T,
      ) {
        try {
          return Promise.resolve(resolve(run()));
        } catch (error) {
          return reject
            ? Promise.resolve(reject(error))
            : Promise.reject(error);
        }
      },
    };
    return api;
  }

  return {
    tables,
    from: (table: string) => builder(table),
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: users[id] ? { id, email: users[id].email } : null },
          error: users[id] ? null : { message: "User not found" },
        }),
      },
    },
  } as unknown as FakeDb;
}
