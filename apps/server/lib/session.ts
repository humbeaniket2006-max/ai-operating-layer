import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "orgroot_session";
export const SESSION_MS = 12 * 60 * 60 * 1000; // ORG-AUTH-440: sessions last 12 hours

const mac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest();

/**
 * Compare a submitted password with ORGROOT_ADMIN_PASSWORD. Both sides are HMAC-SHA256 digests
 * (same length whatever the input), compared with timingSafeEqual.
 */
export function passwordMatches(input: string, expected: string, secret: string): boolean {
  return timingSafeEqual(mac(secret, `password:${input}`), mac(secret, `password:${expected}`));
}

/** A session cookie value: `v1.<issued ms>.<nonce>.<HMAC>`. Holds no user data; there is one admin. */
export function signSession(secret: string, now = Date.now()): string {
  const body = `v1.${now}.${randomBytes(16).toString("base64url")}`;
  return `${body}.${mac(secret, `session:${body}`).toString("base64url")}`;
}

export type SessionState = "valid" | "missing" | "invalid" | "expired";

/** Check signature first (timing-safe), then age. A value issued in the future is invalid. */
export function verifySession(value: string | undefined, secret: string, now = Date.now()): SessionState {
  if (!value) return "missing";
  const dot = value.lastIndexOf(".");
  if (dot < 0) return "invalid";
  const body = value.slice(0, dot);
  const got = Buffer.from(value.slice(dot + 1), "base64url");
  const want = mac(secret, `session:${body}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return "invalid";
  const [version, issued] = body.split(".");
  const t = Number(issued);
  if (version !== "v1" || !Number.isSafeInteger(t) || t > now + 60_000) return "invalid";
  return now - t >= SESSION_MS ? "expired" : "valid";
}

/**
 * How long the browser keeps the cookie: longer than the session, which ends at 12 h by the signed issue
 * time. With equal lifetimes the browser drops the cookie first and ORG-AUTH-440 could never be shown.
 */
const COOKIE_MS = 7 * 24 * 60 * 60 * 1000;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Cookie attributes: HttpOnly, SameSite=Strict, Secure unless ORGROOT_PUBLIC_URL is a localhost URL. */
export function sessionCookie(publicUrl: string) {
  return {
    name: SESSION_COOKIE,
    httpOnly: true,
    sameSite: "strict",
    secure: !LOCAL_HOSTS.has(new URL(publicUrl).hostname),
    path: "/",
    maxAge: COOKIE_MS / 1000,
  } as const;
}

// ── Sign-in rate limit (ORG-AUTH-401 attempts left, ORG-AUTH-429 lock) ──────────────────────────
export const MAX_FAILURES = 5; // per address per minute
export const WINDOW_MS = 60_000;
export const LOCK_MS = 60_000;
/** Instance-wide backstop: X-Forwarded-For can be forged when no reverse proxy sets it. */
export const MAX_FAILURES_ALL = 50;

export type Attempt = { locked: false; left: number } | { locked: true; until: number };

// shortcut: in-memory and per process; restarts clear it and replicas don't share it. Move to Postgres when running more than one server process.
export class LoginLimiter {
  private failures = new Map<string, number[]>();
  private locks = new Map<string, number>();
  private all: number[] = [];
  private allLock = 0;

  private prune(now: number) {
    this.all = this.all.filter((t) => now - t < WINDOW_MS);
    for (const [ip, ts] of this.failures) {
      const live = ts.filter((t) => now - t < WINDOW_MS);
      if (live.length) this.failures.set(ip, live);
      else this.failures.delete(ip);
    }
    for (const [ip, until] of this.locks) if (until <= now) this.locks.delete(ip);
  }

  /** Before checking a password: is this address (or the whole instance) locked? */
  check(ip: string, now = Date.now()): Attempt {
    this.prune(now);
    const until = Math.max(this.locks.get(ip) ?? 0, this.allLock);
    if (until > now) return { locked: true, until };
    return { locked: false, left: MAX_FAILURES - (this.failures.get(ip)?.length ?? 0) };
  }

  /** Record a wrong password. Returns attempts left, or the lock that just started. */
  fail(ip: string, now = Date.now()): Attempt {
    this.prune(now);
    const ts = [...(this.failures.get(ip) ?? []), now];
    this.failures.set(ip, ts);
    this.all.push(now);
    if (this.all.length >= MAX_FAILURES_ALL) this.allLock = now + LOCK_MS;
    if (ts.length >= MAX_FAILURES) {
      this.locks.set(ip, now + LOCK_MS);
      this.failures.delete(ip);
    }
    return this.check(ip, now);
  }

  /** A correct password clears that address's failures. */
  succeed(ip: string): void {
    this.failures.delete(ip);
  }
}

/** One limiter per process, shared by every route bundle. */
export function loginLimiter(): LoginLimiter {
  const g = globalThis as { [k: symbol]: LoginLimiter | undefined };
  const key = Symbol.for("orgroot.loginLimiter");
  return (g[key] ??= new LoginLimiter());
}

/**
 * The client address for rate limiting: the last X-Forwarded-For entry, which is the one the nearest
 * proxy appended (Next.js adds the socket address when the header is absent). Behind a reverse proxy
 * that appends the client address, this is the client.
 */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  const last = xff?.split(",").pop()?.trim();
  return last || "unknown";
}
