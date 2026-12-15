import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configErrorHtml } from "../app/config-error";
import { connectionProblem, describeProblems, ENV_VARS, parseEnv, resetStartupForTests, runStartupChecks, startupProblems } from "../lib/env";

const valid = {
  ORGROOT_PUBLIC_URL: "https://orgroot.example.internal",
  DATABASE_URL: "postgres://orgroot:pw@db:5432/orgroot",
  ORGROOT_SECRET: "x".repeat(64),
  ORGROOT_ADMIN_PASSWORD: "correct horse battery",
};
const REQUIRED = ["ORGROOT_PUBLIC_URL", "DATABASE_URL", "ORGROOT_SECRET", "ORGROOT_ADMIN_PASSWORD"] as const;

describe("parseEnv", () => {
  it("accepts a valid environment and applies defaults; empty optional keys are unset", () => {
    const r = parseEnv({ ...valid, ANTHROPIC_ADMIN_KEY: "", OPENAI_ADMIN_KEY: "  " });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.env.ORGROOT_COST_SYNC_HOURS).toBe(6);
    expect(r.env.ANTHROPIC_ADMIN_KEY).toBeUndefined();
    expect(r.env.OPENAI_ADMIN_KEY).toBeUndefined();
  });

  it("reports every missing required variable as ORG-CFG-001 with its fix", () => {
    const r = parseEnv({});
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problems.map((p) => p.subject).sort()).toEqual([...REQUIRED].sort());
    for (const p of r.problems) expect(p).toEqual({ code: "ORG-CFG-001", subject: p.subject, problem: "Missing", fix: ENV_VARS[p.subject as (typeof REQUIRED)[number]].fix });
  });

  it("reports invalid values as ORG-CFG-002 with the broken rule and never a value", () => {
    const bad = {
      ORGROOT_PUBLIC_URL: "ftp://VALUE-public",
      DATABASE_URL: "mysql://VALUE-db",
      ORGROOT_SECRET: "VALUE-short-secret",
      ORGROOT_ADMIN_PASSWORD: "VALUE-pw",
      ORGROOT_COST_SYNC_HOURS: "999",
    };
    const r = parseEnv(bad);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problems.map((p) => [p.subject, p.code])).toEqual(Object.keys(bad).map((k) => [k, "ORG-CFG-002"]));
    expect(r.problems.find((p) => p.subject === "ORGROOT_SECRET")?.problem).toBe("Under 32 characters");
    const text = JSON.stringify(r.problems) + describeProblems(r.problems);
    expect(text).not.toContain("VALUE");
    expect(text).not.toContain("999");
  });

  it("treats KEY= (empty) as missing", () => {
    const r = parseEnv({ ...valid, ORGROOT_SECRET: "" });
    expect(!r.ok && r.problems).toEqual([{ code: "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: "Missing", fix: ENV_VARS.ORGROOT_SECRET.fix }]);
  });

  it("treats a comment read as a value (Docker Compose, KEY=  # text) as missing", () => {
    const r = parseEnv({ ...valid, ORGROOT_SECRET: "# 32+ random bytes: openssl rand -base64 48", ORGROOT_ADMIN_PASSWORD: "# protects the dashboard; 12+ characters" });
    expect(!r.ok && r.problems.map((p) => [p.subject, p.code])).toEqual([["ORGROOT_SECRET", "ORG-CFG-001"], ["ORGROOT_ADMIN_PASSWORD", "ORG-CFG-001"]]);
    const keys = parseEnv({ ...valid, ANTHROPIC_ADMIN_KEY: "# sk-ant-admin01-... Console > Admin keys" });
    expect(keys.ok && keys.env.ANTHROPIC_ADMIN_KEY).toBeUndefined();
    expect(parseEnv({ ...valid, ORGROOT_ADMIN_PASSWORD: "#hash-first-password" }).ok).toBe(true);
  });

  it(".env.example has no comment after a value, and leaves the secret and password empty", () => {
    const lines = readFileSync(new URL("../../../.env.example", import.meta.url), "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l));
    expect(lines.filter((l) => l.includes("#"))).toEqual([]);
    expect(lines).toEqual(expect.arrayContaining(["ORGROOT_SECRET=", "ORGROOT_ADMIN_PASSWORD="]));
  });
});

describe("example values", () => {
  const problemFor = (over: Record<string, string>) => {
    const r = parseEnv({ ...valid, ...over });
    return r.ok ? [] : r.problems.map((p) => [p.subject, p.code, p.problem]);
  };
  it.each(["change-me", "change-me-change-me-change-me-change-me", "CHANGEME", ENV_VARS.ORGROOT_SECRET.example])("refuses ORGROOT_SECRET=%s", (v) => {
    expect(problemFor({ ORGROOT_SECRET: v })).toEqual([["ORGROOT_SECRET", "ORG-CFG-002", "Still the example value"]]);
  });
  it.each(["change-me", "change-me-please", "Change_Me_12345", ENV_VARS.ORGROOT_ADMIN_PASSWORD.example])("refuses ORGROOT_ADMIN_PASSWORD=%s", (v) => {
    expect(problemFor({ ORGROOT_ADMIN_PASSWORD: v })).toEqual([["ORGROOT_ADMIN_PASSWORD", "ORG-CFG-002", "Still the example value"]]);
  });
  it.each([ENV_VARS.DATABASE_URL.example, "postgres://u:change%2Dme@h/d", "postgresql://u:changeme@h/d"])("refuses the database password in %s, also as part of the error page", (v) => {
    expect(problemFor({ DATABASE_URL: v })).toEqual([["DATABASE_URL", "ORG-CFG-002", "Password is still the example value"]]);
    const r = parseEnv({ ...valid, DATABASE_URL: v });
    const html = r.ok ? "" : configErrorHtml(r.problems);
    expect(html).toContain('<td class="mono">DATABASE_URL</td>');
    expect(html).toContain("POSTGRES_PASSWORD");
  });
  it("accepts own values that only contain the words, and a URL without a password", () => {
    expect(problemFor({ ORGROOT_ADMIN_PASSWORD: "never-change-me-42", DATABASE_URL: "postgres://u@h/d" })).toEqual([]);
  });
  it("refuses .env.example itself: each secret in it is named", () => {
    const file = Object.fromEntries([...readFileSync(new URL("../../../.env.example", import.meta.url), "utf8").matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2]]));
    const r = parseEnv(file);
    expect(r.ok ? [] : r.problems.map((p) => p.subject).sort()).toEqual(["DATABASE_URL", "ORGROOT_ADMIN_PASSWORD", "ORGROOT_SECRET"]);
  });
});

describe("ORGROOT_TRUST_PROXY", () => {
  it("is off unless it is exactly true", () => {
    for (const [v, want] of [[undefined, false], ["", false], ["false", false], ["true", true]] as const) {
      const r = parseEnv({ ...valid, ORGROOT_TRUST_PROXY: v });
      expect(r.ok && r.env.ORGROOT_TRUST_PROXY, String(v)).toBe(want);
    }
    const bad = parseEnv({ ...valid, ORGROOT_TRUST_PROXY: "yes" });
    expect(!bad.ok && bad.problems.map((p) => [p.subject, p.problem])).toEqual([["ORGROOT_TRUST_PROXY", "Not true or false"]]);
  });
});

describe("connectionProblem", () => {
  it("names the reason and host:port, never the user or password", () => {
    const url = "postgres://orgroot:SECRETPW@db:5432/orgroot";
    expect(connectionProblem({ code: "ECONNREFUSED" }, url)).toBe("Can't connect: connection refused at db:5432");
    expect(connectionProblem({ code: "28P01" }, url)).toBe("Can't connect: user name or password rejected");
    expect(connectionProblem({}, "postgres://u:p@h/x")).toBe("Can't connect: connection failed at h:5432");
    for (const c of ["ECONNREFUSED", "ENOTFOUND", "28P01", "3D000", "X"]) expect(connectionProblem({ code: c }, url)).not.toMatch(/SECRETPW|orgroot:/);
  });
});

describe("startup checks", () => {
  afterEach(() => resetStartupForTests());

  it("stops at the environment stage without touching the database", async () => {
    expect((await runStartupChecks({ ...valid, ORGROOT_SECRET: undefined })).map((p) => p.code)).toEqual(["ORG-CFG-001"]);
  });

  it("reports ORG-CFG-003 when the database is unreachable", async () => {
    const r = await runStartupChecks({ ...valid, DATABASE_URL: "postgres://u:SECRETPW@127.0.0.1:1/x" });
    expect(r).toEqual([{ code: "ORG-CFG-003", subject: "DATABASE_URL", problem: "Can't connect: connection refused at 127.0.0.1:1", fix: "Check the host and port, and that Postgres is running" }]);
  });

  it("runs the checks once per process and shares the result", async () => {
    const check = vi.fn(async () => []);
    await Promise.all([startupProblems(check), startupProblems(check)]);
    expect(check).toHaveBeenCalledTimes(1);
  });
});
