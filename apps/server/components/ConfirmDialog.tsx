"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * design/components.md › ConfirmDialog: destructive confirm, danger button on the right.
 * A native modal <dialog> makes the rest of the page inert; Tab and Shift+Tab are also kept inside
 * explicitly (focus trapped), and Esc cancels.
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
        e.preventDefault(); // Esc: the browser's own close is replaced by onCancel
        onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
          return;
        }
        if (e.key !== "Tab") return;
        const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")];
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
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
