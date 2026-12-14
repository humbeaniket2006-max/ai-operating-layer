import { defineConfig } from "vitest/config";

// Process CSS so `import x from "./file.css?raw"` returns the file text, as the Next.js build does.
export default defineConfig({ test: { css: true } });
