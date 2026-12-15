"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { Button } from "../../../../components/Button";
import { Field } from "../../../../components/Field";
import { Toast } from "../../../../components/Toast";
import { send } from "../../send";

/** "Change team": the button opens a small form in place. */
export function ChangeTeam({ id, teamId, teams }: { id: string; teamId: string | null; teams: readonly { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const close = useCallback(() => setDone(false), []);
  const save = async (team: FormDataEntryValue | null) => {
    setBusy(true);
    setError("");
    const { status, body } = await send("/api/machines", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, teamId: team || null }) });
    setBusy(false);
    if (status !== 204) return setError(body.code ? `${body.message} ${body.code}` : (body.message ?? "This server didn't answer. Try again."));
    setOpen(false);
    setDone(true);
    router.refresh();
  };
  return (
    <>
      {open ? (
        <form
          style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}
          onSubmit={(e) => {
            e.preventDefault();
            void save(new FormData(e.currentTarget).get("team"));
          }}
        >
          <Field id="m-team" name="team" type="select" label="Team" defaultValue={teamId ?? ""} error={error || undefined} autoFocus>
            <option value="">No team</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Field>
          <Button type="submit" loading={busy}>
            Save
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setOpen(false);
              setError("");
            }}
          >
            Cancel
          </Button>
        </form>
      ) : (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Change team
        </Button>
      )}
      {done && (
        <Toast tone="success" onClose={close}>
          Team changed
        </Toast>
      )}
    </>
  );
}
