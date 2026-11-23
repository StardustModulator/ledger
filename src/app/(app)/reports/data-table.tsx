"use client";

import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toCsv } from "@/lib/csv";

export type Column = { label: string; numeric?: boolean };

/** The table view every chart comes with, plus CSV export and print (→ save as PDF). */
export function DataTable({
  columns,
  rows,
  csvRows,
  filename,
  caption,
}: {
  columns: Column[];
  /** Display values. */
  rows: string[][];
  /** Raw values for the CSV (plain numbers, no currency symbols). Defaults to `rows`. */
  csvRows?: string[][];
  filename: string;
  caption: string;
}) {
  function download() {
    const csv = toCsv(
      columns.map((c) => c.label),
      csvRows ?? rows,
    );
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-muted text-xs">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.label}
                  scope="col"
                  className={`px-2 py-2 font-medium sm:px-3 ${c.numeric ? "text-right" : ""}`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="text-muted px-3 py-6 text-center">
                  Nothing in this period.
                </td>
              </tr>
            )}
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td
                    key={j}
                    className={`px-2 py-2 sm:px-3 ${columns[j]?.numeric ? "num text-right whitespace-nowrap" : ""}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex gap-2" data-no-print>
        <Button variant="secondary" size="sm" onClick={download} disabled={rows.length === 0}>
          <Download /> CSV
        </Button>
        <Button variant="ghost" size="sm" onClick={() => window.print()}>
          <Printer /> Print / PDF
        </Button>
      </div>
    </div>
  );
}
