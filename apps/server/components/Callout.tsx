"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

/**
 * design/components.md › Callout: warn, ok, danger. role="status" for warn/ok, role="alert" for danger.
 * With retryEvery (seconds) it is the global banner: "Retry now" plus an automatic refresh, so it clears
 * itself once the problem is gone (ORG-DB-503).
 */
export function Callout({
  tone,
  title,
  code,
  action,
  retryEvery,
  children,
}: {
  tone: "warn" | "ok" | "danger";
  title?: ReactNode;
  code?: string;
  action?: ReactNode;
  retryEvery?: number;
  children?: ReactNode;
}) {
  const router = useRouter();
  useEffect(() => {
    if (!retryEvery) return;
    const t = setInterval(() => router.refresh(), retryEvery * 1000);
    return () => clearInterval(t);
  }, [retryEvery, router]);
  const role = tone === "danger" ? "alert" : "status";
  const act =
    action ??
    (retryEvery ? (
      <button className="btn secondary sm" type="button" onClick={() => router.refresh()}>
        Retry now
      </button>
    ) : undefined);
  if (title === undefined && code === undefined && act === undefined) {
    return (
      <div className={`callout ${tone}`} role={role}>
        {children}
      </div>
    );
  }
  return (
    <div className={`callout ${tone}`} role={role} style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: act ? "center" : "flex-start" }}>
      {title !== undefined && <strong>{title}</strong>}
      <span style={{ flex: 1, minWidth: 240 }}>
        {children}
        {code && (
          <>
            {" "}
            <span className="mono">{code}</span>
          </>
        )}
      </span>
      {act}
    </div>
  );
}
