import { createHash } from "node:crypto";
import { loadedTogether } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";
import { secretsOf } from "./plaintext-secret.js";

export const id = "shared-secret";

interface Use { server: Server; where: string }

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  // hash -> place (file + project) -> uses. Only the hash is kept, never the value.
  const byHash = new Map<string, Map<string, Use[]>>();
  for (const server of servers)
    for (const { where, value } of secretsOf(server)) {
      const h = createHash("sha256").update(value).digest("hex");
      const place = `${server.sourceFile}\0${server.project ?? ""}`;
      let places = byHash.get(h);
      if (!places) byHash.set(h, (places = new Map()));
      const uses = places.get(place);
      if (uses) uses.push({ server, where });
      else places.set(place, [{ server, where }]);
    }
  const hits: Hit[] = [];
  for (const places of byHash.values()) {
    if (places.size < 2) continue;
    // One representative per place, so many uses in one file stay linear; then compare within load contexts.
    const reps = [...places.values()].map((uses) => ({ server: uses[0]!.server, uses }));
    for (const [rep, others] of loadedTogether(reps)) {
      const count = others.length > 3 ? "3+" : String(others.length);
      for (const { server, where } of rep.uses)
        hits.push({ server, message: `Secret in ${where} is also used in ${count} other config(s) loaded together with this one.` });
    }
  }
  return hits;
}
