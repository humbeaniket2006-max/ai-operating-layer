import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENV_VARS } from "../lib/env";
import { CATALOG } from "../lib/errors";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const read = (p: string) => readFileSync(join(root, p), "utf8");
const DOCS = ["README.md", "SECURITY.md", "CONTRIBUTING.md", "apps/server/README.md", "scripts/screenshots.md", ...readdirSync(join(root, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];

/** The configuration table, as docs/configuration.md must have it. */
const configTable = () =>
  ["| Variable | Required | Purpose | Example |", "|---|---|---|---|", ...Object.entries(ENV_VARS).map(([k, v]) => `| \`${k}\` | ${v.required ? "Yes" : "No"} | ${v.purpose} | \`${v.example}\` |`)].join("\n");

describe("docs match the code", () => {
  it("configuration.md has the table from lib/env.ts, and every variable in .env.example", () => {
    expect(read("docs/configuration.md")).toContain(configTable());
    const names = [...read(".env.example").matchAll(/^([A-Z_]+)=/gm)].map((m) => m[1]!);
    expect(names).toEqual(expect.arrayContaining(Object.keys(ENV_VARS)));
    for (const n of names) expect(read("docs/configuration.md"), n).toContain(`| \`${n}\` |`);
  });

  it("errors.md has every code with its title and fix", () => {
    const md = read("docs/errors.md");
    for (const e of Object.values(CATALOG)) expect(md).toContain(`| ${e.area} | \`${e.code}\` | ${e.title} | ${e.where} | ${e.fix} |`);
  });

  it("the README's check table has every rule with its OWASP id, severity and score", () => {
    const rows = [...read("README.md").matchAll(/^\| .+ \| (MCP\d\d)? ?\| (Critical|High|Medium|Low) \| (Security|Cost|Auth|Reliability) \|$/gm)].map((m) => `${m[1] ?? ""} ${m[2]} ${m[3]}`.toLowerCase());
    const rules = readdirSync(join(root, "rules")).map((f) => JSON.parse(read(`rules/${f}`)) as Record<string, string | null>).filter((r) => r.id).map((r) => `${r.owasp ?? ""} ${r.severity} ${r.category}`.toLowerCase());
    expect(rows.sort()).toEqual(rules.sort());
  });

  it("links and images point to files and headings that exist", () => {
    const slug = (h: string) => h.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");
    const anchors = (p: string) => [...read(p).matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1]!));
    for (const doc of DOCS) {
      const md = read(doc).replace(/<!--[^]*?-->/g, "").replace(/```[^]*?```/g, "");
      for (const [, target] of [...md.matchAll(/\]\(([^)\s]+)\)/g), ...md.matchAll(/(?:href|src|srcset)="([^"]+)"/g)]) {
        if (/^https?:/.test(target!)) continue;
        const [path, anchor] = target!.split("#") as [string, string?];
        const file = path ? join(dirname(doc), path) : doc;
        expect(existsSync(join(root, file)), `${doc} -> ${target}`).toBe(true);
        if (anchor) expect(anchors(file), `${doc} -> ${target}`).toContain(anchor);
      }
    }
  });

  it("every docker command is marked untested until it has been run", () => {
    for (const doc of DOCS) for (const line of read(doc).split("\n")) if (/^(?:git pull && )?docker /.test(line)) expect(line, doc).toContain("# untested");
  });
});
