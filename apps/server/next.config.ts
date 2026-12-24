import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // Monorepo: trace files from the repo root so the standalone build is self-contained.
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  poweredByHeader: false,
  // The few images are small and already sized. Off, so nobody can make the server resize and cache them.
  images: { unoptimized: true },
  // Next.js keeps each request body in memory for proxy.ts before any sign-in or token check, 10 MB by
  // default. Above MAX_REPORT_BYTES, so the upload route still sees that a report is too large.
  experimental: { proxyClientMaxBodySize: "512kb" },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "content-security-policy", value: "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" },
        { key: "x-frame-options", value: "DENY" },
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "same-origin" },
      ],
    },
    // Browsers apply form-action to the redirect after a form too: Connect ends at Claude. The later rule wins.
    { source: "/oauth/authorize", headers: [{ key: "content-security-policy", value: "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self' https://claude.ai" }] },
  ],
  // `import css from "./x.css?raw"` returns the text; used to inline styles in the configuration error page.
  turbopack: { rules: { "*.css": { condition: { query: "?raw" }, type: "text" } } },
};

export default config;
