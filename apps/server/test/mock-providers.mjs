// Stands in for the Anthropic and OpenAI admin APIs. Serves test/fixtures/cost/*.json and refuses every
// other host, so no test reaches a real API. Tests call mockFetch(); the built server loads this file with
// NODE_OPTIONS=--import and takes the failing providers from ORGROOT_TEST_PROVIDER_STATUS.
import { readFileSync } from "node:fs";

const LAST_DAY = Date.parse("2026-12-14T00:00:00Z"); // the newest day in the fixtures, served as yesterday
const DAY = 86_400_000;

function fixture(name) {
  const shift = Math.floor(Date.now() / DAY) * DAY - DAY - LAST_DAY;
  return readFileSync(new URL(`fixtures/cost/${name}.json`, import.meta.url), "utf8")
    .replace(/"(starting_at|ending_at)": "([^"]+)"/g, (_, k, v) => `"${k}": "${new Date(Date.parse(v) + shift).toISOString()}"`)
    .replace(/"(start_time|end_time)": (\d+)/g, (_, k, v) => `"${k}": ${Number(v) + shift / 1000}`);
}

/** A fetch for fixtures. status: {anthropic?: {status, headers}, openai?: ...} makes a provider fail; {costs} serves that cost fixture instead. */
export function mockFetch(status = {}, calls = []) {
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const provider = { "api.anthropic.com": "anthropic", "api.openai.com": "openai" }[url.hostname];
    if (!provider) throw new Error(`unexpected request to ${url.hostname}`);
    calls.push({ provider, url, headers: Object.fromEntries(new Headers(init.headers)), redirect: init.redirect });
    const fail = status[provider];
    if (fail?.status) return new Response(fixture(`${provider}-error`), { status: fail.status, headers: fail.headers });
    const kind = { cost_report: "costs", costs: "costs", workspaces: "workspaces", projects: "projects" }[url.pathname.split("/").at(-1)];
    if (kind === "costs" && fail?.costs) return new Response(fixture(fail.costs));
    const second = ["page", "after", "after_id"].some((k) => url.searchParams.has(k));
    return new Response(fixture(`${provider}-${kind}-${second ? 2 : 1}`), { headers: { "content-type": "application/json" } });
  };
}

if (process.env.ORGROOT_TEST_PROVIDER_STATUS) globalThis.fetch = mockFetch(JSON.parse(process.env.ORGROOT_TEST_PROVIDER_STATUS));
