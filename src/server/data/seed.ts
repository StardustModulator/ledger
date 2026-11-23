import "server-only";
import { count } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { seedRulesConfig } from "./f1/rules";

type CategorySeed = string | { name: string; taxTag?: string; transferLike?: boolean };

/** Default categories for Baltimore student life. Fully editable in Settings. */
export const DEFAULT_CATEGORIES: { group: string; income?: boolean; items: CategorySeed[] }[] = [
  {
    group: "Housing",
    items: [
      "Rent",
      "Security deposit",
      "Renters insurance",
      "Utilities (BGE)",
      "Water",
      "Internet",
      "Furniture & setup",
    ],
  },
  { group: "Food", items: ["Groceries", "Eating out", "Coffee & snacks", "Campus dining"] },
  {
    group: "Transport",
    items: ["MTA / transit", "JHU shuttle", "Rideshare", "Bike / scooter", "Flights", "Car"],
  },
  {
    group: "Education",
    items: [
      "Tuition",
      "Non-resident fee",
      "Matriculation",
      "Books & supplies",
      "Software",
      "Lab / robotics parts",
      "Application & exam fees",
    ],
  },
  { group: "Health", items: ["Student health insurance", "Pharmacy", "Doctor / dental / vision"] },
  {
    group: "Personal",
    items: [
      "Phone plan",
      "Clothing",
      "Haircuts",
      "Toiletries",
      "Gifts",
      "Entertainment",
      "Subscriptions",
    ],
  },
  { group: "Visa & admin", items: ["SEVIS", "Visa fee", "Documents & notary", "Shipping"] },
  {
    group: "Money",
    items: [
      "Bank fees",
      "Forex & remittance fees",
      { name: "TCS (recoverable)", transferLike: true, taxTag: "in_tcs" },
      "Interest paid",
      "Sales tax",
    ],
  },
  { group: "India", items: ["Family", "Indian subscriptions", "Indian phone", "EMI"] },
  {
    group: "Income",
    income: true,
    items: [
      { name: "On-campus job", taxTag: "us_wages" },
      { name: "CPT / OPT wages", taxTag: "us_wages" },
      { name: "Family support", taxTag: "family_support" },
      { name: "Scholarship", taxTag: "scholarship" },
      { name: "Freelance", taxTag: "freelance" },
      { name: "Interest (US)", taxTag: "us_interest" },
      { name: "Interest (India)", taxTag: "in_interest" },
      { name: "Refunds", taxTag: "refund" },
      { name: "Prize money", taxTag: "prize" },
    ],
  },
];

export const DEFAULT_INSTITUTIONS: { name: string; country: "IN" | "US" }[] = [
  ...["HDFC Bank", "State Bank of India", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank"].map(
    (name) => ({ name, country: "IN" as const }),
  ),
  ...[
    "Chase",
    "Bank of America",
    "Capital One",
    "Discover",
    "Wells Fargo",
    "PNC",
    "M&T Bank",
    "Wise",
  ].map((name) => ({ name, country: "US" as const })),
];

/**
 * Inserts default institutions and categories if (and only if) none exist yet, plus any F-1
 * rule that isn't stored yet. Idempotent.
 */
export async function seedDefaults() {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [groups] = await tx.select({ n: count() }).from(schema.categoryGroup);
    if (groups.n === 0) {
      for (const [g, def] of DEFAULT_CATEGORIES.entries()) {
        const [group] = await tx
          .insert(schema.categoryGroup)
          .values({ name: def.group, sortOrder: g, isIncome: def.income ?? false })
          .returning({ id: schema.categoryGroup.id });
        await tx.insert(schema.category).values(
          def.items.map((item, i) => ({
            groupId: group.id,
            name: typeof item === "string" ? item : item.name,
            sortOrder: i,
            taxTag: typeof item === "string" ? null : (item.taxTag ?? null),
            isTransferLike: typeof item === "string" ? false : (item.transferLike ?? false),
          })),
        );
      }
    }
    const [institutions] = await tx.select({ n: count() }).from(schema.institution);
    if (institutions.n === 0) await tx.insert(schema.institution).values(DEFAULT_INSTITUTIONS);
    await seedRulesConfig(tx);
  });
}
