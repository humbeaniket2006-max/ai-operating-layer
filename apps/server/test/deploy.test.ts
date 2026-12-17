import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), "utf8");

describe("docker files", () => {
  it("docker-compose.yml holds no password or default for one: each comes from .env, and an empty one stops it", () => {
    const yml = read("docker-compose.yml");
    expect(yml.match(/^.*PASSWORD:.*$/gm)).toEqual(["      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}"]);
    expect(yml).not.toMatch(/\$\{[A-Z_]+:?-/); // ${VAR:-default}
    expect(read(".env.example")).toMatch(/^POSTGRES_PASSWORD=$/m);
  });

  it("only the server's port is published, on this host only", () => {
    expect(read("docker-compose.yml").match(/^\s+- "[^"]*\d+:\d+"$/gm)?.map((l) => l.trim())).toEqual(['- "127.0.0.1:3000:3000"']);
  });

  it("no .env file enters the image, and the server can't change its own files", () => {
    expect(read(".dockerignore").split("\n")).toEqual(expect.arrayContaining(["**/.env", "**/.env.*"]));
    const run = read("apps/server/Dockerfile").split(" AS run")[1]!;
    expect(run).toContain("USER node");
    expect(run).not.toContain("--chown");
  });

  it("the image has no package manager", () => {
    const run = read("apps/server/Dockerfile").split(" AS run")[1]!;
    expect(run).toMatch(/^RUN rm -rf \/usr\/local\/lib\/node_modules \/opt\/yarn-\* /m);
  });
});
