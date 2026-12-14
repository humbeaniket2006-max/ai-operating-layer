// Runs once when the server starts: required checks (env, database, ltree, migrations).
// On failure the server keeps running and serves only the configuration error page; details go to the log.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { describeProblems, startupProblems } = await import("./lib/env");
  const problems = await startupProblems();
  if (problems.length) console.error(describeProblems(problems));
}
