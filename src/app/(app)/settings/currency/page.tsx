import { PageHeader, Section } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { formatDate, todayIn } from "@/lib/dates";
import { requireSession } from "@/server/auth/session";
import { latestRates } from "@/server/data/fx";
import { lastJobRun } from "@/server/jobs";
import { RateTools } from "./rate-tools";

export default async function CurrencyPage() {
  const { user } = await requireSession();
  const [rates, job] = await Promise.all([latestRates(40), lastJobRun()]);
  const fmt = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: user.timezone,
  });

  return (
    <>
      <PageHeader
        title="Exchange rates"
        description="Daily reference rates from the European Central Bank (via Frankfurter). Weekends and holidays use the previous business day."
        back={{ href: "/settings", label: "Settings" }}
      />
      <Section title="Update">
        <RateTools today={todayIn(user.timezone)} />
        <p className="text-muted mt-2 text-xs">
          {job
            ? `Daily jobs last ran ${fmt.format(job.startedAt)} (${job.detail?.trigger === "lazy" ? "when you opened the app" : "by the scheduler"})${job.ok === false ? " — with errors" : ""}.`
            : "Daily jobs have not run yet."}
        </p>
      </Section>
      <Section title="Recent rates">
        <Card className="overflow-x-auto">
          {rates.length === 0 ? (
            <p className="text-muted p-4 text-sm">
              No rates yet. Fetch them above, or enter one by hand.
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-muted text-xs">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Pair
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Rate
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Source
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {rates.map((r) => (
                  <tr key={`${r.date}-${r.base}-${r.quote}`}>
                    <td className="num px-4 py-2.5 whitespace-nowrap">{formatDate(r.date)}</td>
                    <td className="px-4 py-2.5">
                      1 {r.base} → {r.quote}
                    </td>
                    <td className="num px-4 py-2.5 text-right">{Number(r.rate).toFixed(4)}</td>
                    <td className="text-muted px-4 py-2.5">
                      {r.source === "manual" ? "entered by hand" : "ECB"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </Section>
    </>
  );
}
