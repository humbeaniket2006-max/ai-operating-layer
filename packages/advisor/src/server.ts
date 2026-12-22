import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { CLIENTS, type Catalog, EFFORTS } from "./catalog.js";
import { recommend, toLine } from "./recommend.js";

// package.json sits one level above both src/ and dist/.
export const VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
export const MAX_TASK = 4000;

const level = z.enum(["low", "medium", "high"]);

export const InputSchema = z.object({
  task: z.string().trim().min(1).max(MAX_TASK).describe("What the user wants done, in their words."),
  client: z.enum(CLIENTS).optional().describe("The app you are running in. Limits the answer to models it offers."),
  available_models: z.array(z.string().max(100)).min(1).max(50).optional().describe("Model IDs or names the user can use. Nothing else is recommended."),
  priority: z.enum(["cost", "balanced", "quality"]).optional().describe("Default: balanced."),
  complexity: level.optional().describe("Your rating of how hard the task is. Overrides the estimate from the text."),
  risk: level.optional().describe("Your rating of the harm a mistake could do. Security, payments, data migration and production deletes are high."),
  context_size: level.optional().describe("How much code or text the task needs. high: over about 100,000 tokens."),
});

// One flat object, because clients expect an object schema. status says which fields are present.
const OutputSchema = z.object({
  status: z.enum(["recommendation", "question"]),
  question: z.string().optional(),
  model: z.string().optional(),
  effort: z.enum(EFFORTS).optional(),
  reason: z.string().optional(),
  cheaper_option: z.object({ model: z.string(), effort: z.enum(EFFORTS), trade_off: z.string() }).nullable().optional(),
  confidence: level.optional(),
  how_to_switch: z.string().optional(),
  catalog_date: z.string(),
  warnings: z.array(z.string()),
});

const DESCRIPTION =
  "Recommends which model and effort level to use for a task, with a reason and a cheaper option. Use it when the user asks which model to use, before the work starts. " +
  "It only recommends: it does not switch the model, run the task, call a model or send the task text anywhere. The user chooses. " +
  "Rate complexity, risk and context_size yourself whenever you can: without ratings it only matches English words in the task and can miss risky work. " +
  "If it returns a question, ask the user that question.";

export function createServer(catalog: Catalog, now: () => Date = () => new Date()): McpServer {
  const server = new McpServer({ name: "orgroot-advisor", version: VERSION });
  server.registerTool(
    "recommend_model",
    {
      title: "Recommend a model",
      description: DESCRIPTION,
      inputSchema: InputSchema,
      outputSchema: OutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      const result = recommend(input, catalog, now());
      return { content: [{ type: "text" as const, text: toLine(result) }], structuredContent: { ...result } };
    },
  );
  return server;
}
