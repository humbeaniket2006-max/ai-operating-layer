import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "../../../components/Button";
import { Callout } from "../../../components/Callout";
import { Field } from "../../../components/Field";
import { RootGlyph } from "../../../components/Sidebar";
import { env } from "../../../lib/env";
import { checkRequest, PARAMS, type Params } from "../../../lib/oauth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot · Connect Claude" };

/** The Connect page (design/screens/connect.html): a person lets the Claude apps read cards as them. */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const checked = checkRequest(p);
  if (checked !== "unknown" && "redirect" in checked) redirect(checked.redirect);
  return (
    <main style={{ minHeight: "100vh", display: "flex", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 420px", display: "grid", placeItems: "center", padding: "40px 24px" }}>
        <div style={{ width: "min(400px, 100%)" }}>
          <div className="brand" style={{ padding: 0 }}>
            <RootGlyph />
            orgroot
          </div>
          <h1 className="title" style={{ fontSize: 30, marginTop: 28 }}>
            Connect Claude to{" "}
            <span className="mono" style={{ fontSize: ".7em", overflowWrap: "anywhere" }}>
              {new URL(env().ORGROOT_PUBLIC_URL).host}
            </span>
          </h1>
          {checked === "unknown" ? (
            <div style={{ marginTop: 20 }}>
              <Callout tone="danger">
                <strong>This app can&apos;t connect.</strong> Only the Claude apps can sign in here. Nothing was shared.
              </Callout>
            </div>
          ) : (
            <>
              <p className="lead" style={{ fontSize: 14.5 }}>
                An app at <strong style={{ fontWeight: 500 }}>claude.ai</strong> asks to read company cards as you. It gets only the cards you may read, and can&apos;t change them.
              </p>
              <form className="stack" style={{ marginTop: 24 }} method="post" action="/oauth/confirm">
                {PARAMS.map((k) => typeof p[k] === "string" && <input key={k} type="hidden" name={k} value={p[k]} />)}
                <Field
                  id="pt"
                  name="token"
                  type="password"
                  label="Your personal token"
                  mono
                  required
                  autoFocus
                  autoComplete="off"
                  placeholder="orgr_pt_…"
                  help="From your Orgroot admin. Claude does not see it."
                  error={p.refused === "1" ? "This token is unknown or revoked. Ask your Orgroot admin for a new one." : undefined}
                />
                <Button type="submit" arrow style={{ width: "100%" }}>
                  Connect
                </Button>
              </form>
              <p style={{ marginTop: 20, fontSize: 12.5, color: "var(--muted)" }}>
                After this you return to <span className="mono">claude.ai</span>. If you didn&apos;t start this from Claude, close this page.
              </p>
            </>
          )}
        </div>
      </div>
      <div className="login-scene" aria-hidden="true" />
    </main>
  );
}
