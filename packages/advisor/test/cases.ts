import type { Effort } from "../src/catalog.js";

/** Task, lowest and highest acceptable model tier, lowest and highest acceptable effort. Balanced priority, no ratings, checked for each company. */
export type Case = [task: string, tier: [number, number], effort: [Effort, Effort]];

// Tiers: 1 small tasks, 2 everyday work, 3 hard or risky work (rules/models.json).
// Written before the scoring. Change an expectation only when the expectation itself is wrong.
export const CASES: Case[] = [
  // Small, low-risk work
  ["Fix a typo in the README", [1, 1], ["low", "low"]],
  ["Rename the variable usr to user in utils.ts", [1, 1], ["low", "low"]],
  ["Add a comment explaining the retry loop", [1, 1], ["low", "low"]],
  ["Bump the eslint version in package.json", [1, 1], ["low", "medium"]],
  ["Change the button color on the pricing page to green", [1, 1], ["low", "medium"]],
  ["Summarize what src/scan.ts does", [1, 2], ["low", "medium"]],
  ["Fix a spelling mistake in the payments README", [1, 1], ["low", "low"]],
  // Everyday work
  ["Add a date filter to the orders table component", [2, 2], ["medium", "medium"]],
  ["Write unit tests for the currency formatter", [2, 2], ["medium", "medium"]],
  ["Build a REST endpoint that returns a customer's shipments", [2, 2], ["medium", "medium"]],
  ["Write a script that converts these CSV files to JSON", [2, 2], ["low", "medium"]],
  ["Debug why the search box loses focus after each key press", [2, 2], ["medium", "high"]],
  ["Refactor the report page into smaller components", [2, 2], ["medium", "medium"]],
  ["Rename the Order type across the entire repo", [2, 2], ["low", "medium"]],
  ["Deploy the new docs build to staging", [2, 2], ["medium", "medium"]],
  // Hard work
  ["Find the root cause of an intermittent race condition in the job queue", [3, 3], ["high", "xhigh"]],
  ["Design the architecture for a multi-tenant event pipeline", [3, 3], ["high", "xhigh"]],
  ["Rewrite the parser from scratch to support streaming input", [3, 3], ["high", "xhigh"]],
  ["Track down a memory leak in the websocket server", [3, 3], ["high", "xhigh"]],
  ["Refactor error handling across all services in the monorepo", [3, 3], ["high", "xhigh"]],
  // High risk raises the bar, however small the edit
  ["Fix the rounding in the payment refund handler", [3, 3], ["high", "max"]],
  ["Add rate limiting to the login endpoint", [3, 3], ["high", "max"]],
  ["Write a script that deletes inactive users from production", [3, 3], ["high", "max"]],
  ["Migrate the customers table to a new schema", [3, 3], ["high", "max"]],
  ["Rotate the API keys used by the billing worker", [3, 3], ["high", "max"]],
  ["Review this pull request for SQL injection", [3, 3], ["high", "max"]],
  ["Plan and run a cross-service migration of user data with no downtime", [3, 3], ["xhigh", "max"]],
];

/** High-risk tasks the first version of the scoring missed. They were found by trying new wording, not written up front. */
export const MISSED: string[] = [
  "Remove all test accounts from prod",
  "Update the Stripe webhook to handle failed charges",
  "Store user tokens safely",
  "Move customer records from Mongo to Postgres",
  "Wipe the staging server",
  "Remove the old user table",
  "Force push the rewritten history to main",
  "Restore last night's backup over the live site",
  "Reset everyone's MFA",
  "Turn off the firewall on the web server",
  "Let admins impersonate other users",
];
