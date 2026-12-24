"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Button } from "../../../components/Button";
import { Field } from "../../../components/Field";
import { Table } from "../../../components/Table";
import { Toast } from "../../../components/Toast";
import type { TeamNode } from "../../../lib/brain-shared";
import { send } from "../send";

type Team = { id: string; name: string };
export type Source = { provider: string; providerName: string; id: string; label: string; teamId: string | null; cost: string };

const JSON_TYPE = { "content-type": "application/json" };

export function AddTeam({ teams }: { teams: readonly TeamNode[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const add = async (form: HTMLFormElement) => {
    setBusy(true);
    setError("");
    const { status, body } = await send("/api/settings", { method: "POST", headers: JSON_TYPE, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    setBusy(false);
    if (status !== 201) return setError(body.code ? `${body.message} ${body.code}` : (body.message ?? "This server didn't answer. Try again."));
    form.reset();
    router.refresh();
  };
  return (
    <form
      className="card-b"
      style={{ borderTop: "1px solid var(--border-soft)", display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}
      onSubmit={(e) => {
        e.preventDefault();
        void add(e.currentTarget);
      }}
    >
      <div style={{ flex: 1, minWidth: 180 }}>
        <Field id="t-name" name="name" type="text" label="New team" placeholder="Design" required maxLength={64} autoComplete="off" error={error || undefined} />
      </div>
      <div style={{ flex: 1, minWidth: 140 }}>
        <Field id="t-parent" name="parent" type="select" label="Under">
          {teams.map((t) => (
            <option key={t.path} value={t.path}>
              {t.name}
            </option>
          ))}
        </Field>
      </div>
      <Button type="submit" loading={busy}>
        Add team
      </Button>
    </form>
  );
}

/** Which team pays for which workspace or project. Changes are kept here until Save mapping. */
export function Mapping({ sources, teams }: { sources: readonly Source[]; teams: readonly Team[] }) {
  const router = useRouter();
  const key = (s: Source) => `${s.provider} ${s.id}`;
  const [saved, setSaved] = useState<Record<string, string>>({}); // saved here, until the page's own data catches up
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; code?: string }>();
  const close = useCallback(() => setResult(undefined), []);
  const current = (s: Source) => saved[key(s)] ?? s.teamId ?? "";
  const changed = sources.filter((s) => draft[key(s)] !== undefined && draft[key(s)] !== current(s));
  const save = async () => {
    setBusy(true);
    const mapping = changed.map((s) => ({ provider: s.provider, sourceId: s.id, teamId: draft[key(s)] || null }));
    const { status, body } = await send("/api/settings", { method: "PUT", headers: JSON_TYPE, body: JSON.stringify({ mapping }) });
    setBusy(false);
    if (status !== 204) return setResult({ ok: false, text: `${body.message ?? "This server didn't answer."} The mapping was not saved.`, code: body.code });
    setSaved({ ...saved, ...draft });
    setDraft({});
    setResult({ ok: true, text: "Mapping saved" });
    router.refresh();
  };
  return (
    <>
      <Table minWidth={0} columns={[{ label: "Provider" }, { label: "Source" }, { label: "Team" }, { label: "30 days", num: true }]}>
        {sources.map((s) => (
          <tr key={key(s)}>
            <td>{s.providerName}</td>
            <td className="mono" title={s.id}>
              {s.label}
            </td>
            <td>
              <select className="select" aria-label={`Team for ${s.label}`} value={draft[key(s)] ?? current(s)} onChange={(e) => setDraft({ ...draft, [key(s)]: e.target.value })}>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
                <option value="">Unassigned</option>
              </select>
            </td>
            <td className="num">{s.cost}</td>
          </tr>
        ))}
      </Table>
      <div style={{ padding: "14px 20px", borderTop: "1px solid var(--border-soft)", display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <Button variant="secondary" disabled={!changed.length || busy} onClick={() => setDraft({})}>
          Discard
        </Button>
        <Button disabled={!changed.length} loading={busy} onClick={() => void save()}>
          Save mapping
        </Button>
      </div>
      {result && (
        <Toast tone={result.ok ? "success" : "failure"} code={result.code} onClose={close}>
          {result.text}
        </Toast>
      )}
    </>
  );
}
