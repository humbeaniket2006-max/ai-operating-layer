import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Problem } from "../lib/env";

let problems: Problem[] = [];
vi.mock("geist/font/sans", () => ({ GeistSans: { variable: "gs" } }));
vi.mock("geist/font/mono", () => ({ GeistMono: { variable: "gm" } }));
vi.mock("../lib/env", () => ({ startupProblems: async () => problems }));
const { default: RootLayout } = await import("../app/layout");
const render = async () => renderToStaticMarkup(await RootLayout({ children: <p>dashboard</p> }));

describe("configuration error page (design/screens/config-error.html)", () => {
  it("renders the app when every startup check passed", async () => {
    problems = [];
    const html = await render();
    expect(html).toContain("<p>dashboard</p>");
    expect(html).not.toContain("Server not ready");
  });

  it("replaces every page, names variables with problem and fix, and shows no value", async () => {
    problems = [
      { code: "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: "Missing", fix: "Add 32+ random bytes: openssl rand -base64 48" },
      { code: "ORG-CFG-003", subject: "DATABASE_URL", problem: "Can't connect: connection refused at db:5432", fix: "Check the host and port, and that Postgres is running" },
    ];
    const html = await render();
    expect(html).not.toContain("<p>dashboard</p>");
    expect(html).toContain("Server not ready · ORG-CFG-001");
    expect(html).toContain("This server can&#x27;t start until its .env is fixed. <span class=\"soft\">No data was read or changed.</span>");
    expect(html).toContain("2 problems found at startup");
    expect(html).toContain('<td class="mono">ORGROOT_SECRET</td>');
    expect(html).toContain("Add 32+ random bytes: openssl rand -base64 48");
    expect(html).toContain('<span class="p">$</span> docker compose up -d');
    expect(html).toContain("Values are never displayed.");
    expect(html).toMatch(/<img alt="" [^>]*width="120" height="120"[^>]*class="glass"[^>]*src="\/images\/glass-padlock.png"/);
  });

  it.each(["ORG-CFG-002", "ORG-CFG-004", "ORG-CFG-005"] as const)("renders %s", async (code) => {
    problems = [{ code, subject: code === "ORG-CFG-005" ? "0001_init.sql" : "DATABASE_URL", problem: "p", fix: "f" }];
    const html = await render();
    expect(html).toContain(`Server not ready · ${code}`);
    expect(html).toContain("1 problem found at startup");
  });
});
