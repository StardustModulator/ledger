"use client";

import { CheckCircle2, FileUp, FlaskConical } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { useLedgerData } from "@/components/app/ledger-data";
import { FormError } from "@/components/auth/auth-frame";
import { Money } from "@/components/money";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { parseCsv } from "@/lib/csv";
import { formatDate } from "@/lib/dates";
import {
  applyMapping,
  BANK_PROFILES,
  detectProfile,
  guessMapping,
  parseOfx,
  parsePdfLines,
  type DateFormat,
  type Mapping,
  type StatementRow,
} from "@/lib/statement";
import {
  commitImportAction,
  previewImportAction,
  saveImportProfileAction,
  undoImportAction,
} from "./actions";

type Source = "csv" | "pdf" | "ofx";
type Status = "new" | "duplicate" | "imported";
type Loaded = {
  name: string;
  sha256: string;
  source: Source;
  /** CSV only: the raw cells, so the mapping can be changed. */
  raw: string[][] | null;
  /** PDF only: the extracted lines. */
  lines: string[] | null;
};

const STATUS_LABEL: Record<Status, string> = {
  new: "New",
  duplicate: "Looks like a duplicate",
  imported: "Already imported",
};

async function sha256Hex(buffer: ArrayBuffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function ImportWizard({
  defaultAccountId,
  savedProfiles,
}: {
  defaultAccountId?: string;
  savedProfiles: { id: string; bankName: string; mapping: Mapping }[];
}) {
  const { accounts } = useLedgerData();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [accountId, setAccountId] = useState(defaultAccountId ?? accounts[0]?.id ?? "");
  const account = accounts.find((a) => a.id === accountId);
  const currency = account?.currency ?? "USD";

  const [file, setFile] = useState<Loaded | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [pdfFormat, setPdfFormat] = useState<DateFormat>("DMY");
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [statuses, setStatuses] = useState<Status[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [profileName, setProfileName] = useState("");
  const [done, setDone] = useState<{ batchId: string; count: number } | null>(null);

  const headers = useMemo(() => {
    if (!file?.raw || !mapping) return [];
    const wanted = mapping.date.toLowerCase();
    return file.raw.find((r) => r.some((c) => c.toLowerCase() === wanted)) ?? [];
  }, [file, mapping]);

  function reset() {
    setFile(null);
    setMapping(null);
    setProfileId(null);
    setRows([]);
    setStatuses(null);
    setSelected(new Set());
    setDone(null);
    setError(null);
  }

  /** Sends the parsed rows to the server to find out which ones already exist. */
  function check(parsed: StatementRow[], skippedRows: number, forAccount = accountId) {
    setRows(parsed);
    setSkipped(skippedRows);
    setStatuses(null);
    if (parsed.length === 0) return setError("No transactions were found in that file.");
    setError(null);
    startTransition(async () => {
      const res = await previewImportAction(
        forAccount,
        parsed.map((r) => ({
          date: r.date,
          description: r.description,
          amount: r.amount.toString(),
        })),
      );
      if (!res.ok) return setError(res.error);
      const next = res.preview.map((p) => p.status);
      setStatuses(next);
      setSelected(new Set(next.flatMap((s, i) => (s === "new" ? [i] : []))));
    });
  }

  function applyChosenMapping(raw: string[][], next: Mapping, id: string | null) {
    setMapping(next);
    setProfileId(id);
    try {
      const parsed = applyMapping(raw, next, currency);
      check(parsed.rows, parsed.skipped);
    } catch {
      setRows([]);
      setStatuses(null);
      setError("Those columns don't match this file. Pick the right ones below.");
    }
  }

  async function onFile(f: File | undefined) {
    reset();
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return setError("That file is larger than 10 MB.");
    const buffer = await f.arrayBuffer();
    const sha256 = await sha256Hex(buffer);
    const lower = f.name.toLowerCase();
    try {
      if (lower.endsWith(".pdf")) {
        const { pdfToLines } = await import("@/lib/pdf-text");
        const lines = await pdfToLines(buffer.slice(0));
        const format: DateFormat = currency === "INR" ? "DMY" : "MDY";
        setPdfFormat(format);
        setFile({ name: f.name, sha256, source: "pdf", raw: null, lines });
        const parsed = parsePdfLines(lines, currency, format);
        return check(parsed.rows, parsed.skipped);
      }
      const text = new TextDecoder().decode(buffer);
      if (lower.endsWith(".ofx") || lower.endsWith(".qfx") || /<OFX>/i.test(text.slice(0, 2000))) {
        setFile({ name: f.name, sha256, source: "ofx", raw: null, lines: null });
        const parsed = parseOfx(text, currency);
        return check(parsed.rows, parsed.skipped);
      }
      const raw = parseCsv(text);
      setFile({ name: f.name, sha256, source: "csv", raw, lines: null });
      const builtIn = detectProfile(raw);
      const saved = savedProfiles.find((p) => {
        try {
          return applyMapping(raw, p.mapping, currency).rows.length > 0;
        } catch {
          return false;
        }
      });
      const guessed = builtIn || saved ? null : guessMapping(raw, currency);
      const chosen = builtIn?.mapping ?? saved?.mapping ?? guessed?.mapping;
      if (!chosen) {
        setError(
          "The columns couldn't be recognised. Check that this is a statement export with a header row.",
        );
        return;
      }
      applyChosenMapping(raw, chosen, builtIn?.id ?? saved?.id ?? null);
    } catch {
      setError("That file couldn't be read.");
    }
  }

  const counts = statuses
    ? {
        new: statuses.filter((s) => s === "new").length,
        duplicate: statuses.filter((s) => s === "duplicate").length,
        imported: statuses.filter((s) => s === "imported").length,
      }
    : null;
  const columnSelect = (
    label: string,
    key: "date" | "description" | "amount" | "debit" | "credit",
    optional = false,
  ) => (
    <Field label={label} htmlFor={`map-${key}`}>
      <Select
        id={`map-${key}`}
        value={mapping?.[key] ?? ""}
        onChange={(e) =>
          file?.raw &&
          mapping &&
          applyChosenMapping(file.raw, { ...mapping, [key]: e.target.value || undefined }, null)
        }
      >
        {optional && <option value="">—</option>}
        {headers.filter(Boolean).map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </Select>
    </Field>
  );

  if (accounts.length === 0) {
    return <p className="text-muted text-sm">Add an account first, then import its statement.</p>;
  }

  if (done) {
    return (
      <Card className="flex flex-col items-center gap-4 p-8 text-center">
        <CheckCircle2 className="text-positive size-10" aria-hidden />
        <h2 className="text-lg font-semibold">
          {done.count} transaction{done.count === 1 ? "" : "s"} imported into {account?.name}
        </h2>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href={`/accounts/${accountId}`} className={buttonVariants()}>
            View account
          </Link>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const res = await undoImportAction(done.batchId);
                if (!res.ok) return toast(res.error, { tone: "error" });
                toast(`Import undone — ${res.count} removed`);
                reset();
                router.refresh();
              })
            }
          >
            Undo this import
          </Button>
          <Button variant="ghost" onClick={reset}>
            Import another file
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4 p-5">
        <Field label="Into account" htmlFor="import-account">
          <Select
            id="import-account"
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value);
              reset();
            }}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Statement file"
          htmlFor="import-file"
          hint="CSV, OFX/QFX or PDF (experimental), exported from your bank's website. The file is read on this device; only the rows you confirm are saved."
        >
          <Input
            id="import-file"
            key={accountId + (file?.sha256 ?? "")}
            type="file"
            accept=".csv,.txt,.tsv,.ofx,.qfx,.pdf,text/csv,application/pdf"
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="file:bg-elevated file:text-text h-auto py-2.5 file:mr-3 file:rounded-lg file:border-0 file:px-3 file:py-1.5 file:text-sm file:font-medium"
          />
        </Field>
        {file && (
          <p className="text-muted flex items-center gap-2 text-sm">
            <FileUp className="size-4" aria-hidden /> {file.name}
            {profileId && BANK_PROFILES.some((p) => p.id === profileId) && (
              <span className="bg-accent/15 text-accent-text rounded-full px-2 py-0.5 text-xs font-medium">
                {BANK_PROFILES.find((p) => p.id === profileId)?.bank} layout
              </span>
            )}
            {file.source === "pdf" && (
              <span className="bg-warning/15 text-warning flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium">
                <FlaskConical className="size-3" /> experimental — check every row
              </span>
            )}
          </p>
        )}
        <FormError message={error} />
      </Card>

      {file?.source === "csv" && mapping && (
        <Card className="p-5">
          <details open={!profileId}>
            <summary className="cursor-pointer text-sm font-medium">Columns</summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {columnSelect("Date", "date")}
              {columnSelect("Description", "description")}
              <Field label="Date order" htmlFor="map-format">
                <Select
                  id="map-format"
                  value={mapping.dateFormat}
                  onChange={(e) =>
                    file.raw &&
                    applyChosenMapping(
                      file.raw,
                      { ...mapping, dateFormat: e.target.value as DateFormat },
                      null,
                    )
                  }
                >
                  <option value="DMY">Day / month / year</option>
                  <option value="MDY">Month / day / year</option>
                  <option value="YMD">Year - month - day</option>
                </Select>
              </Field>
              {columnSelect("Amount (signed)", "amount", true)}
              {columnSelect("Money out", "debit", true)}
              {columnSelect("Money in", "credit", true)}
            </div>
            <label className="mt-3 flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-(--accent)"
                checked={mapping.positiveIsSpending ?? false}
                onChange={(e) =>
                  file.raw &&
                  applyChosenMapping(
                    file.raw,
                    { ...mapping, positiveIsSpending: e.target.checked },
                    null,
                  )
                }
              />
              Positive amounts are spending (some credit-card exports)
            </label>
            {!profileId && (
              <form
                className="border-border mt-4 flex gap-2 border-t pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  startTransition(async () => {
                    const res = await saveImportProfileAction(profileName, mapping);
                    if (!res.ok) return setError(res.error);
                    toast("Layout saved for next time");
                    setProfileName("");
                    router.refresh();
                  });
                }}
              >
                <Input
                  aria-label="Name for this layout"
                  placeholder="Save this layout as… (bank name)"
                  maxLength={60}
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                />
                <Button type="submit" variant="secondary" disabled={pending}>
                  Save
                </Button>
              </form>
            )}
          </details>
        </Card>
      )}

      {file?.source === "pdf" && file.lines && (
        <Card className="p-5">
          <Field label="Date order in this PDF" htmlFor="pdf-format">
            <Select
              id="pdf-format"
              value={pdfFormat}
              onChange={(e) => {
                const format = e.target.value as DateFormat;
                setPdfFormat(format);
                const parsed = parsePdfLines(file.lines!, currency, format);
                check(parsed.rows, parsed.skipped);
              }}
            >
              <option value="DMY">Day / month / year</option>
              <option value="MDY">Month / day / year</option>
            </Select>
          </Field>
        </Card>
      )}

      {rows.length > 0 && (
        <Card className="overflow-hidden">
          <div className="border-border flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-sm">
            <p role="status">
              {counts ? (
                <>
                  <span className="font-medium">{counts.new} new</span>
                  {counts.duplicate > 0 && (
                    <span className="text-warning"> · {counts.duplicate} possible duplicates</span>
                  )}
                  {counts.imported > 0 && (
                    <span className="text-muted"> · {counts.imported} already imported</span>
                  )}
                  {skipped > 0 && <span className="text-muted"> · {skipped} lines skipped</span>}
                </>
              ) : (
                "Checking for duplicates…"
              )}
            </p>
            <span className="num text-muted">{selected.size} selected</span>
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-elevated text-muted sticky top-0 text-xs">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2">
                    <span className="sr-only">Import</span>
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium">
                    Description
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {rows.map((r, i) => {
                  const status = statuses?.[i];
                  return (
                    <tr
                      key={i}
                      className={status && status !== "new" && !selected.has(i) ? "opacity-60" : ""}
                    >
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Import ${r.description || "row"} on ${r.date}`}
                          className="size-5 accent-(--accent)"
                          checked={selected.has(i)}
                          disabled={!statuses}
                          onChange={() =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(i)) next.delete(i);
                              else next.add(i);
                              return next;
                            })
                          }
                        />
                      </td>
                      <td className="num px-2 py-2 whitespace-nowrap">{formatDate(r.date)}</td>
                      <td className="px-2 py-2">
                        <span className="line-clamp-2 break-all">{r.description || "—"}</span>
                        {status && status !== "new" && (
                          <span
                            className={`text-xs ${status === "duplicate" ? "text-warning" : "text-muted"}`}
                          >
                            {STATUS_LABEL[status]}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money
                          minor={r.amount}
                          currency={currency}
                          colored
                          sign={r.amount > 0n ? "always" : "auto"}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="border-border border-t p-3">
            <Button
              size="lg"
              className="w-full"
              disabled={pending || !statuses || selected.size === 0 || !file}
              onClick={() =>
                file &&
                startTransition(async () => {
                  const res = await commitImportAction({
                    accountId,
                    rows: rows.map((r) => ({
                      date: r.date,
                      description: r.description,
                      amount: r.amount.toString(),
                    })),
                    selected: [...selected],
                    source: file.source,
                    profileId,
                    fileSha256: file.sha256,
                  });
                  if (!res.ok) return setError(res.error);
                  setDone(res);
                  router.refresh();
                })
              }
            >
              Import {selected.size} transaction{selected.size === 1 ? "" : "s"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
