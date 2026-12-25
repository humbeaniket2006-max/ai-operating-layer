"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Button } from "../../../components/Button";
import { CodeBlock } from "../../../components/CodeBlock";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { Field } from "../../../components/Field";
import { Table } from "../../../components/Table";
import { Toast } from "../../../components/Toast";
import { levelName, LEVELS, type Status, STATUS_NAMES, STATUSES, type TeamNode } from "../../../lib/brain-shared";
import { NewToken } from "../machines/client";
import { send } from "../send";

type Result = { ok: boolean; text: string; code?: string };

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const NO_ANSWER = "This server didn't answer. Nothing changed.";

const TeamOptions = ({ teams }: { teams: readonly TeamNode[] }) =>
  teams.map((t) => (
    <option key={t.path} value={t.path}>
      {t.name}
    </option>
  ));
const LevelOptions = () =>
  LEVELS.map((_, i) => (
    <option key={i} value={i + 1}>
      {levelName(i + 1)}
    </option>
  ));

export function AddPerson({ teams }: { teams: readonly TeamNode[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (form: HTMLFormElement) => {
    const f = new FormData(form);
    setBusy(true);
    setError("");
    const { status, body } = await send("/api/people", json("POST", { name: f.get("name"), path: f.get("path"), level: Number(f.get("level")) }));
    setBusy(false);
    if (status !== 201) return setError(body.code ? `${body.message} ${body.code}` : (body.message ?? NO_ANSWER));
    form.reset();
    router.push(`/people?id=${body.id}`, { scroll: false });
  };
  return (
    <form
      className="card-b"
      style={{ borderTop: "1px solid var(--border-soft)", display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}
      onSubmit={(e) => {
        e.preventDefault();
        void add(e.currentTarget);
      }}
    >
      <div style={{ flex: "1 1 200px" }}>
        <Field id="p-name" name="name" type="text" label="New person" placeholder="Full name" required maxLength={80} autoComplete="off" error={error || undefined} />
      </div>
      <div style={{ flex: "1 1 160px" }}>
        <Field id="p-team" name="path" type="select" label="Team">
          <TeamOptions teams={teams} />
        </Field>
      </div>
      <div style={{ flex: "0 1 150px" }}>
        <Field id="p-level" name="level" type="select" label="Level">
          <LevelOptions />
        </Field>
      </div>
      <Button type="submit" loading={busy}>
        Add person
      </Button>
    </form>
  );
}

/** Team, level and status of the open person. Exiting asks first, because it revokes their tokens. */
export function EditPerson({ person, teams }: { person: { id: string; name: string; path: string; level: number; status: Status }; teams: readonly TeamNode[] }) {
  const router = useRouter();
  const [path, setPath] = useState(person.path);
  const [level, setLevel] = useState(person.level);
  const [status, setStatus] = useState(person.status);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<Result>();
  const close = useCallback(() => setError(undefined), []);
  const save = async () => {
    setBusy(true);
    const r = await send("/api/people", json("PATCH", { id: person.id, path, level, status }));
    setBusy(false);
    setAsking(false);
    if (r.status !== 204) return setError({ ok: false, text: r.body.message ?? NO_ANSWER, code: r.body.code });
    router.refresh();
  };
  return (
    <>
      <form
        className="card-b"
        style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}
        onSubmit={(e) => {
          e.preventDefault();
          if (status === "exited" && person.status !== "exited") setAsking(true);
          else void save();
        }}
      >
        <div style={{ flex: "1 1 180px" }}>
          <Field id="e-team" type="select" label="Team" value={path} onChange={(e) => setPath(e.target.value)}>
            <TeamOptions teams={teams} />
          </Field>
        </div>
        <div style={{ flex: "1 1 150px" }}>
          <Field id="e-level" type="select" label="Level" value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            <LevelOptions />
          </Field>
        </div>
        <div style={{ flex: "1 1 150px" }}>
          <Field id="e-status" type="select" label="Status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {STATUS_NAMES.map((s) => (
              <option key={s} value={s}>
                {STATUSES[s]}
              </option>
            ))}
          </Field>
        </div>
        <Button type="submit" loading={busy} disabled={path === person.path && level === person.level && status === person.status}>
          Save
        </Button>
      </form>
      <div className="card-b" style={{ paddingTop: 0, fontSize: "var(--fs-small)", color: "var(--muted)" }}>
        On notice: nothing above internal. Exited: no cards, and all tokens are revoked.
      </div>
      <ConfirmDialog open={asking} title={`Mark ${person.name} as exited?`} confirmLabel="Mark as exited" busy={busy} onConfirm={() => void save()} onCancel={() => setAsking(false)}>
        Their AI tools stop getting cards at once and all their tokens are revoked. If they return, they need a new token.
      </ConfirmDialog>
      {error && (
        <Toast tone="failure" code={error.code} onClose={close}>
          {error.text}
        </Toast>
      )}
    </>
  );
}

/** Personal tokens of the open person. A new token lives only in this component's state. */
export function Tokens({ person, tokens, publicUrl }: { person: { id: string; name: string; exited: boolean }; tokens: readonly { id: string; created: string }[]; publicUrl: string }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<{ id: string; created: string }>();
  const [result, setResult] = useState<Result>();
  const close = useCallback(() => setResult(undefined), []);
  const create = async () => {
    setBusy(true);
    setToken("");
    const { status, body } = await send("/api/people/tokens", json("POST", { personId: person.id }));
    setBusy(false);
    if (status !== 201 || !body.token) return setResult({ ok: false, text: body.message ?? "This server didn't answer. No token was shown. Try again.", code: body.code });
    setToken(body.token);
    router.refresh();
  };
  const revoke = async () => {
    setBusy(true);
    const { status, body } = await send(`/api/people/tokens?id=${asking!.id}`, { method: "DELETE" });
    setBusy(false);
    setAsking(undefined);
    const ok = status === 204 || status === 404; // 404: already revoked, e.g. in another tab
    setResult(ok ? { ok, text: "Token revoked" } : { ok, text: "Couldn't revoke the token. Nothing changed.", code: body.code });
    if (ok) {
      setToken(""); // it may be the one just shown
      router.refresh();
    }
  };
  return (
    <>
      <div className="card-h" style={{ borderTop: "1px solid var(--border)" }}>
        Personal tokens
        <Button variant="secondary" small loading={busy && !asking} disabled={person.exited} onClick={() => void create()}>
          Create token
        </Button>
      </div>
      <div className="card-b stack">
        {token && !person.exited && (
          <NewToken key={token} token={token}>
            Shown once. Give it to {person.name} only.
          </NewToken>
        )}
        <div>
          <div style={{ fontSize: "var(--fs-small)", color: "var(--text-2)", marginBottom: 6 }}>Connect Claude Code</div>
          <CodeBlock lines={[{ cmd: `claude mcp add --transport http orgroot ${publicUrl}/mcp --header "Authorization: Bearer orgr_pt_…${token.slice(-4)}"` }]} />
        </div>
      </div>
      {tokens.length > 0 && (
        <Table minWidth={0} columns={[{ label: "Token" }, { label: "" }]}>
          {tokens.map((t) => (
            <tr key={t.id}>
              <td>Created {t.created}</td>
              <td className="num">
                <Button variant="danger" small aria-label={`Revoke token created ${t.created}`} onClick={() => setAsking(t)}>
                  Revoke
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <ConfirmDialog open={asking !== undefined} title={`Revoke the token created ${asking?.created}?`} confirmLabel="Revoke token" busy={busy} onConfirm={() => void revoke()} onCancel={() => setAsking(undefined)}>
        AI tools that use it, and Claude apps connected with it, stop getting cards at once. This can’t be undone; you can create a new token.
      </ConfirmDialog>
      {result && (
        <Toast tone={result.ok ? "success" : "failure"} code={result.code} onClose={close}>
          {result.text}
        </Toast>
      )}
    </>
  );
}
