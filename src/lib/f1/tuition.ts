import { diffDays, type ISODate } from "../dates";
import type { Rules } from "./rules";

export const PAYMENT_METHODS = ["wire", "flywire", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHOD_LABELS: Record<PaymentMethod, string> = {
  wire: "Bank wire",
  flywire: "Flywire",
  card: "Card",
  other: "Other",
};

/** The bill lines a new term starts with, from the configurable defaults (US cents). */
export function defaultTermLines(
  tuition: Rules["tuition"],
  opts: { matriculation: boolean; healthInsurance: boolean },
): { item: string; amount: bigint }[] {
  const lines = [
    { item: "Tuition", amount: BigInt(tuition.tuitionCents) },
    { item: "Non-resident fee", amount: BigInt(tuition.nonResidentFeeCents) },
  ];
  if (opts.matriculation) {
    lines.push({ item: "Matriculation fee", amount: BigInt(tuition.matriculationCents) });
  }
  if (opts.healthInsurance) {
    // The published figure is a range; start from the lower end and correct it from the bill.
    lines.push({
      item: "Student health insurance",
      amount: BigInt(tuition.healthInsuranceMinCents),
    });
  }
  return lines.filter((l) => l.amount > 0n);
}

export type Bill = { amount: bigint; paidAmount: bigint; dueDate: ISODate | null };
export type BillStatus = "paid" | "overdue" | "due_soon" | "open";

export const billOutstanding = (bill: Bill): bigint =>
  bill.amount > bill.paidAmount ? bill.amount - bill.paidAmount : 0n;

export function billStatus(bill: Bill, today: ISODate, soonDays = 14): BillStatus {
  if (billOutstanding(bill) === 0n) return "paid";
  if (!bill.dueDate) return "open";
  if (bill.dueDate < today) return "overdue";
  return diffDays(today, bill.dueDate) <= soonDays ? "due_soon" : "open";
}

export function totalOutstanding(bills: Bill[]): bigint {
  let total = 0n;
  for (const b of bills) total += billOutstanding(b);
  return total;
}
