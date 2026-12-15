import type { Report } from "./scan.js";

// A home folder: /Users/<x>, /home/<x>, C:\Users\<x> (also /mnt/c/Users/<x> in WSL). Linear: disjoint classes, and the
// lookbehind keeps a match from starting inside a run of separators.
const BASE = String.raw`(?:[A-Za-z]:|[\\/]mnt[\\/][A-Za-z])?[\\/]+(?:Users|home)[\\/]+`;
const WHOLE = new RegExp(String.raw`^${BASE}[^\\/]+(?:[\\/]+|$)`, "i"); // the string is a path: the name may hold anything
const INSIDE = new RegExp(String.raw`(?<![\w.~\\/-])${BASE}[^\\/"'()[\]]+(?:[\\/]+|(?=["'()[\]])|$)`, "gi"); // a path quoted in text

const tail = (m: string) => (/[\\/]$/.test(m) ? "~/" : "~");

/** Show any user's home folder as "~": /Users/<x>/a, /home/<x>/a and C:\Users\<x>\a all become ~/a. The server runs this too. */
export function tilde(s: string): string {
  if (WHOLE.test(s)) return s.replace(WHOLE, tail).replaceAll("\\", "/");
  return s.replace(INSIDE, tail);
}

/** Who and where this machine is, so it can be taken out of a report. */
export interface Identity {
  home: string;
  user?: string;
  host?: string;
  env: Record<string, string | undefined>;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Matches a folder in any letter case and with any separators (messages lower-case or JSON-escape paths). */
function folder(dir: string | undefined): RegExp | undefined {
  const parts = (dir ?? "").split(/[\\/]+/).filter(Boolean);
  if (!parts.length) return undefined;
  const lead = /^[\\/]/.test(dir!) ? String.raw`[\\/]+` : "";
  return new RegExp(String.raw`(?<![\w.~\\/-])${lead}${parts.map(escape).join(String.raw`[\\/]+`)}(?![\w.-])`, "gi");
}

// Shared account and host names say nothing about a person, and replacing them would garble messages.
const GENERIC = new Set(["root", "user", "admin", "administrator", "home", "server", "localhost"]);

function word(name: string | undefined): RegExp | undefined {
  if (!name || name.length < 3 || GENERIC.has(name.toLowerCase())) return undefined;
  return new RegExp(String.raw`(?<![\p{L}\p{N}])${escape(name)}(?![\p{L}\p{N}])`, "giu");
}

/**
 * The copy of a report that --upload sends. Home folders become "~", folders taken from environment
 * variables show the variable's name, the user and host names become <user> and <host>, and masked
 * secrets keep only their type: "(GitHub token, ghp_****)" becomes "(GitHub token ****)".
 */
export function forUpload(r: Report, who: Identity): Report {
  const rules: [RegExp | undefined, string][] = [
    [folder(who.home), "~"],
    [folder(who.env.USERPROFILE), "~"],
    [folder(who.env.APPDATA), "%APPDATA%"],
    [folder(who.env.COPILOT_HOME), "$$COPILOT_HOME"],
  ];
  const names: [RegExp | undefined, string][] = [
    [word(who.host), "<host>"],
    [word(who.host?.split(".")[0]), "<host>"],
    [word(who.user), "<user>"],
  ];
  const apply = (s: string, list: [RegExp | undefined, string][]) => list.reduce((t, [re, to]) => (re ? t.replace(re, to) : t), s);
  const clean = (s: string) => apply(tilde(apply(s, rules)), names);
  return {
    ...r,
    findings: r.findings.map((f) => ({
      ...f,
      server: clean(f.server),
      sourceFile: clean(f.sourceFile),
      message: clean(f.message.replace(/, [^]{0,4}\*{4}\)/g, " ****)")),
    })),
    servers: r.servers.map((s) => ({ ...s, name: clean(s.name), sourceFile: clean(s.sourceFile) })),
    files: r.files.map((f) => ({ ...f, path: clean(f.path) })),
    errors: r.errors.map(clean),
  };
}
