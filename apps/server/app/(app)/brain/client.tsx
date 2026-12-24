"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../components/Button";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { Field } from "../../../components/Field";
import { FilterChip } from "../../../components/FilterChip";
import { Toast } from "../../../components/Toast";
import { type CardFilters, cardsHref, type Label, LABEL_NAMES, LABELS, MAX_BODY, MAX_TITLE, type TeamNode } from "../../../lib/brain-shared";
import type { CardInput } from "../../../lib/cards";
import { send } from "../send";

type Person = { id: string; name: string };

const TYPING_MS = 300;
const ANY = "*"; // "" is the whole company

/** Team, label, person and search. The filters live in the URL; the server applies them. */
export function Filters({ value, teams, people }: { value: CardFilters; teams: readonly TeamNode[]; people: readonly Person[] }) {
  const router = useRouter();
  const [q, setQ] = useState(value.q ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Pending text is included, so a choice right after typing doesn't drop it.
  const go = (change: CardFilters) => {
    clearTimeout(timer.current);
    router.replace(cardsHref({ ...value, q: q.trim(), ...change }), { scroll: false });
  };
  return (
    <div style={{ marginTop: 28, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
      <Field id="b-team" type="select" label="Team" value={value.team ?? ANY} onChange={(e) => go({ team: e.target.value === ANY ? undefined : e.target.value })}>
        <option value={ANY}>All teams</option>
        {teams.map((t) => (
          <option key={t.path} value={t.path}>
            {t.name}
          </option>
        ))}
      </Field>
      <Field id="b-label" type="select" label="Label" value={value.label ?? ""} onChange={(e) => go({ label: (e.target.value || undefined) as Label | undefined })}>
        <option value="">All labels</option>
        {LABEL_NAMES.map((l) => (
          <option key={l} value={l}>
            {LABELS[l].split(" · ")[0]}
          </option>
        ))}
      </Field>
      <Field id="b-as" type="select" label="View as" value={value.as ?? ""} onChange={(e) => go({ as: e.target.value || undefined })}>
        <option value="">Admin, all cards</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Field>
      <Field
        id="b-q"
        type="search"
        label="Search"
        placeholder="Word in a card"
        maxLength={100}
        value={q}
        onChange={(e) => {
          const text = e.target.value;
          setQ(text);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => go({ q: text.trim() }), TYPING_MS);
        }}
      />
    </div>
  );
}

const under = (path: string, team: string) => team === "" || path === team || path.startsWith(`${team}.`);

/** The card editor (design/screens/brain-card.html), for a new card or an existing one. */
export function CardForm({ id, card, teams, owners }: { id?: string; card: CardInput; teams: readonly TeamNode[]; owners: readonly Person[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState(card);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string; code?: string }>();
  const close = useCallback(() => setError(undefined), []);
  const set = (change: Partial<CardInput>) => setDraft({ ...draft, ...change });
  const errorAt = (name: string) => (error?.field === name ? error.message : undefined);
  const others = teams.filter((t) => t.path && !under(t.path, draft.path)); // the card's own team and those under it already see it

  const run = async (url: string, init: RequestInit) => {
    setBusy(true);
    setError(undefined);
    const { status, body } = await send(url, init);
    if (status >= 200 && status < 300) {
      router.push("/brain");
      router.refresh();
      return;
    }
    setBusy(false);
    setAsking(false);
    setError({ message: body.message ?? "This server didn't answer. Nothing was saved.", field: body.field, code: body.code });
  };
  const save = () =>
    run(id ? `/api/cards?id=${id}` : "/api/cards", {
      method: id ? "PUT" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...draft, shared: draft.shared.filter((p) => others.some((t) => t.path === p)) }),
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="row2" style={{ marginTop: 28, alignItems: "flex-start" }}>
        <section className="card" style={{ flex: "2 1 480px", minWidth: 0 }} aria-label="Text">
          <div className="card-h">
            Text <small>one fact or rule per card</small>
          </div>
          <div className="card-b stack">
            <Field id="c-title" type="text" label="Title" required maxLength={MAX_TITLE} autoComplete="off" value={draft.title} onChange={(e) => set({ title: e.target.value })} help={`Up to ${MAX_TITLE} characters.`} error={errorAt("title")} />
            <Field
              id="c-body"
              type="textarea"
              label="Body"
              required
              rows={10}
              maxLength={MAX_BODY}
              value={draft.body}
              onChange={(e) => set({ body: e.target.value })}
              help={`${draft.body.length.toLocaleString("en")} of ${MAX_BODY.toLocaleString("en")} characters. Don’t put keys or passwords in a card.`}
              error={errorAt("body")}
            />
          </div>
        </section>
        <section className="card" style={{ flex: "1 1 300px", minWidth: 0 }} aria-label="Who can read it">
          <div className="card-h">Who can read it</div>
          <div className="card-b stack">
            <Field id="c-team" type="select" label="Team" value={draft.path} onChange={(e) => set({ path: e.target.value })} help="This team, the teams under it, and level 5 above it.">
              {teams.map((t) => (
                <option key={t.path} value={t.path}>
                  {t.name}
                </option>
              ))}
            </Field>
            <Field id="c-label" type="select" label="Label" value={draft.label} onChange={(e) => set({ label: e.target.value as Label })}>
              {LABEL_NAMES.map((l) => (
                <option key={l} value={l}>
                  {LABELS[l]}
                </option>
              ))}
            </Field>
            {others.length > 0 && draft.label !== "restricted" && (
              <div className="field">
                <span id="c-share" style={{ fontSize: "var(--fs-small)", color: "var(--text-2)" }}>
                  Also share with
                </span>
                <div role="group" aria-labelledby="c-share" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {others.map((t) => {
                    const on = draft.shared.includes(t.path);
                    return <FilterChip key={t.path} on={on} label={t.name} onClick={() => set({ shared: on ? draft.shared.filter((p) => p !== t.path) : [...draft.shared, t.path] })} />;
                  })}
                </div>
                <span className="help">The label still applies.</span>
              </div>
            )}
          </div>
          <div className="card-b stack" style={{ borderTop: "1px solid var(--border-soft)" }}>
            <Field id="c-owner" type="select" label="Owner" value={draft.ownerId ?? ""} onChange={(e) => set({ ownerId: e.target.value || null })} help="Keeps the card correct.">
              <option value="">No owner</option>
              {owners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Field>
            <Field id="c-until" type="date" label="Valid until" value={draft.validUntil ?? ""} onChange={(e) => set({ validUntil: e.target.value || null })} help="After this date AI tools show a warning. Leave empty for no date." error={errorAt("validUntil")} />
          </div>
        </section>
      </div>
      <div style={{ marginTop: 14, display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between" }}>
        {id ? (
          <Button variant="danger" disabled={busy} onClick={() => setAsking(true)}>
            Delete card
          </Button>
        ) : (
          <span />
        )}
        <span style={{ display: "flex", gap: 10 }}>
          <Button variant="secondary" href="/brain">
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save card
          </Button>
        </span>
      </div>
      <ConfirmDialog open={asking} title={`Delete “${card.title}”?`} confirmLabel="Delete card" busy={busy} onConfirm={() => void run(`/api/cards?id=${id}`, { method: "DELETE" })} onCancel={() => setAsking(false)}>
        AI tools stop finding it at once. This can’t be undone.
      </ConfirmDialog>
      {error && !error.field && (
        <Toast tone="failure" code={error.code} onClose={close}>
          {error.message}
        </Toast>
      )}
    </form>
  );
}
