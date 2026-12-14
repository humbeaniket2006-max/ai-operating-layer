import { commandName, packageOf, stripCredentials } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "unpinned-package";

/** Exact version like 1.2.3 (optionally with a pre-release suffix). Ranges and tags are not pinned. */
const EXACT = /^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const PIP = /^pip\d?(?:\.\d+)?$/;

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  const hits: Hit[] = [];
  for (const server of servers) {
    const pkg = packageOf(server);
    const latest = server.args.find((a) => a.endsWith("@latest"));
    if (pkg && (!pkg.version || !EXACT.test(pkg.version))) {
      const yes = server.args.includes("-y") || server.args.includes("--yes") ? " with -y" : "";
      hits.push({ server, message: `${pkg.runner}${yes} runs ${pkg.name} without a pinned version${pkg.version ? ` (${pkg.version})` : ""}.` });
    } else if (latest) {
      hits.push({ server, message: "Args reference an @latest package." });
    } else {
      // "pip install x" or "python -m pip install x" without ==version
      const words = [server.command ?? "", ...server.args];
      const pip = words.findIndex((w) => PIP.test(commandName(w)));
      if (pip >= 0 && words[pip + 1] === "install") {
        const unpinned = words.slice(pip + 2).find((a) => !a.startsWith("-") && !a.includes("=="));
        if (unpinned) hits.push({ server, message: `pip installs ${stripCredentials(unpinned)} without ==version.` });
      }
    }
  }
  return hits;
}
