import { PageHeader } from "@/components/app/page-header";
import { formatDate, todayIn } from "@/lib/dates";
import { cptEligibleOn, optWindow, travelSignature } from "@/lib/f1/timeline";
import { requireSession } from "@/server/auth/session";
import { getF1Profile, listDocs } from "@/server/data/f1/documents";
import { getRules } from "@/server/data/f1/rules";
import { Disclaimer } from "../disclaimer";
import { DocumentsBoard, type Milestone } from "./documents-board";

export default async function DocumentsPage() {
  const { user } = await requireSession();
  const today = todayIn(user.timezone);
  const [docs, profile, rules] = await Promise.all([listDocs(), getF1Profile(), getRules()]);
  const timing = rules.timing;

  const milestones: Milestone[] = [];
  if (profile.programStart) {
    const eligible = cptEligibleOn(profile.programStart, timing);
    milestones.push({
      id: "cpt",
      title: "CPT eligibility",
      date: eligible,
      tone: eligible <= today ? "ok" : "neutral",
      chip: eligible <= today ? "Reached" : "Not yet",
      detail: `Usually possible after one full academic year (${timing.cptWaitMonths} months from the programme start). CPT always needs OIS authorisation on your I-20 first.`,
    });
  }
  if (profile.programEnd) {
    const window = optWindow(profile.programEnd, timing, today);
    milestones.push({
      id: "opt",
      title: "OPT application window",
      date: window.opens,
      endDate: window.closes,
      tone: window.state === "open" ? "warn" : window.state === "closed" ? "bad" : "neutral",
      chip:
        window.state === "open"
          ? "Open now"
          : window.state === "closed"
            ? "Closed"
            : "Not open yet",
      detail: `From ${timing.optOpensDaysBefore} days before to ${timing.optClosesDaysAfter} days after the programme end date. USCIS must receive the application inside this window.`,
    });
  }
  const signature = docs
    .filter((d) => d.kind === "travel_signature" && d.issueDate)
    .sort((a, b) => (a.issueDate! < b.issueDate! ? 1 : -1))[0];
  if (signature?.issueDate) {
    const { validUntil, stale } = travelSignature(signature.issueDate, timing, today);
    milestones.push({
      id: "signature",
      title: "Travel signature",
      date: validUntil,
      tone: stale ? "warn" : "ok",
      chip: stale ? "Get a new one before travel" : "Fresh",
      detail: `Signed ${formatDate(signature.issueDate)}. A signature older than ${timing.travelSignatureMonths} months may not be accepted when you re-enter the US.`,
    });
  }

  return (
    <>
      <PageHeader
        title="Documents & dates"
        description="Expiry dates and the windows that matter. Reminders only — not immigration advice."
        back={{ href: "/f1", label: "F-1 Hub" }}
      />
      <DocumentsBoard docs={docs} profile={profile} milestones={milestones} />
      <Disclaimer />
    </>
  );
}
