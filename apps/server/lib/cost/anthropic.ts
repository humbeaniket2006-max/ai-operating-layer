import { z } from "zod";
import { getJson, pages, toBuckets, toSources, type CostData } from "./http";

// Cost report:  https://platform.claude.com/docs/en/manage-claude/usage-cost-api
//               https://platform.claude.com/docs/en/api/beta/organization/cost_report/retrieve
// Workspaces:   https://platform.claude.com/docs/en/api/beta/organization/workspaces/list
// Errors:       https://platform.claude.com/docs/en/api/errors
// (read 2026-12-15)
const API = "https://api.anthropic.com/v1/organizations/";
const VERSION = "2026-10-21";
const DAYS_PER_PAGE = "31"; // the most the endpoint allows

// amount is a decimal string in cents: "123.45" is $1.23. A null workspace_id is the default workspace.
const report = z.object({
  data: z.array(
    z.object({
      starting_at: z.iso.datetime({ offset: true }),
      results: z.array(z.object({ amount: z.string().regex(/^-?\d+(?:\.\d+)?$/), currency: z.string(), workspace_id: z.string().nullable() })),
    }),
  ),
  has_more: z.boolean(),
  next_page: z.string().nullable(),
});
const workspaces = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string(), archived_at: z.string().nullish() })),
  has_more: z.boolean(),
  last_id: z.string().nullable(),
});

const DEFAULT = { id: "default", label: "Default workspace" };

/** Daily cost per workspace for whole UTC days in [from, to). */
export async function fetchAnthropic(key: string, from: Date, to: Date, signal: AbortSignal): Promise<CostData> {
  const opts = { headers: { "x-api-key": key, "anthropic-version": VERSION }, adminKey: key.startsWith("sk-ant-admin"), signal };
  const days = await pages(async (page) => {
    const url = new URL("cost_report", API);
    url.search = new URLSearchParams({ starting_at: from.toISOString(), ending_at: to.toISOString(), bucket_width: "1d", "group_by[]": "workspace_id", limit: DAYS_PER_PAGE, ...(page && { page }) }).toString();
    const r = await getJson(url, opts, report);
    return { items: r.data, next: r.has_more ? r.next_page : null };
  });
  const listed = await pages(async (after) => {
    const url = new URL("workspaces", API);
    url.search = new URLSearchParams({ limit: "1000", include_archived: "true", ...(after && { after_id: after }) }).toString();
    const r = await getJson(url, opts, workspaces);
    return { items: r.data, next: r.has_more ? r.last_id : null };
  });
  const buckets = toBuckets(days.flatMap((d) => d.results.map((r) => ({ sourceId: r.workspace_id ?? DEFAULT.id, day: d.starting_at.slice(0, 10), cents: Number(r.amount), currency: r.currency }))));
  return { buckets, sources: toSources(listed.map((w) => ({ id: w.id, name: w.name, archived: Boolean(w.archived_at) })), buckets, DEFAULT) };
}
