import { addDays, type ISODate } from "./dates";

export type Checkin = { date: ISODate; streak: number };

/** Streak value to store when the check-in for `today` is completed. */
export function nextStreak(last: Checkin | null, today: ISODate): number {
  if (!last) return 1;
  if (last.date === today) return last.streak;
  if (last.date === addDays(today, -1)) return last.streak + 1;
  return 1;
}

/** Streak to display right now: alive if the last check-in was today or yesterday. */
export function currentStreak(last: Checkin | null, today: ISODate): number {
  if (!last) return 0;
  return last.date === today || last.date === addDays(today, -1) ? last.streak : 0;
}
