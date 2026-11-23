import { diffDays, type ISODate } from "../dates";

/** One stay in the US. `dateOut` null means "still there". */
export type Stay = { dateIn: ISODate; dateOut: ISODate | null };

const later = (a: ISODate, b: ISODate) => (a > b ? a : b);
const earlier = (a: ISODate, b: ISODate) => (a < b ? a : b);

/** Stays as closed, merged, non-overlapping ranges; open stays run through `today`. */
function mergedRanges(stays: Stay[], today: ISODate): { from: ISODate; to: ISODate }[] {
  const ranges = stays
    .map((s) => ({ from: s.dateIn, to: s.dateOut ?? today }))
    .filter((r) => r.from <= r.to)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const merged: { from: ISODate; to: ISODate }[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) last.to = later(last.to, r.to);
    else merged.push({ ...r });
  }
  return merged;
}

/**
 * Days physically present in the US in a calendar year. The day of arrival and the day of
 * departure both count; a day is never counted twice (leaving and coming back on the same day
 * is one day). An open-ended stay is counted up to and including `today`.
 */
export function daysInUs(stays: Stay[], year: number, today: ISODate): number {
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  let days = 0;
  for (const r of mergedRanges(stays, today)) {
    const from = later(r.from, yearStart);
    const to = earlier(r.to, yearEnd);
    if (from <= to) days += diffDays(from, to) + 1;
  }
  return days;
}

/** Calendar years with at least one day of presence, oldest first. */
export function yearsPresent(stays: Stay[], today: ISODate): number[] {
  const years = new Set<number>();
  for (const r of mergedRanges(stays, today)) {
    for (let y = Number(r.from.slice(0, 4)); y <= Number(r.to.slice(0, 4)); y++) years.add(y);
  }
  return [...years].sort((a, b) => a - b);
}

export type ExemptCounter = {
  /** Calendar years that count so far (any presence as an F-1 student counts as a whole year). */
  yearsCounted: number[];
  /** The last calendar year of being an "exempt individual". */
  lastExemptYear: number;
  /** True when `lastExemptYear` assumes presence continues every year from now on. */
  projected: boolean;
};

/**
 * F-1 students are "exempt individuals" (their days don't count towards the substantial presence
 * test) for their first 5 calendar years with any presence. Returns null with no stays logged.
 */
export function exemptCounter(stays: Stay[], today: ISODate, limit = 5): ExemptCounter | null {
  const years = yearsPresent(stays, today);
  if (years.length === 0) return null;
  if (years.length >= limit) {
    return {
      yearsCounted: years.slice(0, limit),
      lastExemptYear: years[limit - 1],
      projected: false,
    };
  }
  const thisYear = Number(today.slice(0, 4));
  const nextUncounted = years.includes(thisYear) ? thisYear + 1 : thisYear;
  return {
    yearsCounted: years,
    lastExemptYear: nextUncounted + (limit - years.length) - 1,
    projected: true,
  };
}
