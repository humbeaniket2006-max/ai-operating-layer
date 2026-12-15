import { sanitize } from "./output.js";
import type { Report } from "./scan.js";

// The only file in Doctor that uses the network, reached only with --upload (audit invariant I1).

const TIMEOUT_MS = 30_000;

/** The ingest address for --upload <url>. https only, except this machine (localhost or 127.0.0.1). */
export function ingestUrl(input: string): URL {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    throw new Error("--upload needs your Orgroot server's URL, for example https://orgroot.example.internal");
  }
  // Never echo the input here: it may hold a password.
  if (u.username || u.password || u.search || u.hash) throw new Error("--upload takes a plain URL, without a user name, password, query or #fragment");
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new Error("--upload needs an https:// URL; http:// is allowed only for localhost and 127.0.0.1");
  u.pathname = `${u.pathname.replace(/\/{1,64}$/, "")}/api/v1/scans`;
  return u;
}

/** The machine token, from ORGROOT_TOKEN only. Its value is never printed, not even when it is malformed. */
export function machineToken(env: Record<string, string | undefined>): string {
  const t = env.ORGROOT_TOKEN?.trim();
  if (!t) throw new Error("--upload needs a machine token in the ORGROOT_TOKEN environment variable. Create one on your server's Machines page");
  if (!/^orgr_mt_[0-9A-Za-z]{43}$/.test(t)) throw new Error("ORGROOT_TOKEN is not a complete machine token (orgr_mt_ and 43 characters). Copy it again, or create a new one on the Machines page");
  return t;
}

/** Send one report to one URL. Redirects are not followed: the token and report go to that URL only. Throws a printable error. */
export async function upload(to: URL, token: string, report: Report, send: typeof fetch): Promise<void> {
  let res: Response;
  let text: string;
  try {
    res = await send(to, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(report),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (err) {
    const e = err as { name?: string; cause?: { code?: unknown } };
    const why = typeof e.cause?.code === "string" ? e.cause.code : e.name === "TimeoutError" ? "no answer in 30 seconds" : "network error";
    throw new Error(`upload failed: could not reach ${to.origin} (${why})`);
  }
  if (res.status === 201) return;
  if (res.status >= 300 && res.status < 400) throw new Error(`upload failed: ${to.origin} redirects elsewhere, and Doctor sends only to the URL you pass. Use the server's final URL`);
  let body: { code?: unknown; message?: unknown; fix?: unknown } | null = null;
  try {
    body = JSON.parse(text);
  } catch { /* not an Orgroot answer: reported below without quoting it */ }
  if (typeof body?.code !== "string" || typeof body.message !== "string" || typeof body.fix !== "string")
    throw new Error(`upload failed: ${to.origin} answered HTTP ${res.status} without an Orgroot error. Check the URL`);
  throw new Error(`upload refused: ${sanitize(body.code)} ${sanitize(body.message)} Fix: ${sanitize(body.fix)}`);
}
