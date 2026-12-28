import { createHmac, randomUUID } from "node:crypto";
import http from "node:http";

import { createDatabase } from "../../tests/database/setup";
import { SECRET_KEY } from "../settings";

type Json = Record<string, unknown>;

const literal = (value: unknown): string => {
  if (value === null || value === undefined) return "null";
  if (Array.isArray(value)) {
    return typeof value[0] === "number"
      ? literal(`[${value.join(",")}]`)
      : literal(`{${value.map((v) => JSON.stringify(v)).join(",")}}`);
  }
  return `'${String(value).replaceAll("'", "''")}'`;
};
const name = (value: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(value)) throw new Error(`Bad name: ${value}`);
  return `"${value}"`;
};
const names = (list: string) =>
  list
    .split(",")
    .map((c) => (c.trim() === "*" ? "*" : name(c.trim())))
    .join(", ");
const unquote = (value: string) => value.replace(/^"([\s\S]*)"$/, "$1");

function splitList(text: string): string[] {
  const parts = [""];
  let depth = 0;
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (!quoted && char === "(") depth++;
    if (!quoted && char === ")") depth--;
    if (char === "," && depth === 0 && !quoted) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts;
}

const OPERATORS: Record<string, string> = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  ilike: "ilike",
};

function condition(column: string, expression: string): string {
  if (expression.startsWith("not.")) {
    return `not (${condition(column, expression.slice(4))})`;
  }
  const dot = expression.indexOf(".");
  const operator = expression.slice(0, dot);
  const value = expression.slice(dot + 1);
  // "metadata->>source" reads one field of a JSON column.
  const [base, field] = column.split("->>");
  const left = `t.${name(base!)}${field ? ` ->> ${literal(field)}` : ""}`;
  if (operator === "is") {
    if (!/^(null|true|false)$/.test(value)) throw new Error(`is.${value}`);
    return `${left} is ${value}`;
  }
  if (operator === "in") {
    const items = splitList(value.slice(1, -1)).filter(Boolean);
    return items.length
      ? `${left} in (${items.map((i) => literal(unquote(i))).join(", ")})`
      : "false";
  }
  if (!OPERATORS[operator]) throw new Error(`Unknown operator ${operator}`);
  return `${left} ${OPERATORS[operator]} ${literal(unquote(value))}`;
}

const NOT_FILTERS = new Set([
  "select",
  "order",
  "limit",
  "offset",
  "on_conflict",
  "columns",
]);

function where(params: URLSearchParams): string {
  const parts: string[] = [];
  for (const [key, value] of params) {
    if (NOT_FILTERS.has(key)) continue;
    if (key === "or") {
      const any = splitList(value.slice(1, -1)).map((part) => {
        const dot = part.indexOf(".");
        return condition(part.slice(0, dot), part.slice(dot + 1));
      });
      parts.push(`(${any.join(" or ")})`);
    } else {
      parts.push(condition(key, value));
    }
  }
  return parts.length ? `where ${parts.join(" and ")}` : "";
}

function ordering(params: URLSearchParams): string {
  const order = params.get("order");
  const by = order
    ? `order by ${order
        .split(",")
        .map((part) => {
          const [column, ...rest] = part.split(".");
          const desc = rest.includes("desc") ? " desc" : "";
          const nulls = rest.includes("nullslast") ? " nulls last" : "";
          return `t.${name(column!)}${desc}${nulls}`;
        })
        .join(", ")}`
    : "";
  const limit = Number(params.get("limit") ?? 1000);
  const offset = Number(params.get("offset") ?? 0);
  return `${by} limit ${limit} offset ${offset}`;
}

export async function startSupabase(port: number) {
  const db = await createDatabase();
  const passwords = new Map<string, string>();
  const files = new Map<string, Buffer>();

  const sign = (user: { id: string; email: string }) => {
    const encode = (value: unknown) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const head = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
      sub: user.id,
      email: user.email,
      role: "authenticated",
      aud: "authenticated",
      iat: now,
      exp: now + 86_400,
    })}`;
    const signature = createHmac("sha256", SECRET_KEY)
      .update(head)
      .digest("base64url");
    return `${head}.${signature}`;
  };

  const userOf = (token: string): string | null => {
    const [head, payload, signature] = token.split(".");
    if (!signature) return null;
    const expected = createHmac("sha256", SECRET_KEY)
      .update(`${head}.${payload}`)
      .digest("base64url");
    if (expected !== signature) return null;
    return JSON.parse(Buffer.from(payload!, "base64url").toString()).sub;
  };

  const profile = (user: Json) => ({
    ...user,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: user.raw_user_meta_data,
    identities: [{ id: user.id }],
    created_at: new Date().toISOString(),
    last_sign_in_at: new Date().toISOString(),
  });

  async function addUser(email: string, password: string, fullName?: string) {
    const [user] = await db.rows<{ id: string; email: string }>(
      `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning *`,
      [email, { full_name: fullName ?? email.split("@")[0] }],
    );
    passwords.set(email, password);
    return user!;
  }

  type Reply = { status: number; body?: unknown; headers?: Json };

  async function auth(
    path: string,
    method: string,
    url: URL,
    token: string,
    body: Json,
  ): Promise<Reply> {
    if (path === "signup") {
      const { full_name } = (body.data ?? {}) as { full_name?: string };
      const email = String(body.email);
      if (passwords.has(email)) {
        return { status: 422, body: { code: "user_already_exists", msg: "" } };
      }
      const user = await addUser(email, String(body.password), full_name);
      return { status: 200, body: profile(user) };
    }
    if (path === "token") {
      const email = String(body.email);
      const [user] = await db.rows<{ id: string; email: string }>(
        "select * from auth.users where email = $1",
        [email],
      );
      if (!user || passwords.get(email) !== body.password) {
        return { status: 400, body: { code: "invalid_credentials", msg: "" } };
      }
      return {
        status: 200,
        body: {
          access_token: sign(user),
          refresh_token: "test",
          token_type: "bearer",
          expires_in: 86_400,
          user: profile(user),
        },
      };
    }
    if (path === "logout") return { status: 204 };
    if (path === ".well-known/jwks.json") {
      return { status: 200, body: { keys: [] } };
    }
    if (path === "user") {
      const id = userOf(token);
      const [user] = id
        ? await db.rows<Json>("select * from auth.users where id = $1", [id])
        : [];
      return user
        ? { status: 200, body: profile(user) }
        : { status: 401, body: { code: "bad_jwt", msg: "" } };
    }
    if (path.startsWith("admin/users") && method === "GET") {
      if (token !== SECRET_KEY) return { status: 401, body: { msg: "" } };
      const users = (
        await db.rows<Json>("select * from auth.users order by email")
      ).map(profile);
      const id = path.split("/")[2];
      if (id) {
        const user = users.find((u) => (u as Json).id === id);
        return user
          ? { status: 200, body: user }
          : { status: 404, body: { code: "user_not_found", msg: "" } };
      }
      const size = Number(url.searchParams.get("per_page") || 50);
      const page = Number(url.searchParams.get("page") || 1);
      return {
        status: 200,
        body: { users: users.slice((page - 1) * size, page * size) },
        headers: {
          "x-total-count": String(users.length),
          link: `<${url.origin}/admin/users?page=1>; rel="last"`,
        },
      };
    }
    return { status: 404, body: { msg: `No stand-in for auth ${path}` } };
  }

  const runnerFor = (token: string) => {
    if (token === SECRET_KEY) return db.asServer;
    const userId = userOf(token);
    return userId ? db.asUser(userId) : db.asVisitor;
  };

  async function rest(
    target: string,
    request: http.IncomingMessage,
    url: URL,
    token: string,
    text: string,
  ): Promise<Reply> {
    const run = runnerFor(token);
    const params = url.searchParams;
    const prefer = String(request.headers.prefer ?? "");
    const single = String(request.headers.accept).includes("pgrst.object");
    const body = text ? JSON.parse(text) : null;

    if (target.startsWith("rpc/")) {
      const fn = target.slice(4);
      const [known] = await db.rows<{ proretset: boolean }>(
        `select proretset from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`,
        [fn],
      );
      if (!known) return { status: 404, body: { code: "PGRST202" } };
      const args = Object.entries(body as Json)
        .map(([key, value]) => `${name(key)} => ${literal(value)}`)
        .join(", ");
      const [row] = await run<{ data: unknown }>(
        known.proretset
          ? `select coalesce(json_agg(r), '[]') as data from public.${name(fn)}(${args}) as r`
          : `select to_json(public.${name(fn)}(${args})) as data`,
      );
      return { status: 200, body: row?.data ?? null };
    }

    const table = `public.${name(target)}`;
    const columns = names(params.get("select") ?? "*");
    const filters = where(params);
    let sql: string;

    if (request.method === "GET" || request.method === "HEAD") {
      sql = `select ${columns} from ${table} as t ${filters} ${ordering(params)}`;
    } else if (request.method === "POST") {
      const rows = [body].flat() as Json[];
      const keys = names([...new Set(rows.flatMap(Object.keys))].join(","));
      const conflict = params.get("on_conflict");
      const update = [...new Set(rows.flatMap(Object.keys))]
        .map((key) => `${name(key)} = excluded.${name(key)}`)
        .join(", ");
      sql = `insert into ${table} as t (${keys})
        select ${keys} from json_populate_recordset(null::${table}, ${literal(JSON.stringify(rows))})
        ${conflict ? `on conflict (${names(conflict)}) do ${prefer.includes("ignore") ? "nothing" : `update set ${update}`}` : ""}`;
    } else if (request.method === "PATCH") {
      const set = Object.keys(body)
        .map((key) => `${name(key)} = new.${name(key)}`)
        .join(", ");
      sql = `update ${table} as t set ${set}
        from json_populate_record(null::${table}, ${literal(text)}) as new ${filters}`;
    } else {
      sql = `delete from ${table} as t ${filters}`;
    }

    let headers: Json = {};
    if (prefer.includes("count=exact")) {
      const [row] = await run<{ n: number }>(
        `select count(*)::int as n from ${table} as t ${filters}`,
      );
      headers = { "content-range": `0-0/${row!.n}` };
    }
    if (request.method === "HEAD") return { status: 200, headers };

    const writes = request.method !== "GET";
    if (writes && !prefer.includes("return=representation")) {
      await run(sql);
      return { status: request.method === "POST" ? 201 : 204, headers };
    }
    if (writes) {
      const returned = columns === "*" ? "t.*" : columns.replaceAll(/"/g, "");
      sql += ` returning ${
        columns === "*"
          ? returned
          : returned
              .split(", ")
              .map((c) => `t.${name(c)}`)
              .join(", ")
      }`;
    }
    // Postgres writes the JSON itself, so times keep their microseconds.
    const [result] = await run<{ data: unknown[] }>(
      `with r as (${sql}) select coalesce(json_agg(r), '[]') as data from r`,
    );
    const data = result!.data;
    if (!single) return { status: 200, body: data, headers };
    return data.length === 1
      ? { status: 200, body: data[0], headers }
      : {
          status: 406,
          body: {
            code: "PGRST116",
            message: "Cannot coerce the result to a single JSON object",
            details: `The result contains ${data.length} rows`,
          },
        };
  }

  async function storage(
    path: string,
    request: http.IncomingMessage,
    token: string,
    raw: Buffer,
  ): Promise<Reply & { file?: Buffer }> {
    const run = runnerFor(token);
    const [bucket, ...rest] = path.replace(/^object\//, "").split("/");
    const file = decodeURIComponent(rest.join("/"));
    if (request.method === "POST" || request.method === "PUT") {
      await run(
        "insert into storage.objects (bucket_id, name) values ($1, $2)",
        [bucket, file],
      );
      const type = request.headers["content-type"] ?? "";
      let content = raw;
      if (type.startsWith("multipart/")) {
        const form = await new Response(new Uint8Array(raw), {
          headers: { "content-type": type },
        }).formData();
        const part = [...form.values()].find((v) => typeof v !== "string");
        content = Buffer.from(await (part as Blob).arrayBuffer());
      }
      files.set(file, content);
      return { status: 200, body: { Key: path, Id: randomUUID() } };
    }
    if (request.method === "GET") {
      const [found] = await run(
        "select 1 from storage.objects where bucket_id = $1 and name = $2",
        [bucket, file],
      );
      return found
        ? { status: 200, file: files.get(file) }
        : { status: 404, body: { message: "Object not found" } };
    }
    const { prefixes } = JSON.parse(raw.toString());
    const removed = await run(
      "delete from storage.objects where bucket_id = $1 and name = any($2) returning name",
      [bucket, prefixes],
    );
    return { status: 200, body: removed };
  }

  const server = http.createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const url = new URL(request.url!, SUPABASE_ORIGIN);
    const cors = {
      "access-control-allow-origin": request.headers.origin ?? "*",
      "access-control-allow-headers":
        request.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
    };
    if (request.method === "OPTIONS") {
      response.writeHead(204, cors);
      return response.end();
    }
    const token = String(
      request.headers.authorization ?? request.headers.apikey ?? "",
    ).replace("Bearer ", "");
    const [, service, , ...parts] = url.pathname.split("/");
    const path = parts.join("/");

    let reply: Reply & { file?: Buffer };
    try {
      reply =
        service === "auth"
          ? await auth(
              path,
              request.method!,
              url,
              token,
              raw.length ? JSON.parse(raw.toString()) : {},
            )
          : service === "rest"
            ? await rest(path, request, url, token, raw.toString())
            : service === "storage"
              ? await storage(path, request, token, raw)
              : { status: 404, body: { message: "No stand-in" } };
    } catch (error) {
      const { code, message } = error as { code?: string; message: string };
      const denied = code === "42501";
      if (!denied) console.error("[supabase]", request.url, message);
      reply = { status: denied ? 403 : 400, body: { code, message } };
    }
    response.writeHead(reply.status, {
      ...cors,
      "content-type": reply.file
        ? "application/octet-stream"
        : "application/json",
      ...(reply.headers as Record<string, string>),
    });
    response.end(
      reply.file ??
        (reply.body === undefined ? undefined : JSON.stringify(reply.body)),
    );
  });
  await new Promise<void>((resolve) =>
    server.listen(port, "127.0.0.1", resolve),
  );
  return { db, addUser, server };
}

const SUPABASE_ORIGIN = "http://127.0.0.1";
