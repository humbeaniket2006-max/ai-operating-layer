export type Level = "low" | "medium" | "high";

// Whole English words and phrases. They only ever set a rating; the task text is never run, stored or repeated.
const HIGH_RISK = [
  /\b(security|vulnerabilit(y|ies)|exploit|xss|csrf|sql injection|encrypt\w*|decrypt\w*|cryptograph\w*)\b/,
  /\b(auth|authentication|authorization|login|log-?in|sign-?in|oauth|sso|jwt|passwords?|credentials?|secrets?|permissions?|access control|mfa|2fa|firewalls?|impersonat\w*)\b/,
  /\b(restor\w*|roll(ing)? ?back|reset\w*)\b.*\b(prod|production|live|backups?|databases?|everyone\w*|all users)\b/,
  /\b(api|access|private|signing|session|user|refresh) (keys?|tokens?)\b/,
  /\b(payments?|billing|checkout|refunds?|payouts?|payroll|invoic\w*|stripe|razorpay|paypal|charges|subscriptions?)\b/,
  /\b(migrat\w*|backfill\w*)\b.*\b(data|databases?|db|tables?|schemas?|users?|customers?|postgres|mysql|services?)\b/,
  /\b(mov(e|es|ing)|copy(ing)?|transfer\w*|import\w*)\b.*\b(customers?|users?|production|prod) (data|records?|rows|accounts?|tables?)\b/,
  /\b(data|database|db|schema|cross-service) migrations?\b/,
  /\b(delet\w*|drop\w*|truncat\w*|purg\w*|wip(e|es|ing)|overwrit\w*)\b.*\b(prod|production|live|users?|customers?|databases?|tables?|backups?)\b/,
  /\b(delet\w*|drop\w*|truncat\w*|purg\w*|wip(e|es|ing)|remov\w*|eras\w*|clear(ing)?)\b.*\b(prod|production|live|servers?|accounts?|records?|rows|tables?|buckets?|volumes?)\b/,
  /\bforce[- ]push\w*\b|\brm -rf\b/,
  /\b(prod|production|live)\b.*\b(remov\w*|eras\w*|delet\w*|drop\w*|truncat\w*|purg\w*|wip(e|es|ing))\b/,
];
const MEDIUM_RISK = [/\b(prod|production|deploy\w*|releases?|databases?|db|schemas?|public api|infrastructure|terraform|kubernetes)\b/];

const HIGH_COMPLEXITY = [
  /\b(architect\w*|distributed|multi-tenant|microservices?|cross-service|from scratch|end-to-end|zero downtime|no downtime)\b/,
  /\b(race conditions?|deadlocks?|concurren\w*|memory leaks?|intermittent\w*|flaky|root cause|compiler|algorithms?)\b/,
  /\bacross (all|every|multiple|several|many|our|the) (\w+ )?(services|repos|repositories|packages|teams)\b/,
];
const LOW_COMPLEXITY = [
  /\b(typos?|spelling|grammar|wording|renam\w*|readme|changelog|docstrings?|bump\w*|lint\w*|format(ting)?|reformat)\b/,
  /\b(comments?|colou?rs?|padding|margin|label|tooltip|icon|one-line|one-liner|summari[sz]e|explain|translate)\b/,
];
const MEDIUM_COMPLEXITY = [
  /\b(add|build|create|implement|write|refactor\w*|rewrite|integrat\w*|convert\w*|debug\w*|fix\w*|optimi[sz]\w*|upgrade|migrat\w*|deploy\w*|review|rotate|port)\b/,
  /\b(tests?|endpoints?|components?|features?|scripts?|quer(y|ies)|bugs?|errors?|pages?|forms?)\b/,
];
const WIDE = [/\b(whole|entire|full) (codebase|repo|repository|project|monorepo)\b/, /\bmonorepo\b/, /\b(hundreds|thousands) of\b/, /\b[2-9]\d+ files\b/, /\b\d{3,} files\b/];
const SEVERAL = [/\b(across|several|multiple) \w+/];

/** A wording fix in docs stays low risk whatever the docs are about, unless the text also asks for something else. */
const WORDING_ONLY = /\b(typos?|spelling|grammar|wording)\b.*\b(readme|docs?|documentation|comments?|changelog)\b/;
const OTHER_WORK = /\b(add|build|implement|delet\w*|drop\w*|migrat\w*|rotat\w*|refactor\w*|rewrit\w*|deploy\w*|then|also)\b/;

const any = (list: RegExp[], text: string) => list.some((r) => r.test(text));

export interface Signals {
  /** undefined when nothing in the text matched. */
  complexity: Level | undefined;
  risk: Level;
  context_size: Level;
}

export function readSignals(task: string): Signals {
  const t = task.toLowerCase().replace(/\s+/g, " ");
  const context_size: Level = any(WIDE, t) ? "high" : any(SEVERAL, t) ? "medium" : "low";
  let complexity: Level | undefined;
  if (any(HIGH_COMPLEXITY, t)) complexity = "high";
  else if (any(LOW_COMPLEXITY, t)) complexity = context_size === "low" ? "low" : "medium";
  else if (any(MEDIUM_COMPLEXITY, t)) complexity = "medium";
  const wordingOnly = WORDING_ONLY.test(t) && !OTHER_WORK.test(t);
  const risk: Level = wordingOnly ? "low" : any(HIGH_RISK, t) ? "high" : any(MEDIUM_RISK, t) ? "medium" : "low";
  return { complexity, risk, context_size };
}

// Words that name no subject: "fix the bug", "make it better", "help me with my code".
const EMPTY = new Set(
  ("a an the it its this that these those my our me i we you some any thing things something stuff please can could would help do make get let need want " +
    "fix change update improve better good work working works task job code app project bug bugs issue issues problem problems error errors " +
    "to for in on of with and or is are be not up all everything refactor build add create write implement debug review").split(" "),
);

/** True when the text gives no subject to judge. */
export const isVague = (task: string): boolean =>
  !(task.toLowerCase().match(/[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}_-]*/gu) ?? []).some((w) => !EMPTY.has(w));
