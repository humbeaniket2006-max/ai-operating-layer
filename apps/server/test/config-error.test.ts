import { describe, expect, it } from "vitest";
import { configErrorHtml, esc } from "../app/config-error";
import type { Problem } from "../lib/env";

const two: Problem[] = [
  { code: "ORG-CFG-001", subject: "ORGROOT_SECRET", problem: "Missing", fix: "Add 32+ random bytes: openssl rand -base64 48" },
  { code: "ORG-CFG-003", subject: "DATABASE_URL", problem: "Can't connect: connection refused at db:5432", fix: "Check the host and port, and that Postgres is running" },
];

describe("configuration error page (design/screens/config-error.html)", () => {
  it("names each variable with problem, code and fix, as drawn", () => {
    const html = configErrorHtml(two);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain("<title>Orgroot · Configuration error</title>");
    expect(html).toContain('<div class="eyebrow" style="margin-top:8px;color:var(--danger)">Server not ready · ORG-CFG-001</div>');
    expect(html).toContain('<h1 class="title">This server can\'t start until its .env is fixed. <span class="soft">No data was read or changed.</span></h1>');
    expect(html).toContain('<div class="card-h">2 problems found at startup</div>');
    expect(html).toContain('<tr><td class="mono">ORGROOT_SECRET</td><td style="color:var(--danger)">Missing <span class="mono" style="font-size:11px">ORG-CFG-001</span></td><td>Add 32+ random bytes: openssl rand -base64 48</td></tr>');
    expect(html).toContain("Can&#39;t connect: connection refused at db:5432");
    expect(html).toContain('<div class="code" style="margin-top:14px"><div class="c"># then restart</div><div><span class="p">$</span> docker compose up -d</div></div>');
    expect(html).toContain("Values are never displayed.");
  });

  it("shows the padlock at 96px, decorative, with the glass treatment", () => {
    expect(configErrorHtml(two)).toContain('<img class="glass" src="/images/glass-padlock.png" alt="" width="96" height="96"');
  });

  it("carries the kit CSS inline and loads nothing from other hosts", () => {
    const html = configErrorHtml(two);
    expect(html).toContain("--accent: #E8743B;");
    expect(html).toContain(".glass { mix-blend-mode: multiply;");
    expect(html).not.toContain('@import "./tokens.css"');
    expect(html).not.toMatch(/https?:\/\//);
  });

  // An undefined var() voids the whole declaration: the page fell back to the browser's serif font.
  it("defines every CSS variable it uses, and loads Geist from this server", () => {
    const html = configErrorHtml(two);
    const defined = new Set([...html.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const used = new Set([...html.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));
    expect([...used].filter((v) => !defined.has(v))).toEqual([]);
    expect(html).toContain('url("/fonts/Geist-Variable.woff2")');
    expect(html).toContain('url("/fonts/GeistMono-Variable.woff2")');
  });

  it.each(["ORG-CFG-002", "ORG-CFG-004", "ORG-CFG-005"] as const)("renders %s with a singular count", (code) => {
    const html = configErrorHtml([{ code, subject: code === "ORG-CFG-005" ? "0001_init.sql" : "DATABASE_URL", problem: "p", fix: "f" }]);
    expect(html).toContain(`Server not ready · ${code}`);
    expect(html).toContain("1 problem found at startup");
  });

  it("escapes every dynamic value", () => {
    expect(esc(`<a href="x">&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
    const html = configErrorHtml([{ code: "ORG-CFG-005", subject: "<script>x</script>.sql", problem: "p", fix: "f" }]);
    expect(html).not.toContain("<script>");
  });
});
