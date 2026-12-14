import { packageOf } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "not-on-allowlist";

const normUrl = (u: string): string => {
  try { return new URL(u.trim()).href; } catch { return u.trim(); }
};

// shortcut: stdio servers not launched through npx/uvx have no package and cannot be allowlisted; upgrade with a {name, command} entry form.
const allowed = (s: Server, ctx: CheckContext): boolean =>
  (ctx.allowlist ?? []).some((e) =>
    e.name === s.name &&
    ("package" in e
      ? packageOf(s)?.name.toLowerCase() === e.package.toLowerCase()
      : s.url !== undefined && normUrl(s.url) === normUrl(e.url)));

export function run(servers: Server[], ctx: CheckContext): Hit[] {
  if (!ctx.allowlist) return [];
  return servers.filter((s) => !allowed(s, ctx)).map((server) => ({ server, message: "Server name and package (or URL) are not on the allowlist." }));
}
