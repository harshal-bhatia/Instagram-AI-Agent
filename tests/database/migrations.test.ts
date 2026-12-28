import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabase, MIGRATIONS, type TestDatabase } from "./setup";

let db: TestDatabase;
beforeAll(async () => {
  db = await createDatabase();
}, 60_000);
afterAll(() => db.close());

describe("migrations", () => {
  it("gives a new user a profile and settings", async () => {
    const id = await db.addUser("riya@example.test");
    expect(
      await db.rows("select full_name from public.profiles where id = $1", [
        id,
      ]),
    ).toEqual([{ full_name: "riya" }]);
    expect(
      await db.rows(
        "select require_approval_dms from public.settings where user_id = $1",
        [id],
      ),
    ).toEqual([{ require_approval_dms: true }]);
  });

  it("turns on Row Level Security for every table", async () => {
    const open = await db.rows(
      `select relname from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`,
    );
    expect(open).toEqual([]);
  });

  it("lists the newest migration last", () => {
    const files = readdirSync(MIGRATIONS);
    expect(files).toEqual([...files].sort());
    for (const file of files) {
      expect(file).toMatch(/^\d{14}_[a-z_]+\.sql$/);
      expect(readFileSync(path.join(MIGRATIONS, file), "utf8").trim()).not.toBe(
        "",
      );
    }
  });
});
