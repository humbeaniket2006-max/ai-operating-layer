import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const server = new URL("../", import.meta.url);
const kit = new URL("../../../design/", import.meta.url);
const read = (base: URL, p: string) => readFileSync(new URL(p, base), "utf8");

describe("design kit is the source of truth", () => {
  it("styles/tokens.css is design/tokens.css byte for byte", () => {
    expect(read(server, "styles/tokens.css")).toBe(read(kit, "tokens.css"));
  });

  it("globals.css contains design/app.css verbatim, minus the Google Fonts import", () => {
    const g = read(server, "styles/globals.css");
    const port = g.slice(g.indexOf("/* PORT:BEGIN */\n") + 17, g.indexOf("/* PORT:END */"));
    const app = read(kit, "app.css").split("\n").slice(1).filter((l) => !l.includes("fonts.googleapis.com")).join("\n");
    expect(port).toBe(app);
    expect(g).not.toContain("fonts.googleapis.com");
  });

  it("public/fonts are the geist package's files unchanged, with their license", () => {
    const geist = new URL("node_modules/geist/", server);
    for (const [pub, src] of [
      ["Geist-Variable.woff2", "dist/fonts/geist-sans/Geist-Variable.woff2"],
      ["GeistMono-Variable.woff2", "dist/fonts/geist-mono/GeistMono-Variable.woff2"],
      ["LICENSE.txt", "LICENSE.txt"],
    ])
      expect(readFileSync(new URL(`public/fonts/${pub}`, server)).equals(readFileSync(new URL(src!, geist))), pub).toBe(true);
  });

  it("favicon and public images are the kit files unchanged", () => {
    expect(read(server, "app/icon.svg")).toBe(read(kit, "brand/favicon.svg"));
    const imgs = readdirSync(new URL("images/", kit)).sort();
    expect(readdirSync(new URL("public/images/", server)).sort()).toEqual(imgs);
    for (const f of imgs) expect(readFileSync(new URL(`public/images/${f}`, server)).equals(readFileSync(new URL(`images/${f}`, kit))), f).toBe(true);
  });

  it("components are exactly the list in design/components.md", () => {
    const md = read(kit, "components.md");
    const listed = [...md.matchAll(/^\| ([A-Z][A-Za-z]+(?: \/ [A-Za-z]+)?) \|/gm)].map((m) => m[1]!).filter((n) => n !== "Component");
    const files = readdirSync(new URL("components/", server)).map((f) => f.replace(/\.tsx$/, "")).sort();
    // "Bar / ColumnChart" lives in Bar.tsx.
    expect(files).toEqual(listed.map((n) => n.split(" / ")[0]!).sort());
  });

  it("no colour literals in components or app code: everything comes from tokens", () => {
    const files = ["components", "app"].flatMap((d) =>
      readdirSync(new URL(`${d}/`, server), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => `${d}/${f}`));
    for (const f of files) expect(read(server, f), f).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it("no external font or network requests in styles", () => {
    expect(read(server, "styles/globals.css")).not.toMatch(/url\(\s*["']?https?:/);
  });
});
