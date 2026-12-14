import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // Monorepo: trace files from the repo root so the standalone build is self-contained.
  outputFileTracingRoot: fileURLToPath(new URL("../../", import.meta.url)),
  poweredByHeader: false,
  // `import css from "./x.css?raw"` returns the text; used to inline styles in the configuration error page.
  turbopack: { rules: { "*.css": { condition: { query: "?raw" }, type: "text" } } },
};

export default config;
