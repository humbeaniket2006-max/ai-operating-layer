import type { Metadata } from "next";
import { headers } from "next/headers";
import { Button } from "../../components/Button";
import { Callout } from "../../components/Callout";
import { Field } from "../../components/Field";
import { RootGlyph } from "../../components/Sidebar";
import { env } from "../../lib/env";
import { CATALOG } from "../../lib/errors";
import { clientIp, LOCK_MS, loginLimiter, MAX_FAILURES } from "../../lib/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Sign in" };

type Search = { error?: string; left?: string; expired?: string };

/** Attempts left from the query, accepted only as 1..MAX_FAILURES-1 (display only; the limit is enforced in /api/session). */
function attemptsLeft(s: Search): number | undefined {
  const n = Number(s.left);
  return s.error === "1" && Number.isInteger(n) && n >= 1 && n < MAX_FAILURES ? n : undefined;
}

/** design/screens/login.html. One "Admin password" field; no username, no sign-up. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Search> }) {
  const s = await searchParams;
  const host = new URL(env().ORGROOT_PUBLIC_URL).host;
  // The real lock, not the ?locked=1 flag: a reload after 60 s must not still say "locked".
  const { locked } = loginLimiter().check(clientIp(await headers()));
  const left = locked ? undefined : attemptsLeft(s);
  const lockSeconds = LOCK_MS / 1000;
  return (
    <main style={{ minHeight: "100vh", display: "flex", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 420px", display: "grid", placeItems: "center", padding: "40px 24px" }}>
        <div style={{ width: "min(400px, 100%)" }}>
          <div className="brand" style={{ padding: 0 }}>
            <RootGlyph />
            orgroot
          </div>
          <h1 className="title" style={{ fontSize: 30, marginTop: 28 }}>
            Sign in to{" "}
            <span className="mono" style={{ fontSize: ".7em" }}>
              {host}
            </span>
          </h1>
          <p className="lead" style={{ fontSize: 14.5 }}>
            There are no accounts. Use the admin password set in this server&apos;s .env.
          </p>
          {s.expired === "1" && (
            <div style={{ marginTop: 20 }}>
              <Callout tone="warn">
                <strong>{CATALOG["ORG-AUTH-440"].title}.</strong> {CATALOG["ORG-AUTH-440"].fix} Code <span className="mono">ORG-AUTH-440</span>.
              </Callout>
            </div>
          )}
          <form className="stack" style={{ marginTop: 24 }} method="post" action="/api/session">
            <Field
              id="pw"
              name="password"
              label="Admin password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              error={left === undefined ? undefined : `Wrong password. ${left} ${left === 1 ? "attempt" : "attempts"} left before a ${lockSeconds} second lock.`}
            />
            <Button type="submit" arrow style={{ width: "100%" }}>
              Sign in
            </Button>
          </form>
          {locked && (
            <div style={{ marginTop: 20 }}>
              <Callout tone="danger">
                <strong>Too many attempts.</strong> Sign-in is locked for {lockSeconds} seconds from this address. Code <span className="mono">ORG-AUTH-429</span>.
              </Callout>
            </div>
          )}
          <p style={{ marginTop: 28, fontSize: 12.5, color: "var(--muted)" }}>Lost the password? Change ORGROOT_ADMIN_PASSWORD in .env and restart the server.</p>
        </div>
      </div>
      <div className="login-scene" aria-hidden="true" />
    </main>
  );
}
