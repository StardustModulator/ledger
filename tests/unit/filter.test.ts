import { describe, expect, test } from "vitest";
import { emptyFilter, isEmptyFilter, parseFilter } from "@/lib/filter";

const TODAY = "2027-02-15";
const parse = (q: string) => parseFilter(q, TODAY);

describe("search filter parser", () => {
  test("empty query is an empty filter", () => {
    expect(parse("")).toEqual(emptyFilter());
    expect(isEmptyFilter(parse("   "))).toBe(true);
  });

  test("plain words are free text, lower-cased", () => {
    expect(parse("Chai Point").text).toEqual(["chai", "point"]);
    expect(isEmptyFilter(parse("chai"))).toBe(false);
  });

  test.each([
    [">500", { op: ">", value: "500" }],
    ["<20", { op: "<", value: "20" }],
    ["=12.99", { op: "=", value: "12.99" }],
    [">=1,25,000", { op: ">=", value: "125000" }],
    ["<=$40", { op: "<=", value: "40" }],
    [">₹500.50", { op: ">", value: "500.50" }],
  ])("amount comparison %s", (query, expected) => {
    expect(parse(query).amounts).toEqual([expected]);
    expect(parse(query).text).toEqual([]);
  });

  test("an amount range is two comparisons", () => {
    expect(parse(">10 <=50").amounts).toEqual([
      { op: ">", value: "10" },
      { op: "<=", value: "50" },
    ]);
  });

  test("key:value filters", () => {
    const f = parse(
      "category:Groceries tag:#Trip account:HDFC payee:uber currency:inr status:pending",
    );
    expect(f.categories).toEqual(["groceries"]);
    expect(f.tags).toEqual(["trip"]);
    expect(f.accounts).toEqual(["hdfc"]);
    expect(f.payees).toEqual(["uber"]);
    expect(f.currency).toBe("INR");
    expect(f.status).toBe("pending");
    expect(f.text).toEqual([]);
  });

  test("quoted phrases keep their spaces", () => {
    expect(parse('payee:"Whole Foods" "campus dining"')).toMatchObject({
      payees: ["whole foods"],
      text: ["campus dining"],
    });
  });

  test("#tag shorthand", () => {
    expect(parse("#diwali lights")).toMatchObject({ tags: ["diwali"], text: ["lights"] });
  });

  test("explicit date range", () => {
    expect(parse("from:2026-11-01 to:2026-11-30")).toMatchObject({
      from: "2026-11-01",
      to: "2026-11-30",
    });
  });

  test.each([
    ["date:2026-11", "2026-11-01", "2026-11-30"],
    ["date:2028-02", "2028-02-01", "2028-02-29"],
    ["date:2026", "2026-01-01", "2026-12-31"],
    ["date:2027-01-05", "2027-01-05", "2027-01-05"],
    ["date:today", "2027-02-15", "2027-02-15"],
    ["date:yesterday", "2027-02-14", "2027-02-14"],
    ["date:week", "2027-02-09", "2027-02-15"],
    ["date:month", "2027-02-01", "2027-02-28"],
    ["date:lastmonth", "2027-01-01", "2027-01-31"],
    ["date:year", "2027-01-01", "2027-12-31"],
  ])("%s → %s … %s", (query, from, to) => {
    expect(parse(query)).toMatchObject({ from, to });
  });

  test("is: flags, including British spelling", () => {
    expect(parse("is:transfer is:uncategorised is:split is:income is:spending").is).toEqual([
      "transfer",
      "uncategorized",
      "split",
      "income",
      "expense",
    ]);
  });

  test("anything not understood falls back to text instead of failing", () => {
    const f = parse(
      "date:someday from:13/01/2027 status:weird is:what currency:rupees ratio:3:1 >abc",
    );
    expect(f.from).toBeUndefined();
    expect(f.status).toBeUndefined();
    expect(f.currency).toBeUndefined();
    expect(f.is).toEqual([]);
    expect(f.amounts).toEqual([]);
    expect(f.text).toEqual([
      "date:someday",
      "from:13/01/2027",
      "status:weird",
      "is:what",
      "currency:rupees",
      "ratio:3:1",
      ">abc",
    ]);
  });

  test("everything combined", () => {
    expect(parse("uber >10 account:visa date:2027-01 #work")).toEqual({
      ...emptyFilter(),
      text: ["uber"],
      amounts: [{ op: ">", value: "10" }],
      accounts: ["visa"],
      tags: ["work"],
      from: "2027-01-01",
      to: "2027-01-31",
    });
  });
});
