import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let path = "/machines";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
const { Sidebar } = await import("../components/Sidebar");
const render = (p: Partial<Parameters<typeof Sidebar>[0]> = {}) =>
  renderToStaticMarkup(<Sidebar host="orgroot.example.internal" version="0.1.0" status={{ attention: [] }} {...p} />);

describe("Sidebar", () => {
  it("shows the wordmark, instance host, version note and sign out", () => {
    const html = render();
    expect(html).toContain('<a class="brand" href="/"><svg aria-hidden="true"');
    expect(html).toContain("orgroot</a>");
    expect(html).toContain('<span>Self-hosted instance</span><span class="mono" style="color:var(--text)">orgroot.example.internal</span>');
    expect(html).toContain("v0.1.0 · configuration comes from your .env");
    expect(html).toMatch(/<form [^>]*action="\/api\/session" method="post"><input type="hidden" name="intent" value="logout"\/>/);
    expect(html).toContain(">Sign out</button>");
  });

  it("lists every page and marks only the current page", () => {
    const html = render();
    const links = [...html.matchAll(/<a (?:aria-current="page" )?href="(\/[^"]*)"[^>]*>([^<]+)/g)].map((m) => `${m[1]} ${m[2]}`);
    expect(links).toEqual(["/ Overview", "/machines Machines", "/servers Servers", "/findings Findings", "/cost AI cost", "/brain Brain", "/people People", "/settings Settings"]);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page" href="\/machines"/);
    path = "/machines/42";
    expect(render()).toMatch(/aria-current="page" href="\/machines"/);
    path = "/";
    expect(render()).toMatch(/aria-current="page" href="\/"/);
  });

  it("shows the open critical count on Findings only when there is one", () => {
    expect(render({ openCritical: 3 })).toContain('Findings<span class="count" aria-label="3 open critical">3</span>');
    expect(render({ openCritical: 0 })).not.toContain('class="count"');
  });

  it("footer: all working, or N integrations needing attention linking to the affected page", () => {
    expect(render()).toContain('<span class="dot" aria-hidden="true"></span>All systems working');
    const one = render({ status: { attention: [{ href: "/cost" }] } });
    expect(one).toMatch(/<a [^>]*href="\/cost"[^>]*><span class="dot wait" aria-hidden="true"><\/span>1 integration needs attention<\/a>/);
    expect(render({ status: { attention: [{ href: "/cost" }, { href: "/" }] } })).toContain("2 integrations need attention");
  });
});
