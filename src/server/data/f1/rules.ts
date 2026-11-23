import "server-only";
import { getDb, schema, type DbOrTx } from "@/db";
import { isISODate, type ISODate } from "@/lib/dates";
import {
  DEFAULT_RULES,
  DEFAULTS_VERIFIED,
  isRuleKey,
  parsePercentToBps,
  resolveRules,
  RULE_INFO,
  RULE_KEYS,
  RULE_SCHEMAS,
  staleRules,
  type RuleEntry,
  type RuleKey,
  type Rules,
} from "@/lib/f1/rules";
import { parseAmount } from "@/lib/money";
import { UserError } from "../../action";
import { audit } from "../../auth/audit";

const rc = schema.rulesConfig;

/** Inserts the default rules that aren't stored yet. Never overwrites an edited rule. */
export async function seedRulesConfig(tx?: DbOrTx) {
  const db = tx ?? (await getDb());
  await db
    .insert(rc)
    .values(
      RULE_KEYS.map((key) => ({
        key,
        value: DEFAULT_RULES[key],
        sourceNote: RULE_INFO[key].sourceNote,
        lastVerified: DEFAULTS_VERIFIED,
      })),
    )
    .onConflictDoNothing();
}

/** Every rule with its source note and verified date; invalid or missing rows use the defaults. */
export async function loadRuleEntries(): Promise<{ rules: Rules; entries: RuleEntry[] }> {
  const db = await getDb();
  return resolveRules(await db.select().from(rc));
}

/** The typed, validated rules. */
export async function getRules(): Promise<Rules> {
  return (await loadRuleEntries()).rules;
}

export async function staleRuleTitles(today: ISODate): Promise<string[]> {
  const { entries } = await loadRuleEntries();
  return staleRules(entries, today).map((e) => RULE_INFO[e.key].title);
}

export type RuleForm = {
  /** One typed string per field of the rule (amounts as "34,335", percentages as "2"). */
  values: Record<string, string>;
  sourceNote: string;
  /** Tick "I checked this today" to move the verified date. */
  markVerified: boolean;
};

function parseField(kind: "usd" | "inr" | "percent" | "count", raw: string, label: string): number {
  const text = (raw ?? "").trim();
  let value: bigint | number | null;
  if (kind === "usd") value = parseAmount(text, "USD");
  else if (kind === "inr") value = parseAmount(text, "INR");
  else if (kind === "percent") value = parsePercentToBps(text);
  else value = /^\d{1,6}$/.test(text) ? Number(text) : null;
  if (value === null || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new UserError(`“${label}” doesn't look right.`);
  }
  return Number(value);
}

export async function saveRule(key: string, form: RuleForm, today: ISODate) {
  if (!isRuleKey(key)) throw new UserError("Unknown rule.");
  if (!isISODate(today)) throw new UserError("Pick a valid date.");
  const info = RULE_INFO[key];
  const candidate = Object.fromEntries(
    info.fields.map((f) => [f.name, parseField(f.kind, form.values[f.name] ?? "", f.label)]),
  );
  const parsed = RULE_SCHEMAS[key].safeParse(candidate);
  if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
  const sourceNote = form.sourceNote.trim().slice(0, 500);
  const { entries } = await loadRuleEntries();
  const current = entries.find((e) => e.key === key)!;
  const lastVerified = form.markVerified ? today : current.lastVerified;
  const db = await getDb();
  await db
    .insert(rc)
    .values({ key, value: parsed.data, sourceNote, lastVerified })
    .onConflictDoUpdate({ target: rc.key, set: { value: parsed.data, sourceNote, lastVerified } });
  await audit("f1.rule.updated", { entity: "rules_config", entityId: key });
}

/** "I checked this against the source today" — moves the date, leaves the value alone. */
export async function markRuleVerified(key: string, today: ISODate) {
  if (!isRuleKey(key)) throw new UserError("Unknown rule.");
  const { entries } = await loadRuleEntries();
  const current = entries.find((e) => e.key === (key as RuleKey))!;
  const db = await getDb();
  await db
    .insert(rc)
    .values({ key, value: current.value, sourceNote: current.sourceNote, lastVerified: today })
    .onConflictDoUpdate({
      target: rc.key,
      set: { value: current.value, sourceNote: current.sourceNote, lastVerified: today },
    });
  await audit("f1.rule.verified", { entity: "rules_config", entityId: key });
}
