import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CATALOG } from "../lib/errors";

// The catalog table in design/errors.md: | Area | Code | What happened | Where it shows | Fix shown to the user |
const md = readFileSync(new URL("../../../design/errors.md", import.meta.url), "utf8");
const section = md.slice(md.indexOf("## Catalog"), md.indexOf("## Limits"));
const rows = section
  .split("\n")
  .filter((l) => /^\| [A-Za-z ]+ \| `ORG-/.test(l))
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));

describe("lib/errors catalog", () => {
  it("has exactly the codes in design/errors.md", () => {
    expect(rows.length).toBe(25);
    expect(Object.keys(CATALOG).sort()).toEqual(rows.map((r) => r[1]!.replaceAll("`", "")).sort());
  });

  it("matches area, title, placement and fix wording exactly", () => {
    for (const [area, code, title, where, fix] of rows) {
      const e = CATALOG[code!.replaceAll("`", "") as keyof typeof CATALOG];
      expect({ area: e.area, title: e.title, where: e.where, fix: e.fix }, code).toEqual({ area, title, where, fix });
    }
  });

  it("every entry states its impact and never contains a placeholder", () => {
    for (const e of Object.values(CATALOG)) {
      expect(e.impact.length, e.code).toBeGreaterThan(10);
      expect(JSON.stringify(e)).not.toMatch(/TODO|\{\{|lorem/i);
    }
  });
});
