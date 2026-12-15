import type { Problem } from "../lib/env";
import globals from "../styles/globals.css?raw";
import tokens from "../styles/tokens.css?raw";

// proxy.ts answers every page with this document (status 503) while a startup check fails. Next.js does
// not allow react-dom/server in the proxy bundle, so this is a string template: markup follows
// design/screens/config-error.html, and every dynamic value goes through esc().
// The document carries its own CSS (tokens.css and globals.css inlined; the @import is dropped because
// tokens.css comes first). The app's next/font variables do not exist here, so they are defined from
// public/fonts (copies of the geist package's files, since its /_next paths are hashed at build time).
const FONTS = `@font-face { font-family: "Geist"; src: url("/fonts/Geist-Variable.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
@font-face { font-family: "Geist Mono"; src: url("/fonts/GeistMono-Variable.woff2") format("woff2"); font-weight: 100 900; font-display: swap; }
:root { --font-geist-sans: "Geist"; --font-geist-mono: "Geist Mono"; }`;
const CSS = `${FONTS}\n${tokens}\n${globals.replace(/^@import "\.\/tokens\.css";\s*$/m, "")}`;

/** Escape text for HTML element and attribute content. */
export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const GLYPH =
  '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="13" cy="5" r="3" fill="currentColor"></circle><path d="M13 8v6M13 14c-4 0-7 3-8 8M13 14c4 0 7 3 8 8M13 14v8"></path></svg>';

/** The configuration error document. Lists variable names, problems and fixes; never a value. */
export function configErrorHtml(problems: readonly Problem[]): string {
  const rows = problems
    .map((p) => `<tr><td class="mono">${esc(p.subject)}</td><td style="color:var(--danger)">${esc(p.problem)} <span class="mono" style="font-size:11px">${esc(p.code)}</span></td><td>${esc(p.fix)}</td></tr>`)
    .join("");
  const count = problems.length === 1 ? "1 problem found at startup" : `${problems.length} problems found at startup`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Orgroot · Configuration error</title>
<link rel="icon" href="/icon.svg">
<style>${CSS}</style>
</head>
<body>
<main style="min-height:100vh;display:grid;place-items:center;padding:24px">
<div style="width:min(720px,100%)">
<div class="brand" style="padding:0">${GLYPH}orgroot</div>
<img class="glass" src="/images/glass-padlock.png" alt="" width="96" height="96" style="display:block;margin-top:24px">
<div class="eyebrow" style="margin-top:8px;color:var(--danger)">Server not ready · ${esc(problems[0]?.code ?? "")}</div>
<h1 class="title">This server can't start until its .env is fixed. <span class="soft">No data was read or changed.</span></h1>
<section class="card" style="margin-top:28px" aria-label="Problems found">
<div class="card-h">${count}</div>
<div class="tbl-wrap"><table class="tbl" style="min-width:560px"><thead><tr><th>Variable</th><th>Problem</th><th>How to fix</th></tr></thead><tbody>
${rows}
</tbody></table></div></section>
<div class="code" style="margin-top:14px"><div class="c"># then restart</div><div><span class="p">$</span> docker compose up -d</div></div>
<p style="margin-top:18px;font-size:13px;color:var(--muted)">This page is shown instead of the dashboard and lists variable names only. Values are never displayed. Full details are in the server log.</p>
</div></main>
</body>
</html>
`;
}
