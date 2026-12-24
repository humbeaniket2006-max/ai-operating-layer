import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Placement } from "../lib/errors";

// Every value a page could leak is a VALUE-… sentinel; no rendered output may contain "VALUE".
const ENV = vi.hoisted(() => ({
  ORGROOT_PUBLIC_URL: "https://orgroot.example.internal",
  ORGROOT_SECRET: "VALUE-secret-".padEnd(48, "x"),
  ORGROOT_ADMIN_PASSWORD: "VALUE-admin-password",
  DATABASE_URL: "postgres://u:VALUE-db@db/x",
}));
const db = vi.hoisted(() => ({ ok: true }));
const cookie = vi.hoisted(() => ({ value: "" }));
vi.mock("../lib/env", () => ({ env: () => ENV }));
vi.mock("../lib/db", async (orig) => ({ ...(await orig<typeof import("../lib/db")>()), ping: async () => db.ok, sql: () => async () => [{ n: 0 }] }));
const ip = vi.hoisted(() => ({ value: "10.5.0.1" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: cookie.value }) }), headers: async () => new Headers({ "x-forwarded-for": ip.value }) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/",
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const { CATALOG } = await import("../lib/errors");
const { configErrorHtml } = await import("../app/config-error");
const { default: LoginPage } = await import("../app/login/page");
const { default: AppLayout } = await import("../app/(app)/layout");
const { Callout } = await import("../components/Callout");
const { StatusDot } = await import("../components/StatusDot");
const { StatTile } = await import("../components/StatTile");
const { PanelError } = await import("../components/EmptyState");
const { Toast } = await import("../components/Toast");
const { errorResponse } = await import("../lib/ingest");
const { loginLimiter, LOCK_MS, MAX_FAILURES, signSession } = await import("../lib/session");

const login = async (q: Record<string, string>) => html(await LoginPage({ searchParams: Promise.resolve(q) }));
/** The login page as seen from an address that just used up its attempts. */
const lockedLogin = (q: Record<string, string> = {}) => {
  ip.value = "10.5.0.99";
  for (let i = 0; i < MAX_FAILURES; i++) loginLimiter().fail(ip.value);
  return login(q).finally(() => (ip.value = "10.5.0.1"));
};
const app = async () => {
  cookie.value = signSession(ENV.ORGROOT_SECRET);
  return html(await AppLayout({ children: <p>page</p> }));
};

/** Render one catalog code where errors.md places it, the way the app does. */
const RENDER: Record<Placement, (code: keyof typeof CATALOG) => Promise<string> | string> = {
  "full-page": (code) => configErrorHtml([{ code: code as "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: CATALOG[code].title, fix: CATALOG[code].fix }]),
  "global-banner": async () => {
    db.ok = false;
    try {
      return await app();
    } finally {
      db.ok = true;
    }
  },
  "page-banner": (code) => html(<Callout tone={code === "ORG-COST-401" ? "danger" : "warn"} title={`${CATALOG[code].title}.`} code={code}>{CATALOG[code].impact} {CATALOG[code].fix}</Callout>),
  tile: (code) => html(<StatTile label="OpenAI" value="$0" tone="stale" note={<>Stale · {CATALOG[code].title} <span className="mono">{code}</span></>} />),
  row: (code) => html(<StatusDot state="failed">{CATALOG[code].title} · <span className="mono">{code}</span></StatusDot>),
  inline: () => login({ error: "1", left: "3" }),
  "login-alert": () => lockedLogin({ locked: "1" }),
  "login-notice": () => login({ expired: "1" }),
  api: (code) => errorResponse(code).text(),
  panel: () => html(<PanelError requestId="req_7f3a91" />),
};

describe("every catalog code renders in its placement, with no value leaking", () => {
  it.each((Object.keys(CATALOG) as (keyof typeof CATALOG)[]).map((c) => [c, CATALOG[c].placement] as const))("%s in %s", async (code, placement) => {
    const out = await RENDER[placement](code);
    expect(out).not.toContain("VALUE");
    if (placement === "inline") expect(out).toContain("Wrong password. 3 attempts left before a 60 second lock.");
    else expect(out).toContain(code);
  });

  it("the toast placement shows a code on failure", () => {
    const out = html(<Toast tone="failure" code="ORG-UI-500" onClose={() => {}}>Couldn&apos;t save mapping. Nothing changed.</Toast>);
    expect(out).toContain("ORG-UI-500");
  });
});

describe("login page (design/screens/login.html)", () => {
  it("one Admin password field, the instance host, no username or sign-up", async () => {
    const out = await login({});
    expect(out).toContain('Sign in to <span class="mono" style="font-size:.7em">orgroot.example.internal</span>');
    expect(out).toContain('<label for="pw">Admin password</label>');
    expect(out).toContain('type="password"');
    expect(out).toContain('name="password"');
    expect(out).toMatch(/autocomplete="current-password"/i);
    expect(out.match(/<input /g)).toHaveLength(1);
    expect(out).toContain('<form class="stack" style="margin-top:24px" action="/api/session" method="post">');
    expect(out).not.toMatch(/username|sign up|create account/i);
    expect(out).toContain("Lost the password? Change ORGROOT_ADMIN_PASSWORD in .env and restart the server.");
  });

  it("scene-wall.jpg panel is hidden from screen readers", async () => {
    expect(await login({})).toContain('<div class="login-scene" aria-hidden="true"></div>');
  });

  it("ORG-AUTH-401 inline: red field, aria-invalid, attempts left (singular at 1)", async () => {
    const out = await login({ error: "1", left: "1" });
    expect(out).toContain('class="field error"');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain("Wrong password. 1 attempt left before a 60 second lock.");
  });

  it("ignores attempts-left values outside 1..4", async () => {
    for (const left of ["0", "5", "-1", "abc", "2.5"]) expect(await login({ error: "1", left })).not.toContain("Wrong password");
  });

  it("ORG-AUTH-429 lock alert and ORG-AUTH-440 expiry notice", async () => {
    const locked = await lockedLogin({ locked: "1" });
    expect(locked).toContain('<div class="callout danger" role="alert"><strong>Too many attempts.</strong> Sign-in is locked for 60 seconds from this address. Code <span class="mono">ORG-AUTH-429</span>.</div>');
    const expired = await login({ expired: "1" });
    expect(expired).toContain('<div class="callout warn" role="status"><strong>Session expired.</strong> Sign in again. Sessions last 12 hours. Code <span class="mono">ORG-AUTH-440</span>.</div>');
  });
});

describe("lock alert follows the real lock, not the URL", () => {
  it("shows on a plain visit while locked; ?locked=1 alone shows nothing, e.g. on reload after 60 s", async () => {
    expect(await lockedLogin()).toContain("ORG-AUTH-429");
    expect(await login({ locked: "1" })).not.toContain("ORG-AUTH-429");
    vi.useFakeTimers({ now: Date.now() + LOCK_MS + 1, toFake: ["Date"] });
    ip.value = "10.5.0.99";
    const after = await login({ locked: "1" });
    vi.useRealTimers();
    ip.value = "10.5.0.1";
    expect(after).not.toContain("ORG-AUTH-429");
  });
});

describe("app layout", () => {
  it("renders the shell for a valid session and no banner while the database answers", async () => {
    const out = await app();
    expect(out).toContain("<p>page</p>");
    expect(out).not.toContain("ORG-DB-503");
  });

  it("ORG-DB-503 global banner with Retry now when the database stops answering", async () => {
    db.ok = false;
    const out = await app();
    db.ok = true;
    expect(out).toContain('<div class="callout danger" role="alert"');
    expect(out).toContain("<strong>Database connection lost.</strong>");
    expect(out).toContain("Nothing new is being saved. Retrying every 10 seconds.");
    expect(out).toContain(">Retry now</button>");
    // The sidebar must not claim everything works under that banner.
    expect(out).toContain("1 integration needs attention");
    expect(out).not.toContain("All systems working");
  });

  it("redirects to /login without a valid session (defense behind proxy.ts)", async () => {
    cookie.value = "junk";
    await expect(AppLayout({ children: null })).rejects.toThrow("redirect /login");
  });
});
