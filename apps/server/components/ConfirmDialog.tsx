"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * design/components.md › ConfirmDialog: destructive confirm. Native modal <dialog> traps focus and
 * makes the rest of the page inert; Esc fires "cancel", which closes. Danger button on the right.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h3 id={titleId} style={{ margin: 0, fontWeight: 500, fontSize: 18 }}>
        {title}
      </h3>
      <p style={{ margin: "10px 0 0", color: "var(--text-2)" }}>{children}</p>
      <div style={{ marginTop: 20, display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button className="btn secondary" type="button" onClick={onCancel} autoFocus>
          Cancel
        </button>
        <button className={busy ? "btn danger loading" : "btn danger"} type="button" onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
