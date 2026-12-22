import { readFileSync } from "node:fs";
import { z } from "zod";

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export const CLIENTS = ["claude-code", "claude-desktop", "codex", "cursor", "antigravity"] as const;
export const PROVIDERS = ["anthropic", "openai", "google", "deepseek", "xai", "mistral"] as const;
export type Provider = (typeof PROVIDERS)[number];
export type Effort = (typeof EFFORTS)[number];
export type Client = (typeof CLIENTS)[number];

const price = { input: z.number().positive(), output: z.number().positive() };
const source = { source_url: z.url({ protocol: /^https$/ }), verified_on: z.iso.date() };

const Model = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  vendor: z.enum(PROVIDERS),
  aliases: z.array(z.string()),
  tier: z.int().min(1).max(3),
  /** Why this model is used only when no other available model is strong enough. */
  last_resort: z.string().optional(),
  efforts: z.array(z.enum(EFFORTS)).min(1),
  usd_per_million_tokens: z.object({ ...price, long_context: z.object({ over_tokens: z.int(), ...price }).optional() }),
  coding_benchmark: z.object({
    source_url: source.source_url,
    results: z.partialRecord(z.enum(EFFORTS), z.object({ score: z.number().min(0).max(100), usd_per_task: z.number().positive().optional() })),
  }).optional(),
  clients: z.array(z.enum(CLIENTS)),
  effort_source_url: z.url({ protocol: /^https$/ }),
  ...source,
});

const ClientInfo = z.object({
  name: z.string(),
  mcp_names: z.array(z.string()),
  /** null when the steps could not be confirmed. */
  how_to_switch: z.string().nullable(),
  effort_labels: z.partialRecord(z.enum(EFFORTS), z.string()).optional(),
  ...source,
});

const Catalog = z.object({ clients: z.record(z.enum(CLIENTS), ClientInfo), models: z.array(Model).min(1) });

export type Model = z.infer<typeof Model>;
export type Catalog = z.infer<typeof Catalog>;

// Built: dist/rules/ (copied by `pnpm build`). Run from src/*.ts (tests): the repo's rules/, the source of truth.
const FILE = new URL(import.meta.url.endsWith(".ts") ? "../../../rules/models.json" : "./rules/models.json", import.meta.url);

export const parseCatalog = (data: unknown): Catalog => {
  const r = Catalog.safeParse(data);
  if (!r.success) throw new Error("rules/models.json is invalid");
  return r.data;
};

export const loadCatalog = (): Catalog => parseCatalog(JSON.parse(readFileSync(FILE, "utf8")));
