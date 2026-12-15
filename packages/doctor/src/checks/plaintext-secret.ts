import type { CheckContext, Hit, Server } from "../types.js";

export const id = "plaintext-secret";

/** First 4 chars + "****"; values under 8 chars become "****" only. */
export const mask = (v: string): string => (v.length < 8 ? "****" : `${v.slice(0, 4)}****`);

// Single alternation of fixed prefixes, each followed by one character class: linear time.
// "sk-" is skipped after two letters: "task-manager-for-everything" and "disk-..." are names, not keys.
// "sk-ant-" and "sk-proj-" are specific enough to match anywhere.
// Also used by the server to refuse reports with an unmasked secret.
export const KNOWN_PREFIX = /sk-(?:ant|proj)-[A-Za-z0-9_-]{16,}|(?<![A-Za-z]{2})sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[bp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}/;
const SECRET_NAME = /key|token|secret|password/i;
// ${VAR}, ${env:VAR}, ${input:x}, $VAR, %VAR%: references, not literals.
const REFERENCE = /\$\{|^\$[A-Za-z_]\w*$|^%[A-Za-z_]\w*%$/;

/** A literal that is obviously not a secret: empty, a number, or a boolean. */
const trivial = (v: string) => v === "" || v === "true" || v === "false" || /^\d+$/.test(v);

/** Is this name/value pair a literal secret? Known prefixes count anywhere; secret-like names only for literals. */
export function isLiteralSecret(name: string, value: string): boolean {
  const v = value.trim();
  if (KNOWN_PREFIX.test(v)) return true;
  const bearer = v.toLowerCase().startsWith("bearer ") ? v.slice(7).trim() : undefined;
  if (bearer !== undefined) return !REFERENCE.test(bearer) && !trivial(bearer);
  return SECRET_NAME.test(name) && !REFERENCE.test(v) && !trivial(v);
}

/** Every literal secret in a server, with where it was found. Values never leave this module unmasked except for hashing. */
export function secretsOf(s: Server): { where: string; value: string }[] {
  const out: { where: string; value: string }[] = [];
  for (const [k, v] of Object.entries(s.env)) if (isLiteralSecret(k, v)) out.push({ where: `env ${k}`, value: v });
  for (const [k, v] of Object.entries(s.headers)) if (isLiteralSecret(k, v)) out.push({ where: `header ${k}`, value: v });
  s.args.forEach((a, i) => {
    const eq = a.startsWith("-") ? a.indexOf("=") : -1;
    if (eq > 0 && isLiteralSecret(a.slice(0, eq), a.slice(eq + 1))) out.push({ where: `arg ${i + 1}`, value: a.slice(eq + 1) });
    else if (KNOWN_PREFIX.test(a)) out.push({ where: `arg ${i + 1}`, value: a });
    else {
      // "--api-key VALUE": flag name says secret, next arg is the value.
      const next = s.args[i + 1];
      if (a.startsWith("-") && eq < 0 && next !== undefined && !next.startsWith("-") && isLiteralSecret(a, next))
        out.push({ where: `arg ${i + 2}`, value: next });
    }
  });
  if (s.url) {
    let u: URL | undefined;
    try { u = new URL(s.url); } catch { /* not a URL: prefix scan below still runs */ }
    if (u?.password) out.push({ where: "url password", value: u.password }); // raw, still percent-encoded
    if (u) for (const [k, v] of u.searchParams) if (isLiteralSecret(k, v)) out.push({ where: `url parameter ${k}`, value: v });
    if (!u && KNOWN_PREFIX.test(s.url)) out.push({ where: "url", value: s.url });
  }
  return out;
}

export function run(servers: Server[], _ctx: CheckContext): Hit[] {
  return servers.flatMap((server) =>
    secretsOf(server).map(({ where, value }) => ({ server, message: `Literal secret in ${where} (${mask(value)}).` })),
  );
}
