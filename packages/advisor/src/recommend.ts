import { type Catalog, type Client, type Effort, EFFORTS, type Model, type Provider } from "./catalog.js";
import { isVague, type Level, readSignals } from "./signals.js";

export type Priority = "cost" | "balanced" | "quality";

export interface Input {
  task: string;
  client?: Client | undefined;
  /** The company whose models the user is on. Answers never leave it. */
  provider?: Provider | undefined;
  available_models?: string[] | undefined;
  priority?: Priority | undefined;
  complexity?: Level | undefined;
  risk?: Level | undefined;
  context_size?: Level | undefined;
}

export interface Recommendation {
  status: "recommendation";
  model: string;
  effort: Effort;
  reason: string;
  /** null when nothing cheaper is suitable. */
  cheaper_option: { model: string; effort: Effort; trade_off: string } | null;
  confidence: Level;
  how_to_switch?: string;
  catalog_date: string;
  warnings: string[];
}

export interface Question {
  status: "question";
  question: string;
  catalog_date: string;
  warnings: string[];
}

export const STALE_DAYS = 60;
const DAY = 86_400_000;

interface Bar { tier: number; effort: number }

/** What the work needs, before risk. effort is an index into EFFORTS. */
const BARS: Record<Priority, Record<Level, Bar>> = {
  cost: { low: { tier: 1, effort: 0 }, medium: { tier: 2, effort: 0 }, high: { tier: 3, effort: 1 } },
  balanced: { low: { tier: 1, effort: 0 }, medium: { tier: 2, effort: 1 }, high: { tier: 3, effort: 2 } },
  quality: { low: { tier: 2, effort: 1 }, medium: { tier: 3, effort: 2 }, high: { tier: 3, effort: 3 } },
};
/** The least any priority may choose for this risk. */
const FLOORS: Record<Level, Bar> = { low: { tier: 1, effort: 0 }, medium: { tier: 2, effort: 1 }, high: { tier: 3, effort: 2 } };

/** The least coding-benchmark score for each tier. Effort goes up until a model reaches it. */
const MIN_SCORES: Record<number, number> = { 1: 0, 2: 45, 3: 50 };

function barFor(priority: Priority, complexity: Level, risk: Level, context: Level): Bar {
  const work = BARS[priority][complexity], floor = FLOORS[risk];
  const bar = { tier: Math.max(work.tier, floor.tier, context === "high" ? 2 : 1), effort: Math.max(work.effort, floor.effort) };
  // Work that is both hard and high risk gets one more step of effort.
  if (complexity === "high" && risk === "high") bar.effort = Math.max(bar.effort, 3);
  return bar;
}

/** Relative cost of a request with about three input tokens per output token. */
function cost(m: Model, context: Level): number {
  const p = m.usd_per_million_tokens;
  const rate = context === "high" && p.long_context ? p.long_context : p;
  return rate.input * 3 + rate.output;
}

/** The wanted effort if the model has it, else the next one up, else its highest. */
function supported(m: Model, wanted: number): Effort {
  const levels = EFFORTS.filter((e) => m.efforts.includes(e));
  return levels.find((e) => EFFORTS.indexOf(e) >= wanted) ?? levels[levels.length - 1]!;
}

const result = (m: Model, e: Effort) => m.coding_benchmark?.results[e];

/** The first effort, from the wanted one up, with a score that reaches the tier's minimum. The wanted one if none is known to. */
function effortFor(m: Model, bar: Bar): Effort {
  const start = supported(m, bar.effort);
  const min = MIN_SCORES[bar.tier]!;
  if (!min) return start;
  return EFFORTS.find((e) => m.efforts.includes(e) && EFFORTS.indexOf(e) >= EFFORTS.indexOf(start) && (result(m, e)?.score ?? -1) >= min) ?? start;
}

const topScore = (m: Model) => Math.max(0, ...Object.values(m.coding_benchmark?.results ?? {}).map((r) => r.score));

/** For a model below the bar: the effort it scored best at, else one step above the wanted one. */
const bestEffort = (m: Model, bar: Bar): Effort =>
  EFFORTS.find((e) => m.efforts.includes(e) && topScore(m) > 0 && result(m, e)?.score === topScore(m)) ?? supported(m, bar.effort + 1);

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_]+/g, "-");
const names = (m: Model) => [m.id, m.name, ...m.aliases].map(norm);

function cheaper(model: Model, effort: Effort, pool: Model[], bar: Bar, risk: Level, context: Level): Recommendation["cheaper_option"] {
  // Never offer less than the high-risk floor.
  const floor = risk === "high" ? FLOORS.high : FLOORS.low;
  const smaller = pool
    .filter((m) => m.tier < model.tier && m.tier >= floor.tier && cost(m, context) < cost(model, context))
    .sort((a, b) => b.tier - a.tier || Number(!!a.last_resort) - Number(!!b.last_resort) || cost(a, context) - cost(b, context))[0];
  const lower = EFFORTS.filter((e) => model.efforts.includes(e) && EFFORTS.indexOf(e) < EFFORTS.indexOf(effort) && EFFORTS.indexOf(e) >= floor.effort).pop();
  const now = result(model, effort);
  const options = [
    ...(smaller ? [{ m: smaller, e: effortFor(smaller, { tier: smaller.tier, effort: bar.effort }), text: "A smaller model: more likely to miss edge cases or need a second attempt." }] : []),
    ...(lower ? [{ m: model, e: lower, text: "Less reasoning: fewer checks before it answers." }] : []),
  ]
    .map((o) => ({ ...o, r: result(o.m, o.e) }))
    // A cheaper token price can still cost more per task.
    .filter((o) => !(o.r?.usd_per_task && now?.usd_per_task && o.r.usd_per_task >= now.usd_per_task))
    // The best known score first; without scores, the smaller model.
    .sort((x, y) => (y.r?.score ?? 0) - (x.r?.score ?? 0));
  const best = options[0];
  if (!best) return null;
  const compared = best.r?.usd_per_task && now?.usd_per_task
    ? ` In coding tests it scored ${best.r.score} against ${now.score}, at about $${best.r.usd_per_task.toFixed(2)} a task instead of $${now.usd_per_task.toFixed(2)}.`
    : "";
  return { model: best.m.id, effort: best.e, trade_off: best.text + compared };
}

function howToSwitch(catalog: Catalog, client: Client | undefined, m: Model, effort: Effort): string | undefined {
  // Only for a model confirmed to be selectable in that client.
  if (!client || !m.clients.includes(client)) return undefined;
  const c = catalog.clients[client];
  return c.how_to_switch?.replaceAll("{id}", m.id).replaceAll("{name}", m.name).replaceAll("{effort}", effort).replaceAll("{label}", c.effort_labels?.[effort] ?? effort);
}

/** Pure: the same input, catalog and date always give the same answer. No network, no model call. */
export function recommend(input: Input, catalog: Catalog, today: Date): Recommendation | Question {
  // The oldest entry decides, so one refreshed model cannot hide a stale catalog.
  const catalog_date = [...catalog.models, ...Object.values(catalog.clients)].map((e) => e.verified_on).sort()[0]!;
  const warnings: string[] = [];
  const ask = (question: string): Question => ({ status: "question", question, catalog_date, warnings });
  if ((today.getTime() - Date.parse(catalog_date)) / DAY > STALE_DAYS)
    warnings.push(`The model catalog was last checked on ${catalog_date}, over ${STALE_DAYS} days ago. Models and prices may have changed.`);

  if (isVague(input.task)) return ask("What should change, and in which part of the project?");

  const text = readSignals(input.task);
  const complexity = input.complexity ?? text.complexity ?? "medium";
  const risk = input.risk ?? text.risk;
  const context = input.context_size ?? text.context_size;
  if (input.risk && input.risk !== "high" && text.risk === "high")
    warnings.push(`Risk was rated ${input.risk}, but the task mentions work that is usually high risk. Rate it high if that is right.`);

  if (!input.risk && text.risk === "low" && !text.complexity)
    warnings.push("The text gave few clues, so risk is a guess. If a mistake could do harm, rate risk high and ask again.");

  let pool = catalog.models.filter((m) => (!input.provider || m.vendor === input.provider) && (!input.client || m.clients.includes(input.client)));
  if (input.available_models) {
    const wanted = new Set(input.available_models.map(norm));
    pool = pool.filter((m) => names(m).some((n) => wanted.has(n)));
    // Counted, not repeated: the list is caller text.
    const unknown = [...wanted].filter((w) => !catalog.models.some((m) => names(m).includes(w))).length;
    if (unknown) warnings.push(`${unknown} of the available models ${unknown === 1 ? "is" : "are"} not in the catalog and ${unknown === 1 ? "was" : "were"} skipped.`);
  }
  if (!pool.length) return ask("None of those models are in the catalog for the app you are using. Which models can you choose there?");
  // Never compare across companies: a user on Claude gets Claude models only.
  if (new Set(pool.map((m) => m.vendor)).size > 1) return ask("Which models are you using: Claude, GPT, Gemini, DeepSeek, Grok or Mistral?");

  const priority = input.priority ?? "balanced";
  const bar = barFor(priority, complexity, risk, context);
  const clears = pool.filter((m) => m.tier >= bar.tier)
    .sort((a, b) => Number(!!a.last_resort) - Number(!!b.last_resort) || a.tier - b.tier || cost(a, context) - cost(b, context));
  const best = clears[0];
  const model = best ?? [...pool].sort((a, b) => b.tier - a.tier || Number(!!a.last_resort) - Number(!!b.last_resort) || topScore(b) - topScore(a))[0]!;
  const effort = best ? effortFor(model, bar) : bestEffort(model, bar);
  if (!best) warnings.push("None of the available models scored high enough in coding tests for this level of work. This is the strongest one. Review its work closely, or use a stronger model from another company.");

  const measured = result(model, effort);

  const rated = Number(input.complexity !== undefined) + Number(input.risk !== undefined);
  const confidence: Level = !best || (rated < 2 && !input.complexity && !text.complexity) ? "low" : rated === 2 ? "high" : "medium";
  const how = howToSwitch(catalog, input.client, model, effort);
  return {
    status: "recommendation",
    model: model.id,
    effort,
    reason:
      `Rated ${complexity} complexity, ${risk} risk and ${context} context size${rated ? "" : " from the words in the task"}. ` +
      (best ? `${model.name} is the smallest available model for this level of work${risk === "high" ? ", which high risk raises" : ""}.` : `${model.name} is the strongest option available.`) +
      (measured ? ` It scored ${measured.score} out of 100 in coding tests at this effort${measured.usd_per_task ? `, at about $${measured.usd_per_task.toFixed(2)} a task` : ""}.` : ""),
    cheaper_option: cheaper(model, effort, pool, bar, risk, context),
    confidence,
    ...(how ? { how_to_switch: how } : {}),
    catalog_date,
    warnings,
  };
}

/** One readable line. */
export function toLine(r: Recommendation | Question): string {
  const notes = r.warnings.map((w) => ` Note: ${w}`).join("");
  if (r.status === "question") return r.question + notes;
  const c = r.cheaper_option;
  return `Use ${r.model} at ${r.effort} effort (${r.confidence} confidence). ${r.reason} ` +
    (c ? `Cheaper: ${c.model} at ${c.effort}. ${c.trade_off}` : "No cheaper option is suitable.") +
    (r.how_to_switch ? ` To switch: ${r.how_to_switch}` : "") + notes;
}
