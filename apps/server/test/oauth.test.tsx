import { createHash, randomBytes } from "node:crypto";
import { auth, Client, type OAuthClientProvider, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { renderToStaticMarkup } from "react-dom/server";
import type { Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { testDb, url } from "./pg";

const ENV = vi.hoisted(() => ({ ORGROOT_PUBLIC_URL: "https://orgroot.example.internal/", ORGROOT_SECRET: "s".repeat(48) }));
const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("../lib/env", async (orig) => ({ ...(await orig<typeof import("../lib/env")>()), env: () => ENV }));
vi.mock("../lib/db", async (orig) => ({ ...(await orig<typeof import("../lib/db")>()), sql: () => holder.db }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/", redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
const { migrate } = await import("../lib/db");
const { CALLBACK, checkRequest, pruneOauth } = await import("../lib/oauth");
const { MAX_PER_MINUTE, secondsToWait } = await import("../lib/mcp");
const { createPersonalToken, revokePersonalToken, updatePerson } = await import("../lib/people");
const { hasSecret } = await import("../lib/redact");
const { default: Connect } = await import("../app/oauth/authorize/page");
const confirm = await import("../app/oauth/confirm/route");
const token = await import("../app/oauth/token/route");
const mcp = await import("../app/mcp/route");
const scans = await import("../app/api/v1/scans/route");
const resourceMeta = await import("../app/.well-known/oauth-protected-resource/mcp/route");
const serverMeta = await import("../app/.well-known/oauth-authorization-server/route");

const HOST = "https://orgroot.example.internal";
const CLIENT = "https://claude.ai/oauth/mcp-client-metadata";
const VERIFIER = "v".repeat(43);
const challengeOf = (v: string) => createHash("sha256").update(v).digest("base64url");
const REQUEST = { client_id: CLIENT, redirect_uri: CALLBACK, response_type: "code", code_challenge: challengeOf(VERIFIER), code_challenge_method: "S256", state: "st&te=1", resource: `${HOST}/mcp` };
const page = async (p: Record<string, string | string[]>) => renderToStaticMarkup(await Connect({ searchParams: Promise.resolve(p) })).replaceAll("&#x27;", "'");

describe("authorization request", () => {
  it("shows the Connect page to Claude, with the request in hidden fields and escaped", async () => {
    const out = await page({ ...REQUEST, state: '"><script>' });
    expect(out).toContain("An app at <strong");
    expect(out).toContain('name="state" value="&quot;&gt;&lt;script&gt;"');
    expect(out).toContain('action="/oauth/confirm"');
    expect(out).not.toContain("unknown or revoked");
    expect(await page({ ...REQUEST, refused: "1" })).toContain("This token is unknown or revoked.");
  });

  it("never redirects for an unknown client or address", async () => {
    for (const change of [
      { client_id: "https://evil.example/x" }, { client_id: "https://claude.ai.evil.example/x" }, { client_id: "https://claude.ai@evil.example/x" }, { client_id: "http://claude.ai/x" }, { client_id: "https://claude.ai/x?y=https://evil.example" },
      { redirect_uri: "https://evil.example/" }, { redirect_uri: `${CALLBACK}/` }, { redirect_uri: `${CALLBACK}?x=1` }, { redirect_uri: "http://localhost:3118/callback" }, { redirect_uri: [CALLBACK, "https://evil.example"] }, { client_id: "" },
    ]) {
      expect(checkRequest({ ...REQUEST, ...change }), JSON.stringify(change)).toBe("unknown");
      expect(await page({ ...REQUEST, ...change } as never)).toContain("This app can't connect.");
    }
  });

  it("tells Claude what is wrong with its own request, with state and iss", async () => {
    for (const [change, error] of [
      [{ response_type: "token" }, "unsupported_response_type"], [{ code_challenge_method: "plain" }, "invalid_request"], [{ code_challenge: "" }, "invalid_request"], [{ code_challenge: "x".repeat(44) }, "invalid_request"], [{ resource: "https://other.example/mcp" }, "invalid_target"], [{ resource: `${HOST}/` }, "invalid_target"],
    ] as const) {
      const to = new URL(String(await page({ ...REQUEST, ...change }).catch((e: Error) => e.message)).replace("REDIRECT ", ""));
      expect(to.origin + to.pathname).toBe(CALLBACK);
      expect(Object.fromEntries(to.searchParams), error).toEqual({ error, state: "st&te=1", iss: HOST });
    }
  });
});

describe.skipIf(!url)("sign-in for the Claude apps (needs ORGROOT_TEST_DATABASE_URL)", () => {
  let t: Awaited<ReturnType<typeof testDb>>;
  let db: Sql;
  let person = "";
  let personal: { id: string; token: string };
  const submit = async (change: Record<string, string> = {}, headers: Record<string, string> = { origin: HOST }) => {
    const r = await confirm.POST(new Request(`${HOST}/oauth/confirm`, { method: "POST", headers, body: new URLSearchParams({ ...REQUEST, token: personal.token, ...change }) }));
    return { status: r.status, to: new URL(r.headers.get("location") ?? "/none", HOST) };
  };
  const code = async () => (await submit()).to.searchParams.get("code")!;
  const post = async (form: Record<string, string>) => {
    const r = await token.POST(new Request(`${HOST}/oauth/token`, { method: "POST", body: new URLSearchParams(form) }));
    return { status: r.status, cache: r.headers.get("cache-control"), body: (await r.json()) as Record<string, string> };
  };
  const redeem = (c: string, change: Record<string, string> = {}) => post({ grant_type: "authorization_code", code: c, client_id: CLIENT, redirect_uri: CALLBACK, code_verifier: VERIFIER, resource: `${HOST}/mcp`, ...change });
  const refresh = (r: string, change: Record<string, string> = {}) => post({ grant_type: "refresh_token", refresh_token: r, client_id: CLIENT, ...change });
  const ask = async (bearer: string) => (await mcp.POST(new Request(`${HOST}/mcp`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, accept: "application/json, text/event-stream", "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }))).status;
  const grants = async () => (await db`select 1 from oauth_grants`).length;

  beforeAll(async () => {
    t = await testDb("oauth");
    holder.db = db = t.db;
    await migrate(db);
    await db`insert into cards (path, label, title, body) values ('', 'public', 'Holidays', 'Closed in the last week of December.'), ('', 'confidential', 'Holidays bonus', 'Secret.')`;
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await db`truncate people cascade`;
    await db`insert into cards (path, label, title, body) select '', 'public', 'Holidays', 'Closed in the last week of December.' where not exists (select from cards)`;
    person = (await db<{ id: string }[]>`insert into people (name, path, level) values ('Test', '', 1) returning id`)[0]!.id;
    personal = (await createPersonalToken(person, ENV.ORGROOT_SECRET))!;
  });
  afterAll(() => t?.drop());

  it("the official MCP client signs in as Claude does, reads a card, and refreshes", async () => {
    const saved: { tokens?: Parameters<OAuthClientProvider["saveTokens"]>[0]; verifier?: string; to?: URL } = {};
    const provider: OAuthClientProvider = {
      redirectUrl: CALLBACK,
      clientMetadataUrl: CLIENT,
      clientMetadata: { client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] },
      clientInformation: () => ({ client_id: CLIENT }),
      state: () => "state-1",
      tokens: () => saved.tokens,
      saveTokens: (x) => void (saved.tokens = x),
      redirectToAuthorization: (u) => void (saved.to = u),
      saveCodeVerifier: (v) => void (saved.verifier = v),
      codeVerifier: () => saved.verifier!,
    };
    const paths: string[] = [];
    const network = async (input: string | URL | Request, init?: RequestInit) => {
      const r = new Request(input, init);
      const { pathname } = new URL(r.url);
      paths.push(pathname);
      if (pathname === "/mcp" && r.method === "POST") return mcp.POST(r);
      if (pathname === "/.well-known/oauth-protected-resource/mcp") return resourceMeta.GET();
      if (pathname === "/.well-known/oauth-authorization-server") return serverMeta.GET();
      if (pathname === "/oauth/token") return token.POST(r);
      return new Response(null, { status: r.method === "POST" ? 404 : 405 });
    };
    const transport = () => new StreamableHTTPClientTransport(new URL(`${HOST}/mcp`), { authProvider: provider, fetch: network });
    const first = transport();
    await expect(new Client({ name: "t", version: "1.0.0" }).connect(first)).rejects.toThrow();
    expect(saved.to!.origin + saved.to!.pathname).toBe(`${HOST}/oauth/authorize`);

    // The person: opens the page and submits the form it shows.
    const p = Object.fromEntries(saved.to!.searchParams);
    expect(await page(p)).toContain("Your personal token");
    const r = await confirm.POST(new Request(`${HOST}/oauth/confirm`, { method: "POST", headers: { origin: HOST }, body: new URLSearchParams({ ...p, token: ` ${personal.token} ` }) }));
    const back = new URL(r.headers.get("location")!);
    expect([r.status, back.origin + back.pathname, back.searchParams.get("state"), back.searchParams.get("iss")]).toEqual([303, CALLBACK, "state-1", HOST]);

    await first.finishAuth(back.searchParams);
    const client = new Client({ name: "t", version: "1.0.0" });
    await client.connect(transport());
    const answer = (await client.callTool({ name: "search_cards", arguments: { query: "holidays" } })) as { content: { text: string }[] };
    expect((JSON.parse(answer.content[0]!.text) as { title: string }[]).map((c) => c.title)).toEqual(["Holidays"]); // level 1 only
    await client.close();

    const old = saved.tokens!;
    expect(await auth(provider, { serverUrl: `${HOST}/mcp`, fetchFn: network })).toBe("AUTHORIZED");
    expect(saved.tokens!.access_token).not.toBe(old.access_token);
    expect(await ask(saved.tokens!.access_token)).toBe(200);
    expect(paths).not.toContain("/register");
  });

  it("answers a token request as RFC 6749 says, and stores only hashes", async () => {
    const c = await code();
    const { status, cache, body } = await redeem(c);
    expect([status, cache]).toEqual([200, "no-store"]);
    expect(body).toEqual({ access_token: expect.stringMatching(/^orgr_at_\w{43}$/), token_type: "Bearer", expires_in: 3600, refresh_token: expect.stringMatching(/^orgr_rt_\w{43}$/), scope: "cards:read" });
    const rows = JSON.stringify(await db`select * from oauth_secrets`);
    for (const s of [c, body.access_token!, body.refresh_token!]) {
      expect(rows).not.toContain(s.slice(8));
      expect(hasSecret(s)).toBe(true); // never accepted in a card or an upload
    }
  });

  it("refuses a wrong verifier, client, address or resource, and an expired code; the code is spent", async () => {
    for (const change of [{ code_verifier: "w".repeat(43) }, { code_verifier: "" }, { code_verifier: challengeOf(VERIFIER) }, { client_id: "https://claude.ai/other" }, { client_id: "" }, { redirect_uri: "https://evil.example/" }] as Record<string, string>[]) {
      const c = await code();
      expect(await redeem(c, change), JSON.stringify(change)).toMatchObject({ status: 400, body: { error: "invalid_grant" } });
      expect((await redeem(c)).status).toBe(400);
    }
    expect((await redeem(await code(), { resource: "https://other.example/mcp" })).body).toEqual({ error: "invalid_target" });
    const late = await code();
    await db`update oauth_secrets set expires_at = now() - interval '1 second'`;
    expect((await redeem(late)).body).toEqual({ error: "invalid_grant" });
    expect((await post({ grant_type: "password" })).body).toEqual({ error: "unsupported_grant_type" });
    expect((await post({ grant_type: "refresh_token" })).body).toEqual({ error: "invalid_request" });
    expect((await post({ grant_type: "x".repeat(5000) })).status).toBe(413);
    expect((await redeem(`orgr_ac_${"0".repeat(43)}`)).body).toEqual({ error: "invalid_grant" });
  });

  it("a code or refresh token used twice ends the connection for both users", async () => {
    const c = await code();
    const a = (await redeem(c)).body;
    expect(await ask(a.access_token!)).toBe(200);
    expect((await redeem(c)).status).toBe(400);
    expect(await ask(a.access_token!)).toBe(401);

    const b = (await redeem(await code())).body;
    const next = (await refresh(b.refresh_token!)).body;
    expect(await ask(next.access_token!)).toBe(200);
    expect((await refresh(b.refresh_token!)).body).toEqual({ error: "invalid_grant" });
    expect(await ask(next.access_token!)).toBe(401);
    expect((await refresh(next.refresh_token!)).status).toBe(400);
    expect(await grants()).toBe(0);
  });

  it("of parallel uses of one code or refresh token, exactly one succeeds", async () => {
    const statuses = async (f: () => Promise<{ status: number }>) => (await Promise.all(Array.from({ length: 6 }, f))).map((r) => r.status).sort();
    const c = await code();
    expect(await statuses(() => redeem(c))).toEqual([200, 400, 400, 400, 400, 400]);
    const { refresh_token } = (await redeem(await code())).body;
    expect(await statuses(() => refresh(refresh_token!))).toEqual([200, 400, 400, 400, 400, 400]);
  });

  it("a replay during a refresh still ends the connection", async () => {
    for (let i = 0; i < 5; i++) {
      const a = (await redeem(await code())).body;
      const b = (await refresh(a.refresh_token!)).body;
      const [r, replay] = await Promise.all([refresh(b.refresh_token!), refresh(a.refresh_token!)]);
      expect(replay.body).toEqual({ error: "invalid_grant" });
      expect([200, 400]).toContain(r.status); // before or after the replay
      expect(await grants()).toBe(0);
    }
  });

  it("limits token requests per personal token, without spending the token", async () => {
    const a = (await redeem(await code())).body;
    for (let i = 0; i < MAX_PER_MINUTE; i++) secondsToWait(`oauth:${personal.id}`);
    expect(await refresh(a.refresh_token!)).toMatchObject({ status: 429, body: { error: "slow_down" } });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
    try {
      expect((await refresh(a.refresh_token!)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("each kind of token works in its own place only", async () => {
    const c = await code();
    expect(await ask(c)).toBe(401);
    const b = (await redeem(c)).body;
    expect(await ask(b.refresh_token!)).toBe(401);
    expect((await refresh(b.access_token!)).status).toBe(400);
    expect((await refresh(personal.token)).status).toBe(400);
    expect((await submit({ token: b.access_token! })).to.searchParams.get("refused")).toBe("1"); // an app can't connect another app
    for (const s of [b.access_token!, b.refresh_token!]) expect((await scans.POST(new Request(`${HOST}/api/v1/scans`, { method: "POST", headers: { authorization: `Bearer ${s}` }, body: "{}" }))).status).toBe(401);
    await db`update oauth_secrets set expires_at = now() - interval '1 second' where kind = 'access'`;
    expect(await ask(b.access_token!)).toBe(401);
    expect((await refresh(b.refresh_token!, { client_id: "https://claude.ai/other" })).status).toBe(400);
  });

  it("revoking the personal token or exiting the person cuts the app off at once", async () => {
    const a = (await redeem(await code())).body;
    const other = (await createPersonalToken(person, ENV.ORGROOT_SECRET))!;
    const b = (await redeem((await submit({ token: other.token })).to.searchParams.get("code")!)).body;
    const pending = await code();
    await revokePersonalToken(personal.id);
    expect(await ask(a.access_token!)).toBe(401);
    expect((await refresh(a.refresh_token!)).status).toBe(400);
    expect((await redeem(pending)).status).toBe(400);
    expect(await ask(b.access_token!)).toBe(200); // connected with another token
    const c = await submit({ token: other.token });
    await db`update people set status = 'exited'`; // the status alone is enough, without the revoked tokens
    expect(await ask(b.access_token!)).toBe(401);
    expect((await refresh(b.refresh_token!)).status).toBe(400);
    expect((await redeem(c.to.searchParams.get("code")!)).status).toBe(400);
    await updatePerson(person, { path: "", level: 1, status: "exited" });
    expect(await ask(b.access_token!)).toBe(401);
    await updatePerson(person, { path: "", level: 1, status: "active" });
    expect(await ask(b.access_token!)).toBe(401);
  });

  it("the form: a wrong token goes back without it, other sites are refused, and the request is checked again", async () => {
    const wrong = `orgr_pt_${"0".repeat(43)}`;
    const r = await submit({ token: wrong });
    expect([r.status, r.to.pathname, r.to.searchParams.get("refused")]).toEqual([303, "/oauth/authorize", "1"]);
    expect(r.to.href).not.toContain(wrong);
    expect(r.to.searchParams.get("state")).toBe(REQUEST.state);
    for (const origin of ["https://evil.example", "https://claude.ai", "null"]) expect((await submit({}, { origin })).status).toBe(403);
    const evil = await submit({ redirect_uri: "https://evil.example/" });
    expect(evil.to.origin).toBe(HOST);
    expect(evil.to.href).not.toContain(personal.token);
    expect((await submit({ code_challenge_method: "plain" })).to.searchParams.get("error")).toBe("invalid_request");
    expect((await submit({ state: "x".repeat(20_000) })).status).toBe(413);
    expect(await grants()).toBe(0);
  });

  it("a failing database is answered without details, and logs hold no secret", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const c = await code();
    await db`alter table oauth_secrets rename to gone`;
    try {
      expect(await redeem(c)).toMatchObject({ status: 503, body: { error: "server_error" } });
      expect((await submit()).status).toBe(503);
      expect(await ask(`orgr_at_${"0".repeat(43)}`)).toBe(503);
    } finally {
      await db`alter table gone rename to oauth_secrets`;
    }
    expect(log).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/orgr_|relation|vvv/);
  });

  it("cleanup deletes what has expired and keeps working connections", async () => {
    const live = (await redeem(await code())).body;
    await code();
    await db`update oauth_secrets set expires_at = now() - interval '1 second' where kind = 'code'`;
    await pruneOauth(db);
    expect(await grants()).toBe(1);
    expect(await ask(live.access_token!)).toBe(200);
  });

  it("a verifier of every allowed length and character works", async () => {
    const v = `~._-${randomBytes(90).toString("base64url")}`.padEnd(128, "a").slice(0, 128);
    const c = (await submit({ code_challenge: challengeOf(v) })).to.searchParams.get("code")!;
    expect((await redeem(c, { code_verifier: v })).status).toBe(200);
  });
});
