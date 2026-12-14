import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import { CodeBlock } from "../components/CodeBlock";
import { RootGlyph } from "../components/Sidebar";
import { startupProblems, type Problem } from "../lib/env";
import "../styles/globals.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Orgroot", robots: { index: false, follow: false } };

/** design/screens/config-error.html: replaces every page while a required startup check fails. Names only, never values. */
function ConfigError({ problems }: { problems: Problem[] }) {
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ width: "min(720px, 100%)" }}>
        <div className="brand" style={{ padding: 0 }}>
          <RootGlyph />
          orgroot
        </div>
        {/* 120px as drawn in config-error.html (design/README.md caps glass icons at 96px; the screen wins here). */}
        <Image className="glass" src="/images/glass-padlock.png" alt="" width={120} height={120} unoptimized style={{ display: "block", marginTop: 24 }} />
        <div className="eyebrow" style={{ marginTop: 8, color: "var(--danger)" }}>
          Server not ready · {problems[0]!.code}
        </div>
        <h1 className="title">
          This server can&apos;t start until its .env is fixed. <span className="soft">No data was read or changed.</span>
        </h1>
        <section className="card" style={{ marginTop: 28 }} aria-label="Problems found">
          <div className="card-h">
            {problems.length === 1 ? "1 problem found at startup" : `${problems.length} problems found at startup`}
          </div>
          <div className="tbl-wrap">
            <table className="tbl" style={{ minWidth: 560 }}>
              <thead>
                <tr>
                  <th>Variable</th>
                  <th>Problem</th>
                  <th>How to fix</th>
                </tr>
              </thead>
              <tbody>
                {problems.map((p) => (
                  <tr key={`${p.code}-${p.subject}`}>
                    <td className="mono">{p.subject}</td>
                    <td style={{ color: "var(--danger)" }}>
                      {p.problem} <span className="mono" style={{ fontSize: 11 }}>{p.code}</span>
                    </td>
                    <td>{p.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div style={{ marginTop: 14 }}>
          <CodeBlock lines={[{ comment: "# then restart" }, { cmd: "docker compose up -d" }]} />
        </div>
        <p style={{ marginTop: 18, fontSize: 13, color: "var(--muted)" }}>
          This page is shown instead of the dashboard and lists variable names only. Values are never displayed. Full details are in the server log.
        </p>
      </div>
    </main>
  );
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const problems = await startupProblems();
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>{problems.length ? <ConfigError problems={problems} /> : children}</body>
    </html>
  );
}
