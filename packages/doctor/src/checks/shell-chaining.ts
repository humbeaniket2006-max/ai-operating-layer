import { commandName } from "../normalize.js";
import type { CheckContext, Hit, Server } from "../types.js";

export const id = "shell-chaining";

const SH = new Set(["bash", "sh", "zsh", "dash", "ksh", "fish"]);
const CMD = new Set(["/c", "/k"]);
const PWSH = /^-(?:c|command|e|ec|enc|encodedcommand)$/i;
const CHAIN = /[;|]|&&/; // covers ; | || &&

/** Does this arg make the shell run a command string? sh -c, bash -lc, cmd /c, powershell -c. */
function runsString(shell: string, arg: string): boolean {
  const a = arg.toLowerCase();
  if (shell === "cmd") return CMD.has(a);
  if (shell === "powershell" || shell === "pwsh") return PWSH.test(a);
  // Combined short flags (-lc, -ec, -xc) without a regex: linear on any length.
  return a.length > 1 && a[0] === "-" && a[1] !== "-" && a.includes("c") && [...a.slice(1)].every((ch) => ch >= "a" && ch <= "z");
}

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  const hits: Hit[] = [];
  for (const server of servers) {
    // Look at every word, so a shell behind a wrapper (env, sudo, npx) is found too.
    const words = [server.command ?? "", ...server.args];
    const at = words.findIndex((w) => {
      const n = commandName(w);
      return SH.has(n) || n === "cmd" || n === "powershell" || n === "pwsh";
    });
    const shell = at >= 0 ? commandName(words[at]) : "";
    if (at >= 0 && words.slice(at + 1).some((a) => runsString(shell, a)))
      hits.push({ server, message: `Server runs through a shell (${shell} with a command string).` });
    else if (words.some((a) => CHAIN.test(a)))
      hits.push({ server, message: "Command or args contain shell chaining characters (; && || |)." });
  }
  return hits;
}
