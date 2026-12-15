"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../../components/Button";
import { CodeBlock } from "../../../components/CodeBlock";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { Field } from "../../../components/Field";
import { Toast } from "../../../components/Toast";

/** Send a change to this server. An ended session goes to the login page with its notice. */
async function send(url: string, init: RequestInit): Promise<{ status: number; body: Record<string, string> }> {
  try {
    const r = await fetch(url, init);
    if (r.status === 401) window.location.assign("/login?expired=1");
    return { status: r.status, body: r.status === 204 ? {} : ((await r.json()) as Record<string, string>) };
  } catch {
    return { status: 0, body: {} };
  }
}

const Step = ({ n, children }: { n: string; children: ReactNode }) => (
  <div className="card-h">
    <span>
      <span className="mono" style={{ color: "var(--muted)", marginRight: 12 }}>
        {n}
      </span>
      {children}
    </span>
  </div>
);

/** The new token, in full, until the page is left. Browsers allow clipboard access only over https or localhost, so elsewhere Copy selects it. */
function NewToken({ token }: { token: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [label, setLabel] = useState("Copy");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setLabel("Copied");
    } catch {
      window.getSelection()?.selectAllChildren(ref.current!);
      setLabel("Selected, now copy");
    }
  };
  return (
    <div className="callout warn" role="status" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
      <span ref={ref} className="mono" style={{ fontSize: 14, color: "var(--text)", overflowWrap: "anywhere" }}>
        {token}
      </span>
      <span>Shown once. Stored only as a hash on this server.</span>
      <Button variant="secondary" small onClick={() => void copy()}>
        {label}
      </Button>
    </div>
  );
}

/** Cards 01 (create a token) and 02 (run Doctor). The token lives only in this component's state. */
export function Connect({ publicUrl, teams }: { publicUrl: string; teams: readonly { id: string; name: string }[] }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async (form: HTMLFormElement) => {
    const f = new FormData(form);
    setBusy(true);
    setError("");
    setToken("");
    const { status, body } = await send("/api/machines", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: f.get("name"), teamId: f.get("team") || null }),
    });
    setBusy(false);
    if (status === 201 && body.token) {
      setToken(body.token);
      form.reset();
      router.refresh();
    } else setError(body.code ? `${body.message} ${body.code}` : (body.message ?? "This server didn't answer. No token was shown. Try again."));
  };
  return (
    <>
      <section className="card rise" style={{ marginTop: 28 }} aria-label="Create a machine token">
        <Step n="01">Create a machine token</Step>
        <form
          className="card-b"
          style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}
          onSubmit={(e) => {
            e.preventDefault();
            void create(e.currentTarget);
          }}
        >
          <div style={{ flex: "1 1 220px" }}>
            <Field id="m-name" name="name" type="text" label="Machine name" mono required maxLength={64} autoComplete="off" error={error || undefined} />
          </div>
          <div style={{ flex: "0 1 200px" }}>
            <Field id="m-team" name="team" type="select" label="Team">
              <option value="">No team</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Field>
          </div>
          <Button type="submit" loading={busy}>
            Create token
          </Button>
        </form>
        {token && (
          <div className="card-b" style={{ paddingTop: 0 }}>
            <NewToken key={token} token={token} />
          </div>
        )}
      </section>
      <section className="card rise" style={{ marginTop: 14, animationDelay: ".08s" }} aria-label="Run Doctor">
        <Step n="02">Run Doctor on that machine</Step>
        <div className="card-b">
          <CodeBlock lines={[{ cmd: `export ORGROOT_TOKEN=orgr_mt_…${token.slice(-4)}` }, { cmd: `orgroot doctor --upload ${publicUrl}` }]} />
          <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, fontSize: 14 }}>
            <div>
              <strong style={{ fontWeight: 500 }}>Sent to your server</strong>
              <div style={{ color: "var(--text-2)" }}>Scores, findings, client and server names, Doctor version. Config paths are sent, with your home folder shown as ~.</div>
            </div>
            <div>
              <strong style={{ fontWeight: 500 }}>Never sent</strong>
              <div style={{ color: "var(--text-2)" }}>Secret values, prompts, file contents, anything outside MCP configs.</div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/** Reload the page's data while a machine is waiting for its first scan. */
export function Poll({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [seconds, router]);
  return null;
}

/** Row action: revoke after a confirm, with the result in a toast. Stays mounted once revoked, so the toast survives the refresh. */
export function Revoke({ id, name, revoked }: { id: string; name: string; revoked: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; code?: string }>();
  const close = useCallback(() => setResult(undefined), []);
  const revoke = async () => {
    setBusy(true);
    const { status, body } = await send(`/api/machines?id=${id}`, { method: "DELETE" });
    setBusy(false);
    setOpen(false);
    const ok = status === 204 || status === 404; // 404: already revoked, e.g. in another tab
    setResult(ok ? { ok } : { ok, code: body.code ?? "ORG-UI-500" });
    if (ok) router.refresh();
  };
  return (
    <>
      {!revoked && (
        <Button variant="danger" small aria-label={`Revoke token for ${name}`} onClick={() => setOpen(true)}>
          Revoke
        </Button>
      )}
      <ConfirmDialog open={open} title={`Revoke token for ${name}?`} confirmLabel="Revoke token" busy={busy} onConfirm={() => void revoke()} onCancel={() => setOpen(false)}>
        Uploads from this machine stop immediately. Its past scans stay. This can't be undone; you can create a new token later.
      </ConfirmDialog>
      {result && (
        <Toast tone={result.ok ? "success" : "failure"} code={result.code} onClose={close}>
          {result.ok ? `Token for ${name} revoked` : `Couldn't revoke the token for ${name}. Nothing changed.`}
        </Toast>
      )}
    </>
  );
}
