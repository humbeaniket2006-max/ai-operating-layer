// Runs once when the server starts: required checks (env, database, ltree, migrations), then the timer for
// the cost sync and scan retention. X-Forwarded-For is replaced unless ORGROOT_TRUST_PROXY is set. On failure the server keeps running and serves only the configuration
// error page; details go to the log.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { describeProblems, startupProblems } = await import("./lib/env");
  const problems = await startupProblems();
  if (problems.length) return console.error(describeProblems(problems));
  const { env } = await import("./lib/env");
  if (!env().ORGROOT_TRUST_PROXY) (await import("./lib/client-address")).ignoreForwardedFor();
  const { startJobs } = await import("./lib/jobs");
  void startJobs(); // not awaited: the first sync must not delay the server
}
