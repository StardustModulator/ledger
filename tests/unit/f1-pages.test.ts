import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getDb, schema } from "@/db";
import { saveCreditScore } from "@/server/data/f1/credit";
import { saveDoc, saveF1Profile } from "@/server/data/f1/documents";
import { saveFunding } from "@/server/data/f1/i20";
import { savePaystub } from "@/server/data/f1/paystubs";
import { saveRemittance } from "@/server/data/f1/remittances";
import { saveStay, setChecklistItem } from "@/server/data/f1/tax";
import { addTermFromDefaults } from "@/server/data/f1/tuition";
import { saveAuthorization, saveShift, saveTerm } from "@/server/data/f1/work";
import { setManualRate } from "@/server/data/fx";
import { createTransaction } from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh() {}, push() {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: () => null }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, ...rest }: { href: string; children: unknown }) =>
      React.createElement("a", { href, ...rest }, children as never),
  };
});
vi.mock("@/components/app/ledger-data", () => ({
  useLedgerData: () => ({ today: "2026-11-23", accounts: [], baseCurrency: "USD" }),
}));
vi.mock("@/server/auth/session", async (orig) => {
  const real = await orig<typeof import("@/server/auth/session")>();
  return {
    ...real,
    requireSession: async () => {
      const db = await getDb();
      const [user] = await db.select().from(schema.user);
      return { user, session: {} };
    },
  };
});

async function seed(full: boolean) {
  await freshLedger();
  await setManualRate("2026-04-01", "USD", "INR", "85");
  if (!full) return;
  const chase = await account({ name: "Chase", openingBalance: "2500" });
  const card = await account({
    name: "Discover",
    type: "credit_card",
    creditLimit: "500",
    statementDay: 25,
    dueDay: 20,
  });
  await createTransaction({ accountId: card, date: "2026-11-20", amount: -20000n, payee: "Giant" });
  await createTransaction({
    accountId: chase,
    date: "2026-10-16",
    amount: 60000n,
    payee: "JHU",
    categoryId: await categoryId("On-campus job"),
  });
  await saveRemittance(null, {
    date: "2026-06-10",
    remitterName: "Asha Rao",
    panLast4: "123F",
    purpose: "education",
    sourceOfFunds: "self",
    inrAmount: "12,00,000",
    usdAmount: "14,000",
    provider: "HDFC",
    feesInr: "500",
    gstInr: "90",
    tcsInr: "1000",
    midMarketRate: "",
  });
  await saveRemittance(null, {
    date: "2025-06-10",
    remitterName: "Asha Rao",
    panLast4: "123F",
    purpose: "other",
    sourceOfFunds: "self",
    inrAmount: "2,00,000",
    usdAmount: "2,300",
    provider: "",
  });
  await saveTerm(null, {
    name: "Fall 2026",
    start: "2026-08-24",
    end: "2026-12-18",
    kind: "in_session",
  });
  await saveAuthorization(null, {
    type: "CPT",
    employer: "Acme",
    start: "2026-11-01",
    end: "",
    notes: "n",
  });
  await saveShift(null, { date: "2026-11-23", employer: "Library", hours: "21", isOnCampus: true });
  await saveShift(null, { date: "2026-11-24", employer: "Acme", hours: "3.5", isOnCampus: false });
  await savePaystub(null, {
    payDate: "2026-11-13",
    employer: "JHU",
    gross: "600",
    ficaSs: "37.20",
    net: "562.80",
  });
  await addTermFromDefaults({
    term: "Fall 2026",
    dueDate: "2026-11-30",
    matriculation: true,
    healthInsurance: true,
  });
  await saveFunding(null, {
    i20IssueDate: "2026-05-01",
    estTotal: "78,000",
    sourceKind: "loan",
    sourceAmount: "50,000",
    documentDate: "2026-04-15",
    note: "x",
  });
  await saveDoc(null, {
    kind: "passport",
    numberLast4: "4321",
    issueDate: "",
    expiryDate: "2027-01-15",
    remindDaysBefore: "90",
  });
  await saveDoc(null, {
    kind: "travel_signature",
    numberLast4: "",
    issueDate: "2025-08-01",
    expiryDate: "",
    remindDaysBefore: "",
  });
  await saveF1Profile({
    programStart: "2026-08-24",
    programEnd: "2028-05-20",
    firstUsEntry: "2026-08-15",
  });
  await saveCreditScore(null, { date: "2026-10-01", score: "689", source: "" });
  await saveCreditScore(null, { date: "2026-11-01", score: "702", source: "Discover" });
  await saveStay(null, { dateIn: "2026-08-15", dateOut: "" });
  await setChecklistItem(2026, "w2", true);
  const db = await getDb();
  await db.update(schema.rulesConfig).set({ lastVerified: "2024-01-01" });
}

const pages = {
  hub: () => import("@/app/(app)/f1/page"),
  rules: () => import("@/app/(app)/f1/rules/page"),
  remittances: () => import("@/app/(app)/f1/remittances/page"),
  work: () => import("@/app/(app)/f1/work/page"),
  paychecks: () => import("@/app/(app)/f1/paychecks/page"),
  tuition: () => import("@/app/(app)/f1/tuition/page"),
  i20: () => import("@/app/(app)/f1/i20/page"),
  documents: () => import("@/app/(app)/f1/documents/page"),
  credit: () => import("@/app/(app)/f1/credit/page"),
  tax: () => import("@/app/(app)/f1/tax/page"),
  print: () => import("@/app/(app)/f1/tax/print/page"),
};

type PageComponent = (props: {
  searchParams: Promise<{ year?: string }>;
}) => Promise<React.ReactElement>;

/** Calls each page's server component and renders the result to plain text. */
async function renderAll(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [name, load] of Object.entries(pages)) {
    const Page = (await load()).default as PageComponent;
    const html = renderToStaticMarkup(
      await Page({ searchParams: Promise.resolve({ year: "2026" }) }),
    );
    out[name] = html
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ");
  }
  return out;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-11-23T17:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const DISCLAIMER = "Informational only — verify with JHU OIS / a tax professional";

test("every page renders a friendly empty state on a fresh ledger", async () => {
  await seed(false);
  const text = await renderAll();
  expect(text.hub).toContain("F-1 Hub");
  expect(text.hub).not.toContain("checked for over a year");
  expect(text.remittances).toContain("No transfers logged yet");
  expect(text.work).toContain("No shifts logged yet");
  expect(text.paychecks).toContain("No paystubs yet");
  expect(text.tuition).toContain("No bills yet");
  expect(text.i20).toContain("Enter your I-20's numbers");
  expect(text.documents).toContain("No documents yet");
  expect(text.credit).toContain("No credit card yet");
  expect(text.tax).toContain("No stays logged");
  for (const name of Object.keys(pages).filter((n) => n !== "credit")) {
    expect(text[name], name).toContain(DISCLAIMER);
  }
});

test("pages show the alerts that matter once there is data", async () => {
  await seed(true);
  const text = await renderAll();
  // Stale rules: gentle banner on the hub and on the rules page.
  expect(text.hub).toContain("8 rules haven't been checked for over a year");
  expect(text.rules).toContain("more than 12 months ago");
  expect(text.hub).toContain("21 h this week");
  expect(text.remittances).toContain("TCS to claim back in ITR");
  expect(text.remittances).toContain("₹10,00,000 of ₹10,00,000");
  expect(text.work).toContain("Over 20 hours this week");
  expect(text.paychecks).toContain(
    "FICA was withheld — nonresident F-1 students are generally exempt",
  );
  expect(text.tuition).toContain("Outstanding balance $41,561.00");
  expect(text.i20).toContain("One supporting document is getting old");
  expect(text.documents).toContain("OPT application window");
  expect(text.documents).toContain("Get a new one before travel");
  expect(text.credit).toContain("40%");
  expect(text.tax).toContain("Days in the US in 2026 101");
  expect(text.print).toContain("Tax pack 2026");
  expect(text.print).toContain("Done: W-2 received");
});
