// `import x from "./file.css?raw"` gives the file's text (next.config.ts turbopack rule; Vite does it natively in tests).
declare module "*.css?raw" {
  const text: string;
  export default text;
}
