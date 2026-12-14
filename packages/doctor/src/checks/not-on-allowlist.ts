import type { CheckContext, Hit, Server } from "../types.js";

export const id = "not-on-allowlist";

export function run(servers: Server[], ctx: CheckContext): Hit[] {
  if (!ctx.allowlist) return [];
  const allowed = new Set(ctx.allowlist);
  return servers.filter((s) => !allowed.has(s.name)).map((server) => ({ server, message: "Server is not on the allowlist." }));
}
