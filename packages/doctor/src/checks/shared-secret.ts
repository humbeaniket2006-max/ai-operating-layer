import { createHash } from "node:crypto";
import type { CheckContext, Hit, Server } from "../types.js";
import { secretsOf } from "./plaintext-secret.js";

export const id = "shared-secret";

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  // hash -> where it appears. Only the hash is kept, never the value.
  const byHash = new Map<string, { server: Server; where: string }[]>();
  for (const server of servers)
    for (const { where, value } of secretsOf(server)) {
      const h = createHash("sha256").update(value).digest("hex");
      const list = byHash.get(h);
      if (list) list.push({ server, where });
      else byHash.set(h, [{ server, where }]);
    }
  const hits: Hit[] = [];
  for (const uses of byHash.values()) {
    const places = new Set(uses.map((u) => `${u.server.client}\0${u.server.sourceFile}`));
    if (places.size < 2) continue;
    for (const { server, where } of uses)
      hits.push({ server, message: `Secret in ${where} is also used in ${places.size - 1} other config(s).` });
  }
  return hits;
}
