import { defineConfig } from "vitest/config";

// Process CSS so `import x from "./file.css?raw"` returns the file text, as the Next.js build does.
// Creating and dropping test databases takes seconds on slow disks, such as CI runners.
export default defineConfig({ test: { css: true, testTimeout: 30_000, hookTimeout: 30_000 } });
