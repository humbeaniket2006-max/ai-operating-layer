"use client";

import { useEffect, type ReactNode } from "react";

export const TOAST_MS = 5000;

/** design/components.md › Toast: success (closes after 5 s), failure (stays until dismissed). Bottom right. */
export function Toast({ tone, code, children, onClose }: { tone: "success" | "failure"; code?: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    if (tone !== "success") return;
    const t = setTimeout(onClose, TOAST_MS);
    return () => clearTimeout(t);
  }, [tone, onClose]);
  return (
    <div className="toasts">
      {tone === "success" ? (
        <div className="toast" role="status">
          <span className="dot" aria-hidden="true" />
          {children}
        </div>
      ) : (
        <div className="toast failure" role="alert">
          {children}
          {code && (
            <span className="mono" style={{ fontSize: 11 }}>
              {code}
            </span>
          )}
          <button type="button" onClick={onClose} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
