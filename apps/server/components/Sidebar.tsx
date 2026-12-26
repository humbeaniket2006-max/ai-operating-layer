"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/machines", label: "Machines" },
  { href: "/servers", label: "Servers" },
  { href: "/findings", label: "Findings", count: true },
  { href: "/cost", label: "AI cost" },
  { href: "/brain", label: "Brain" },
  { href: "/people", label: "People" },
  { href: "/settings", label: "Settings" },
] as const;

/** The orgroot glyph from design/brand (stroke follows the text colour). */
export function RootGlyph() {
  return (
    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="13" cy="5" r="3" fill="currentColor" />
      <path d="M13 8v6M13 14c-4 0-7 3-8 8M13 14c4 0 7 3 8 8M13 14v8" />
    </svg>
  );
}

export interface SystemStatus {
  /** Integrations that need attention, each linking to its affected page. Empty means all working. */
  attention: readonly { href: string }[];
}

const isCurrent = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** design/components.md › Sidebar: nav items with current page and count badge; footer system status. */
export function Sidebar({ host, version, openCritical, status }: { host: string; version: string; openCritical?: number; status: SystemStatus }) {
  const path = usePathname() ?? "";
  const n = status.attention.length;
  return (
    <aside className="side">
      <Link className="brand" href="/">
        <RootGlyph />
        orgroot
      </Link>
      <div className="instance">
        <span>Self-hosted instance</span>
        <span className="mono" style={{ color: "var(--text)" }}>
          {host}
        </span>
      </div>
      <nav className="nav" aria-label="App">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} aria-current={isCurrent(path, item.href) ? "page" : undefined}>
            {item.label}
            {"count" in item && openCritical ? (
              <span className="count" aria-label={`${openCritical} open critical`}>
                {openCritical}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      <div className="side-foot">
        {n === 0 ? (
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
            <span className="dot" aria-hidden="true" />
            All systems working
          </span>
        ) : (
          <Link href={status.attention[0]!.href} style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none", fontSize: 12.5 }}>
            <span className="dot wait" aria-hidden="true" />
            {n === 1 ? "1 integration needs attention" : `${n} integrations need attention`}
          </Link>
        )}
        <div style={{ marginTop: 10 }}>v{version} · configuration comes from your .env</div>
        <form method="post" action="/api/session" style={{ marginTop: 10 }}>
          <input type="hidden" name="intent" value="logout" />
          <button className="linklike" type="submit">
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}
