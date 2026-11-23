import { parseAmount } from "./money";

export type RuleCondition = {
  field: "payee" | "notes" | "amount" | "account";
  op: "contains" | "equals" | "starts_with" | "gt" | "lt";
  value: string;
};
export type RuleActions = { categoryId?: string; payee?: string; tag?: string };
export type Rule = {
  id: string;
  priority: number;
  match: RuleCondition[];
  actions: RuleActions;
  enabled: boolean;
};

/** What a rule looks at. `amount` is the absolute value in minor units. */
export type RuleSubject = { payee: string; notes: string; account: string; amount: bigint };

export function conditionMatches(c: RuleCondition, s: RuleSubject): boolean {
  if (c.field === "amount") {
    const wanted = parseAmount(c.value, "USD");
    if (wanted === null) return false;
    if (c.op === "gt") return s.amount > wanted;
    if (c.op === "lt") return s.amount < wanted;
    return c.op === "equals" && s.amount === wanted;
  }
  const haystack = s[c.field].toLowerCase();
  const needle = c.value.trim().toLowerCase();
  if (needle === "") return false;
  if (c.op === "contains") return haystack.includes(needle);
  if (c.op === "starts_with") return haystack.startsWith(needle);
  return c.op === "equals" && haystack === needle;
}

/** A rule matches when it is enabled, has at least one condition, and ALL conditions hold. */
export const ruleMatches = (rule: Rule, s: RuleSubject) =>
  rule.enabled && rule.match.length > 0 && rule.match.every((c) => conditionMatches(c, s));

/**
 * Runs rules in priority order (lowest number first). The first matching rule to set a given
 * field wins; later rules can still fill fields that are not set yet.
 */
export function applyRules(
  rules: Rule[],
  subject: RuleSubject,
): RuleActions & { matched: string[] } {
  const result: RuleActions & { matched: string[] } = { matched: [] };
  for (const rule of [...rules].sort(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id),
  )) {
    if (!ruleMatches(rule, subject)) continue;
    let used = false;
    for (const key of ["categoryId", "payee", "tag"] as const) {
      if (rule.actions[key] && result[key] === undefined) {
        result[key] = rule.actions[key];
        used = true;
      }
    }
    if (used) result.matched.push(rule.id);
  }
  return result;
}

export function describeCondition(c: RuleCondition): string {
  const field = { payee: "Payee", notes: "Note", amount: "Amount", account: "Account" }[c.field];
  const op = {
    contains: "contains",
    equals: c.field === "amount" ? "is exactly" : "is",
    starts_with: "starts with",
    gt: "is more than",
    lt: "is less than",
  }[c.op];
  return `${field} ${op} ${c.field === "amount" ? c.value : `“${c.value}”`}`;
}
