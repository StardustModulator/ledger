"use client";

import { Download, FileJson, FileSpreadsheet, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { exportGateAction } from "@/app/(app)/transactions/actions";
import { useReauth } from "@/components/app/reauth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";

const TABLES = [
  ["transactions", "Transactions (one row per split)"],
  ["accounts", "Accounts"],
  ["categories", "Categories"],
  ["budgets", "Budgets"],
  ["recurring", "Recurring items"],
  ["goals", "Goals"],
];

export function ExportPanel({ hasBackupKey }: { hasBackupKey: boolean }) {
  const { withReauth } = useReauth();
  const [table, setTable] = useState("transactions");
  const [busy, setBusy] = useState(false);

  /** Exports need a passkey / code check from the last 5 minutes; ask for it, then download. */
  async function download(path: string) {
    setBusy(true);
    const gate = await withReauth(() => exportGateAction());
    setBusy(false);
    if (!gate.ok) {
      if (gate.error !== "reauth_required") toast(gate.error, { tone: "error" });
      return;
    }
    window.location.assign(path);
  }

  return (
    <Card className="divide-border divide-y">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <FileSpreadsheet className="text-accent-text size-5 shrink-0" aria-hidden />
        <div className="min-w-40 flex-1">
          <p className="font-medium">Spreadsheet (CSV)</p>
          <Select
            aria-label="Table to export"
            value={table}
            onChange={(e) => setTable(e.target.value)}
            className="mt-2 h-10 text-sm"
          >
            {TABLES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => download(`/api/export/${table}.csv`)}
        >
          <Download /> Download CSV
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <FileJson className="text-accent-text size-5 shrink-0" aria-hidden />
        <div className="min-w-40 flex-1">
          <p className="font-medium">Everything (JSON)</p>
          <p className="text-muted text-sm">
            One readable file with all your data. Keep it somewhere safe: it is not encrypted.
          </p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={() => download("/api/export/json")}>
          <Download /> Download JSON
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <ShieldCheck className="text-accent-text size-5 shrink-0" aria-hidden />
        <div className="min-w-40 flex-1">
          <p className="font-medium">Encrypted backup</p>
          <p className="text-muted text-sm">
            {hasBackupKey
              ? "The same file, encrypted with your age public key. Only your private key can open it."
              : "Available once the age public key is configured (see the deploy guide, step 15)."}
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={busy || !hasBackupKey}
          onClick={() => download("/api/export/backup")}
        >
          <Download /> Download backup
        </Button>
      </div>
    </Card>
  );
}
