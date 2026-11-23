import type { ISODate } from "./dates";

export type GoalProgress = {
  /** 0–100, one decimal. */
  percent: number;
  remaining: bigint;
  /** Whole months left including the current one; null when the goal has no date. */
  monthsLeft: number | null;
  /** How much to set aside each month from now to hit the target on time; null without a date. */
  monthlyNeeded: bigint | null;
  reached: boolean;
  overdue: boolean;
};

/** Months from `today` to `target`, counting the current month: 15 Jan → 1 Mar = 3 (Jan, Feb, Mar). */
export function monthsUntil(today: ISODate, target: ISODate): number {
  const months =
    (Number(target.slice(0, 4)) - Number(today.slice(0, 4))) * 12 +
    (Number(target.slice(5, 7)) - Number(today.slice(5, 7)));
  return months + 1;
}

export function goalProgress(args: {
  target: bigint;
  current: bigint;
  targetDate: ISODate | null;
  today: ISODate;
}): GoalProgress {
  const { target, targetDate, today } = args;
  const current = args.current < 0n ? 0n : args.current;
  const remaining = current >= target ? 0n : target - current;
  const percent = target <= 0n ? 100 : Math.min(100, Number((current * 1000n) / target) / 10);
  const reached = remaining === 0n;
  if (!targetDate)
    return { percent, remaining, monthsLeft: null, monthlyNeeded: null, reached, overdue: false };
  const overdue = !reached && targetDate < today;
  const monthsLeft = Math.max(1, monthsUntil(today, targetDate));
  // Round up so the last month is never short.
  const monthlyNeeded = reached ? 0n : (remaining + BigInt(monthsLeft) - 1n) / BigInt(monthsLeft);
  return { percent, remaining, monthsLeft, monthlyNeeded, reached, overdue };
}
