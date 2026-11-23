import { addDays, addMonths, diffDays, type ISODate } from "../dates";
import type { Rules } from "./rules";

export type DocStatus = "ok" | "due_soon" | "expired" | "no_expiry";

/** Expired from the day after the expiry date; "due soon" inside the reminder window. */
export function docStatus(
  expiryDate: ISODate | null,
  remindDaysBefore: number,
  today: ISODate,
): DocStatus {
  if (!expiryDate) return "no_expiry";
  if (expiryDate < today) return "expired";
  return diffDays(today, expiryDate) <= remindDaysBefore ? "due_soon" : "ok";
}

/** CPT usually needs one full academic year of enrolment first. */
export function cptEligibleOn(programStart: ISODate, timing: Rules["timing"]): ISODate {
  return addMonths(programStart, timing.cptWaitMonths);
}

export type OptWindow = {
  opens: ISODate;
  closes: ISODate;
  state: "upcoming" | "open" | "closed";
};

/** Post-completion OPT can be filed from 90 days before to 60 days after the programme end. */
export function optWindow(programEnd: ISODate, timing: Rules["timing"], today: ISODate): OptWindow {
  const opens = addDays(programEnd, -timing.optOpensDaysBefore);
  const closes = addDays(programEnd, timing.optClosesDaysAfter);
  return { opens, closes, state: today < opens ? "upcoming" : today > closes ? "closed" : "open" };
}

/** A DSO travel signature is generally good for 12 months for re-entry. */
export function travelSignature(
  signedOn: ISODate,
  timing: Rules["timing"],
  today: ISODate,
): { validUntil: ISODate; stale: boolean } {
  const validUntil = addMonths(signedOn, timing.travelSignatureMonths);
  return { validUntil, stale: validUntil < today };
}

/** Bank letters and loan sanctions go out of date: refresh them before travel or a visa renewal. */
export function fundingDocumentStale(
  documentDate: ISODate,
  timing: Rules["timing"],
  today: ISODate,
): boolean {
  return addMonths(documentDate, timing.fundingDocumentMonths) < today;
}
