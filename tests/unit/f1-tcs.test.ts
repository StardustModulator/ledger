import { describe, expect, test } from "vitest";
import { indianFY } from "@/lib/dates";
import { DEFAULT_RULES as rules } from "@/lib/f1/rules";
import {
  amountAboveThreshold,
  estimateTcs,
  priorInr,
  remittanceCost,
  summariseRemitters,
  tcsRateBps,
  type RemittanceLike,
} from "@/lib/f1/tcs";

/** Whole rupees → paise. */
const inr = (rupees: number) => BigInt(rupees) * 100n;
const usd = (dollars: number) => BigInt(dollars) * 100n;
const LAKH = 100_000;

const tcs = (
  purpose: Parameters<typeof estimateTcs>[0]["purpose"],
  source: Parameters<typeof estimateTcs>[0]["source"],
  amount: number,
  prior = 0,
) => estimateTcs({ purpose, source, amountInr: inr(amount), priorInrThisFy: inr(prior), rules });

describe("TCS estimate", () => {
  test("nil up to ₹10 lakh cumulative, whatever the purpose", () => {
    expect(tcs("education", "self", 10 * LAKH)).toBe(0n);
    expect(tcs("other", "self", 10 * LAKH)).toBe(0n);
    expect(tcs("maintenance", "self", 4 * LAKH, 6 * LAKH)).toBe(0n);
    expect(tcs("medical", "self", 1, 0)).toBe(0n);
  });

  test("2% above the threshold for self-funded education and for medical", () => {
    expect(tcs("education", "self", 12 * LAKH)).toBe(inr(4_000));
    expect(tcs("medical", "self", 11 * LAKH)).toBe(inr(2_000));
    // Already past the threshold: the whole remittance is taxed.
    expect(tcs("education", "self", 5 * LAKH, 10 * LAKH)).toBe(inr(10_000));
  });

  test("nil for loan-funded education, however large", () => {
    expect(tcs("education", "loan", 40 * LAKH)).toBe(0n);
    expect(tcs("education", "loan", 5 * LAKH, 30 * LAKH)).toBe(0n);
  });

  test("a loan only makes education nil — other purposes still pay the general rate", () => {
    expect(tcs("other", "loan", 11 * LAKH)).toBe(inr(20_000));
  });

  test("20% above the threshold for other purposes, including maintenance", () => {
    expect(tcs("other", "self", 15 * LAKH)).toBe(inr(100_000));
    expect(tcs("maintenance", "self", 1 * LAKH, 12 * LAKH)).toBe(inr(20_000));
    expect(tcsRateBps("maintenance", "self", rules)).toBe(2000);
  });

  test("the threshold is shared across purposes for one PAN", () => {
    // ₹8 lakh of loan-funded education uses up ₹8 lakh of the threshold…
    expect(tcs("education", "loan", 8 * LAKH)).toBe(0n);
    // …so a later ₹5 lakh self-funded transfer is ₹3 lakh over.
    expect(tcs("education", "self", 5 * LAKH, 8 * LAKH)).toBe(inr(6_000));
    expect(tcs("other", "self", 5 * LAKH, 8 * LAKH)).toBe(inr(60_000));
  });

  test("a remittance that straddles the threshold is taxed only on the part above", () => {
    expect(amountAboveThreshold(inr(3 * LAKH), inr(9 * LAKH), inr(10 * LAKH))).toBe(inr(2 * LAKH));
    expect(tcs("education", "self", 3 * LAKH, 9 * LAKH)).toBe(inr(4_000));
    expect(tcs("other", "self", 3 * LAKH, 9 * LAKH)).toBe(inr(40_000));
    // One paisa over the line.
    expect(amountAboveThreshold(inr(10 * LAKH) + 1n, 0n, inr(10 * LAKH))).toBe(1n);
  });

  test("rounds half-even to the paisa and never goes negative", () => {
    // 2% of 25 paise = 0.5 paise → 0 (half to even); 2% of 75 paise = 1.5 → 2.
    expect(
      estimateTcs({
        purpose: "education",
        source: "self",
        amountInr: 25n,
        priorInrThisFy: inr(10 * LAKH),
        rules,
      }),
    ).toBe(0n);
    expect(
      estimateTcs({
        purpose: "education",
        source: "self",
        amountInr: 75n,
        priorInrThisFy: inr(10 * LAKH),
        rules,
      }),
    ).toBe(2n);
    expect(
      estimateTcs({ purpose: "other", source: "self", amountInr: -5n, priorInrThisFy: 0n, rules }),
    ).toBe(0n);
  });

  test("rates and threshold come from the rules, not from code", () => {
    const custom = {
      tcsThreshold: { inrPaise: Number(inr(7 * LAKH)) },
      tcsRates: { educationLoanBps: 0, educationSelfBps: 500, medicalBps: 500, otherBps: 1000 },
    };
    expect(
      estimateTcs({
        purpose: "education",
        source: "self",
        amountInr: inr(8 * LAKH),
        priorInrThisFy: 0n,
        rules: custom,
      }),
    ).toBe(inr(5_000));
  });
});

const remit = (over: Partial<RemittanceLike>): RemittanceLike => ({
  date: "2026-06-01",
  remitterName: "Asha Rao",
  purpose: "education",
  sourceOfFunds: "self",
  inrAmount: inr(5 * LAKH),
  usdAmount: usd(5_800),
  feesInr: 0n,
  gstInr: 0n,
  tcsInr: 0n,
  indianFy: indianFY(over.date ?? "2026-06-01"),
  ...over,
});

describe("Indian financial year boundary", () => {
  test("31 March and 1 April fall in different years", () => {
    expect(indianFY("2027-03-31")).toBe("2026-27");
    expect(indianFY("2027-04-01")).toBe("2027-28");
  });

  test("the threshold starts again on 1 April", () => {
    const all = [
      remit({ date: "2027-03-31", inrAmount: inr(9 * LAKH) }),
      remit({ date: "2027-04-01", inrAmount: inr(9 * LAKH) }),
    ];
    const summaries = summariseRemitters(all, rules);
    expect(summaries.map((s) => s.indianFy)).toEqual(["2027-28", "2026-27"]);
    expect(summaries.every((s) => s.tcsEstimatedInr === 0n)).toBe(true);
    expect(summaries.every((s) => s.thresholdRemainingInr === inr(1 * LAKH))).toBe(true);
    expect(priorInr(all, "Asha Rao", "2027-28")).toBe(inr(9 * LAKH));
  });
});

describe("per-remitter summary", () => {
  test("each remitter has their own threshold and LRS ceiling", () => {
    const summaries = summariseRemitters(
      [
        remit({ remitterName: "Asha Rao", inrAmount: inr(9 * LAKH) }),
        remit({ remitterName: "Vikram Rao", inrAmount: inr(9 * LAKH) }),
        remit({ remitterName: "  asha   rao ", date: "2026-07-01", inrAmount: inr(3 * LAKH) }),
      ],
      rules,
    );
    expect(summaries).toHaveLength(2);
    const asha = summaries.find((s) => s.remitterName.toLowerCase().startsWith("asha"))!;
    expect(asha.count).toBe(2);
    expect(asha.totalInr).toBe(inr(12 * LAKH));
    expect(asha.thresholdUsedInr).toBe(inr(10 * LAKH));
    expect(asha.thresholdRemainingInr).toBe(0n);
    expect(asha.tcsEstimatedInr).toBe(inr(4_000));
    const vikram = summaries.find((s) => s.remitterName === "Vikram Rao")!;
    expect(vikram.thresholdRemainingInr).toBe(inr(1 * LAKH));
    expect(vikram.tcsEstimatedInr).toBe(0n);
  });

  test("the estimate walks the year in date order, whatever order rows arrive in", () => {
    const [s] = summariseRemitters(
      [
        remit({ date: "2026-09-01", purpose: "other", inrAmount: inr(4 * LAKH) }),
        remit({
          date: "2026-05-01",
          purpose: "education",
          sourceOfFunds: "loan",
          inrAmount: inr(8 * LAKH),
        }),
      ],
      rules,
    );
    // Loan first (nil, uses ₹8 lakh), then "other": ₹2 lakh over at 20%.
    expect(s.tcsEstimatedInr).toBe(inr(40_000));
  });

  test("TCS collected is what gets claimed back in the ITR", () => {
    const [s] = summariseRemitters(
      [remit({ tcsInr: inr(4_000) }), remit({ date: "2026-08-01", tcsInr: inr(1_500) })],
      rules,
    );
    expect(s.tcsCollectedInr).toBe(inr(5_500));
    expect(s.tcsToClaimInr).toBe(inr(5_500));
  });

  test("LRS ceiling: USD received against USD 250,000", () => {
    const under = summariseRemitters(
      [remit({ usdAmount: usd(200_000) }), remit({ date: "2026-10-01", usdAmount: usd(40_000) })],
      rules,
    )[0];
    expect(under.totalUsd).toBe(usd(240_000));
    expect(under.lrsCeilingUsd).toBe(usd(250_000));
    expect(under.lrsRemainingUsd).toBe(usd(10_000));
    expect(under.lrsOver).toBe(false);

    const exact = summariseRemitters([remit({ usdAmount: usd(250_000) })], rules)[0];
    expect(exact.lrsRemainingUsd).toBe(0n);
    expect(exact.lrsOver).toBe(false);

    const over = summariseRemitters([remit({ usdAmount: usd(250_000) + 1n })], rules)[0];
    expect(over.lrsRemainingUsd).toBe(0n);
    expect(over.lrsOver).toBe(true);
  });
});

describe("cost against the mid-market rate", () => {
  test("(INR debited + fees + GST − USD × mid) ÷ (USD × mid)", () => {
    const cost = remittanceCost({
      inrAmount: inr(860_000),
      usdAmount: usd(10_000),
      feesInr: inr(500),
      gstInr: inr(90),
      midMarketRate: "85",
    })!;
    expect(cost.midMarketInr).toBe(inr(850_000));
    expect(cost.costInr).toBe(inr(10_590));
    // 10,590 ÷ 8,50,000 = 1.2459% → 125 bps
    expect(cost.costBps).toBe(125n);
  });

  test("TCS is not part of the cost", () => {
    const base = { inrAmount: inr(85_500), usdAmount: usd(1_000), feesInr: 0n, gstInr: 0n };
    expect(remittanceCost({ ...base, midMarketRate: "85.0000000000" })!.costInr).toBe(inr(500));
  });

  test("a better-than-mid rate shows as a negative cost; no rate means no answer", () => {
    const good = remittanceCost({
      inrAmount: inr(84_000),
      usdAmount: usd(1_000),
      feesInr: 0n,
      gstInr: 0n,
      midMarketRate: "85",
    })!;
    expect(good.costInr).toBe(-inr(1_000));
    expect(good.costBps).toBe(-118n);
    expect(
      remittanceCost({
        inrAmount: 1n,
        usdAmount: 1n,
        feesInr: 0n,
        gstInr: 0n,
        midMarketRate: null,
      }),
    ).toBeNull();
    expect(
      remittanceCost({
        inrAmount: 1n,
        usdAmount: 0n,
        feesInr: 0n,
        gstInr: 0n,
        midMarketRate: "85",
      }),
    ).toBeNull();
  });
});
