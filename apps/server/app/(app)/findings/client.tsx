"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Field } from "../../../components/Field";
import { FilterChip } from "../../../components/FilterChip";
import { findingsHref, SEVERITIES, type Filters as Values, type Severity } from "../../../lib/findings-url";

const TYPING_MS = 300;

/** Severity chips, team, client and search. The filters live in the URL; the server applies them. */
export function Filters({ value, counts, teams, clients }: { value: Omit<Values, "page">; counts: Record<Severity, number>; teams: readonly { id: string; name: string }[]; clients: readonly { id: string; name: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState(value.q ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Pending text is included, so a click right after typing doesn't drop it.
  const go = (change: Partial<Values>) => {
    clearTimeout(timer.current);
    router.replace(findingsHref({ ...value, q: q.trim(), ...change }), { scroll: false });
  };
  return (
    <div style={{ marginTop: 24, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
      <div role="group" aria-label="Severity" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <FilterChip on={!value.severity} label="All" onClick={() => go({ severity: undefined })} />
        {SEVERITIES.map((s) => (
          <FilterChip key={s} on={value.severity === s} label={s[0]!.toUpperCase() + s.slice(1)} count={counts[s]} onClick={() => go({ severity: s })} />
        ))}
      </div>
      <div style={{ flex: 1 }} />
      <Field id="f-team" type="select" label="Team" value={value.team ?? ""} onChange={(e) => go({ team: e.target.value })}>
        <option value="">All teams</option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        <option value="none">No team</option>
      </Field>
      <Field id="f-client" type="select" label="Client" value={value.client ?? ""} onChange={(e) => go({ client: e.target.value })}>
        <option value="">All clients</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Field>
      <Field
        id="f-q"
        type="search"
        label="Search"
        placeholder="Server or machine"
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
