import { addDays, type ISODate } from "./dates";
import { parseAmount } from "./money";

/**
 * Natural quick-add: "chai 40", "uber 14.5 visa", "+500 stipend", "rent 1.2k chase yesterday".
 * Plain rules, no AI and no network: an amount, optional account word, optional date word,
 * and whatever is left is the payee. Categories come from the payee's history or a keyword table.
 */

export type QuickContext = {
  accounts: { id: string; name: string; currency: string; type: string; aliases: string[] }[];
  categories: { id: string; name: string; isIncome: boolean }[];
  payees: { name: string; defaultCategoryId: string | null }[];
  /** The account used last time (the default when nothing else decides). */
  defaultAccountId?: string | null;
  today: ISODate;
};

export type QuickEntry = {
  kind: "expense" | "income";
  /** Positive minor units in the chosen account's currency. */
  amount: bigint;
  accountId: string;
  currency: string;
  payee: string;
  categoryId: string | null;
  date: ISODate;
};

export type QuickResult = { ok: true; entry: QuickEntry } | { ok: false; error: string };

type Hint = { category: string; currency?: string; accountType?: string };
const hint = (category: string, currency?: string, accountType?: string): Hint => ({
  category,
  currency,
  accountType,
});

/** Lower-case word → default category (by name) and, for India-only words, a currency hint. */
const KEYWORDS: Record<string, Hint> = {
  chai: hint("Coffee & snacks", "INR", "cash"),
  samosa: hint("Coffee & snacks", "INR", "cash"),
  tea: hint("Coffee & snacks"),
  coffee: hint("Coffee & snacks"),
  snack: hint("Coffee & snacks"),
  snacks: hint("Coffee & snacks"),
  starbucks: hint("Coffee & snacks"),
  dunkin: hint("Coffee & snacks"),
  boba: hint("Coffee & snacks"),
  uber: hint("Rideshare"),
  lyft: hint("Rideshare"),
  ola: hint("Rideshare", "INR"),
  rapido: hint("Rideshare", "INR"),
  auto: hint("Rideshare", "INR", "cash"),
  groceries: hint("Groceries"),
  grocery: hint("Groceries"),
  safeway: hint("Groceries"),
  giant: hint("Groceries"),
  aldi: hint("Groceries"),
  costco: hint("Groceries"),
  walmart: hint("Groceries"),
  wegmans: hint("Groceries"),
  patel: hint("Groceries"),
  bigbasket: hint("Groceries", "INR"),
  blinkit: hint("Groceries", "INR"),
  zepto: hint("Groceries", "INR"),
  lunch: hint("Eating out"),
  dinner: hint("Eating out"),
  breakfast: hint("Eating out"),
  restaurant: hint("Eating out"),
  pizza: hint("Eating out"),
  chipotle: hint("Eating out"),
  biryani: hint("Eating out"),
  doordash: hint("Eating out"),
  ubereats: hint("Eating out"),
  swiggy: hint("Eating out", "INR"),
  zomato: hint("Eating out", "INR"),
  rent: hint("Rent"),
  bge: hint("Utilities (BGE)"),
  electricity: hint("Utilities (BGE)"),
  internet: hint("Internet"),
  wifi: hint("Internet"),
  xfinity: hint("Internet"),
  bus: hint("MTA / transit"),
  metro: hint("MTA / transit"),
  mta: hint("MTA / transit"),
  charmpass: hint("MTA / transit"),
  flight: hint("Flights"),
  flights: hint("Flights"),
  books: hint("Books & supplies"),
  textbook: hint("Books & supplies"),
  tuition: hint("Tuition"),
  pharmacy: hint("Pharmacy"),
  cvs: hint("Pharmacy"),
  walgreens: hint("Pharmacy"),
  medicine: hint("Pharmacy"),
  doctor: hint("Doctor / dental / vision"),
  dentist: hint("Doctor / dental / vision"),
  phone: hint("Phone plan"),
  mint: hint("Phone plan"),
  airtel: hint("Indian phone", "INR"),
  jio: hint("Indian phone", "INR"),
  haircut: hint("Haircuts"),
  netflix: hint("Subscriptions"),
  spotify: hint("Subscriptions"),
  hotstar: hint("Indian subscriptions", "INR"),
  movie: hint("Entertainment"),
  movies: hint("Entertainment"),
  salary: hint("On-campus job"),
  paycheck: hint("On-campus job"),
  payroll: hint("On-campus job"),
  stipend: hint("On-campus job"),
  refund: hint("Refunds"),
  scholarship: hint("Scholarship"),
};

const CURRENCY_WORDS: Record<string, string> = {
  "₹": "INR",
  rs: "INR",
  "rs.": "INR",
  inr: "INR",
  rupees: "INR",
  rupee: "INR",
  $: "USD",
  usd: "USD",
  dollars: "USD",
  dollar: "USD",
  bucks: "USD",
};

const AMOUNT = /^([+-])?(₹|\$|rs\.?|inr|usd)?(\d[\d,]*(?:\.\d+)?|\.\d+)(k)?(₹|\$|rs|inr|usd)?$/i;

const titleCase = (s: string) =>
  s
    .split(" ")
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");

export function parseQuick(text: string, ctx: QuickContext): QuickResult {
  if (ctx.accounts.length === 0) return { ok: false, error: "Add an account first." };
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { ok: false, error: "Type something like “chai 40”." };

  let amountText: string | null = null;
  let thousands = false;
  let income = false;
  let currencyHint: string | undefined;
  let date = ctx.today;
  let account: QuickContext["accounts"][number] | undefined;
  const words: string[] = [];

  const aliasOwner = (word: string) => {
    const byAlias = ctx.accounts.filter((a) => a.aliases.includes(word));
    if (byAlias.length === 1) return byAlias[0];
    if (word.length < 3) return undefined;
    const byName = ctx.accounts.filter((a) =>
      a.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .includes(word),
    );
    return byName.length === 1 ? byName[0] : undefined;
  };

  for (const raw of tokens) {
    const lower = raw.toLowerCase();
    const m: RegExpExecArray | null = amountText === null ? AMOUNT.exec(lower) : null;
    if (m) {
      income = m[1] === "+";
      amountText = m[3].replace(/,/g, "");
      thousands = Boolean(m[4]);
      const symbol = m[2] ?? m[5];
      if (symbol) currencyHint = CURRENCY_WORDS[symbol] ?? currencyHint;
      continue;
    }
    if (lower in CURRENCY_WORDS) {
      currencyHint = CURRENCY_WORDS[lower];
      continue;
    }
    if (lower === "today") continue;
    if (lower === "yesterday" || lower === "yday") {
      date = addDays(ctx.today, -1);
      continue;
    }
    if (!account) {
      const owner = aliasOwner(lower);
      if (owner) {
        account = owner;
        continue;
      }
    }
    words.push(raw);
  }

  if (amountText === null) return { ok: false, error: "Add an amount, e.g. “chai 40”." };

  const description = words.join(" ").trim();
  const lowerWords = description.toLowerCase().split(/\s+/).filter(Boolean);
  const keyword = lowerWords.map((w) => KEYWORDS[w]).find(Boolean);
  const categoryByName = (name: string) =>
    ctx.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());

  // Payee: reuse the saved spelling when it has been used before.
  const known =
    ctx.payees.find((p) => p.name.toLowerCase() === description.toLowerCase()) ??
    (description.length >= 3
      ? ctx.payees.find((p) => p.name.toLowerCase().startsWith(description.toLowerCase()))
      : undefined);
  const payee = known?.name ?? titleCase(description);

  // Category: the payee's usual one → keyword table → a word that is itself a category name.
  let category =
    (known?.defaultCategoryId
      ? ctx.categories.find((c) => c.id === known.defaultCategoryId)
      : undefined) ?? (keyword ? categoryByName(keyword.category) : undefined);
  if (!category) {
    category = ctx.categories.find((c) => {
      const name = c.name.toLowerCase();
      return lowerWords.some(
        (w) => w.length >= 3 && (name === w || name.split(/[^a-z]+/)[0] === w),
      );
    });
  }
  if (category?.isIncome) income = true;

  // Account: explicit word → currency hint (symbol, code or India-only keyword) → last used → first.
  if (!account) {
    const wanted = currencyHint ?? keyword?.currency;
    const fallback = ctx.accounts.find((a) => a.id === ctx.defaultAccountId) ?? ctx.accounts[0];
    const inCurrency = wanted ? ctx.accounts.filter((a) => a.currency === wanted) : [];
    account =
      inCurrency.length === 0
        ? fallback
        : ((!currencyHint && keyword?.accountType
            ? inCurrency.find((a) => a.type === keyword.accountType)
            : undefined) ??
          inCurrency.find((a) => a.id === fallback.id) ??
          inCurrency[0]);
  }

  let amount = parseAmount(amountText, account.currency);
  if (amount !== null && thousands) amount *= 1000n;
  if (amount === null || amount <= 0n)
    return { ok: false, error: "That amount doesn't look right." };

  return {
    ok: true,
    entry: {
      kind: income ? "income" : "expense",
      amount,
      accountId: account.id,
      currency: account.currency,
      payee,
      categoryId: category?.id ?? null,
      date,
    },
  };
}
