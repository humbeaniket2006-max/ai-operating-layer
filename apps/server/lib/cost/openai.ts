import { z } from "zod";
import { getJson, pages, toBuckets, toSources, type CostData } from "./http";

// Costs:    https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs
// Projects: https://developers.openai.com/api/reference/resources/organization/subresources/projects/methods/list
// Errors:   https://developers.openai.com/api/docs/guides/error-codes
// (read 2026-12-15)
const API = "https://api.openai.com/v1/organization/";
const DAYS_PER_PAGE = "180"; // the most the endpoint allows

// amount.value is a number in the currency's main unit (dollars), so it is multiplied by 100.
const costs = z.object({
  data: z.array(
    z.object({
      start_time: z.number().int(),
      results: z.array(z.object({ amount: z.object({ value: z.number(), currency: z.string().toLowerCase().pipe(z.literal("usd")) }), project_id: z.string().nullable() })),
    }),
  ),
  has_more: z.boolean(),
  next_page: z.string().nullable(),
});
const projects = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string().nullish(), archived_at: z.number().nullish() })),
  has_more: z.boolean(),
  last_id: z.string().nullish(),
});

const NONE = { id: "none", label: "No project" };

/** Daily cost per project for whole UTC days in [from, to). */
export async function fetchOpenAI(key: string, from: Date, to: Date, signal: AbortSignal): Promise<CostData> {
  const opts = { headers: { authorization: `Bearer ${key}` }, adminKey: key.startsWith("sk-admin-"), signal };
  const seconds = (d: Date) => String(d.getTime() / 1000);
  const days = await pages(async (page) => {
    const url = new URL("costs", API);
    url.search = new URLSearchParams({ start_time: seconds(from), end_time: seconds(to), bucket_width: "1d", group_by: "project_id", limit: DAYS_PER_PAGE, ...(page && { page }) }).toString();
    const r = await getJson(url, opts, costs);
    return { items: r.data, next: r.has_more ? r.next_page : null };
  });
  const listed = await pages(async (after) => {
    const url = new URL("projects", API);
    url.search = new URLSearchParams({ limit: "100", include_archived: "true", ...(after && { after }) }).toString();
    const r = await getJson(url, opts, projects);
    return { items: r.data, next: r.has_more ? (r.last_id ?? null) : null };
  });
  const buckets = toBuckets(days.flatMap((d) => d.results.map((r) => ({ sourceId: r.project_id || NONE.id, day: new Date(d.start_time * 1000).toISOString().slice(0, 10), cents: r.amount.value * 100 }))));
  return { buckets, sources: toSources(listed.map((p) => ({ id: p.id, name: p.name ?? "", archived: Boolean(p.archived_at) })), buckets, NONE) };
}
