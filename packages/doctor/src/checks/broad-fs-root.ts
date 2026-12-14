import type { CheckContext, Hit, Server } from "../types.js";

export const id = "broad-fs-root";

const ROOTS = new Set(["/", "~", "$home", "${home}", "%userprofile%", "%homedrive%%homepath%"]);
const DRIVE = /^[a-z]:$/;

/**
 * Lower-case path with separators unified and "." / empty segments dropped, so "/.", "//", "C:\\." compare as roots.
 * For "--flag=value" args the value is used; other flags return "". Split-based: linear on any length.
 */
export function normPath(arg: string): string {
  let v = arg.trim().toLowerCase();
  if (v.startsWith("-")) {
    const eq = v.indexOf("=");
    if (eq < 0) return "";
    v = v.slice(eq + 1);
  }
  const unified = v.replaceAll("\\", "/");
  const parts = unified.split("/").filter((p) => p !== "" && p !== ".");
  return (unified.startsWith("/") ? "/" : "") + parts.join("/");
}

export function run(servers: Server[], ctx: CheckContext): Hit[] {
  const home = normPath(ctx.home);
  const hits: Hit[] = [];
  for (const server of servers) {
    const root = server.args.find((a) => {
      const v = normPath(a);
      return v !== "" && (ROOTS.has(v) || DRIVE.test(v) || v === home);
    });
    if (root !== undefined) hits.push({ server, message: `Args grant access to a filesystem root or the whole home folder (${normPath(root)}).` });
  }
  return hits;
}
