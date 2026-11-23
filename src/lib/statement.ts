import { parseCsv } from "./csv";
import { diffDays, isISODate, type ISODate } from "./dates";
import { parseAmount } from "./money";

export type DateFormat = "DMY" | "MDY" | "YMD";

/** Which columns hold what. Column names are matched case-insensitively, ignoring punctuation. */
export type Mapping = {
  date: string;
  description: string;
  /** One signed amount column… */
  amount?: string;
  /** …or separate money-out / money-in columns. */
  debit?: string;
  credit?: string;
  /** Column that says "Dr" or "Cr" for an unsigned amount column. */
  drcr?: string;
  dateFormat: DateFormat;
  /** True when positive numbers mean spending (credit-card exports such as Discover). */
  positiveIsSpending?: boolean;
};

export type BankProfile = { id: string; bank: string; country: "IN" | "US"; mapping: Mapping };

/** Built-in layouts of common statement downloads. Custom mappings can be saved per bank. */
export const BANK_PROFILES: BankProfile[] = [
  {
    id: "hdfc",
    bank: "HDFC Bank",
    country: "IN",
    mapping: {
      date: "Date",
      description: "Narration",
      debit: "Debit Amount",
      credit: "Credit Amount",
      dateFormat: "DMY",
    },
  },
  {
    id: "sbi",
    bank: "State Bank of India",
    country: "IN",
    mapping: {
      date: "Txn Date",
      description: "Description",
      debit: "Debit",
      credit: "Credit",
      dateFormat: "DMY",
    },
  },
  {
    id: "icici",
    bank: "ICICI Bank",
    country: "IN",
    mapping: {
      date: "Transaction Date",
      description: "Transaction Remarks",
      debit: "Withdrawal Amount (INR )",
      credit: "Deposit Amount (INR )",
      dateFormat: "DMY",
    },
  },
  {
    id: "axis",
    bank: "Axis Bank",
    country: "IN",
    mapping: {
      date: "Tran Date",
      description: "PARTICULARS",
      debit: "DR",
      credit: "CR",
      dateFormat: "DMY",
    },
  },
  {
    id: "kotak",
    bank: "Kotak Mahindra Bank",
    country: "IN",
    mapping: {
      date: "Date",
      description: "Description",
      amount: "Amount",
      drcr: "Dr / Cr",
      dateFormat: "DMY",
    },
  },
  {
    id: "chase",
    bank: "Chase",
    country: "US",
    mapping: {
      date: "Posting Date",
      description: "Description",
      amount: "Amount",
      dateFormat: "MDY",
    },
  },
  {
    id: "bofa",
    bank: "Bank of America",
    country: "US",
    mapping: { date: "Date", description: "Description", amount: "Amount", dateFormat: "MDY" },
  },
  {
    id: "capitalone",
    bank: "Capital One",
    country: "US",
    mapping: {
      date: "Transaction Date",
      description: "Description",
      debit: "Debit",
      credit: "Credit",
      dateFormat: "YMD",
    },
  },
  {
    id: "discover",
    bank: "Discover",
    country: "US",
    mapping: {
      date: "Trans. Date",
      description: "Description",
      amount: "Amount",
      dateFormat: "MDY",
      positiveIsSpending: true,
    },
  },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const columns = (m: Mapping) =>
  [m.date, m.description, m.amount, m.debit, m.credit, m.drcr].filter((c): c is string =>
    Boolean(c),
  );

/** Index of the header row: the first row that contains every column of the mapping. */
function headerRow(rows: string[][], mapping: Mapping): number {
  const wanted = columns(mapping).map(norm);
  return rows.findIndex((row) => {
    const cells = row.map(norm);
    return wanted.every((w) => cells.includes(w));
  });
}

/** Finds the built-in profile whose columns all appear in the file (most specific wins). */
export function detectProfile(rows: string[][]): BankProfile | null {
  const matches = BANK_PROFILES.filter((p) => headerRow(rows, p.mapping) !== -1);
  if (matches.length === 0) return null;
  // Signature columns tell apart layouts that share generic names (HDFC vs Kotak vs BoA "Date").
  const signature: Record<string, string> = {
    hdfc: "Narration",
    kotak: "Dr / Cr",
    bofa: "Running Bal.",
    chase: "Posting Date",
    discover: "Trans. Date",
    capitalone: "Card No.",
  };
  const cells = new Set(rows.slice(0, 40).flat().map(norm));
  const withSignature = matches.filter((p) => !signature[p.id] || cells.has(norm(signature[p.id])));
  const pool = withSignature.length ? withSignature : matches;
  return pool.sort((a, b) => columns(b.mapping).length - columns(a.mapping).length)[0];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parseStatementDate(raw: string, format: DateFormat): ISODate | null {
  const s = raw
    .trim()
    .split(/[ T]\d{1,2}:\d{2}/)[0]
    .trim();
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = (y: number) => (y < 100 ? 2000 + y : y);
  let y: number, m: number, d: number;

  const named = /^(\d{1,2})[\s\-/]([A-Za-z]{3,9})[\s\-/,]+(\d{2,4})$/.exec(s);
  const namedUs = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  const numeric = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})$/.exec(s);
  if (named) {
    d = Number(named[1]);
    m = MONTHS.indexOf(named[2].slice(0, 3).toLowerCase()) + 1;
    y = year(Number(named[3]));
  } else if (namedUs) {
    m = MONTHS.indexOf(namedUs[1].slice(0, 3).toLowerCase()) + 1;
    d = Number(namedUs[2]);
    y = Number(namedUs[3]);
  } else if (numeric) {
    const [a, b, c] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
    if (numeric[1].length === 4 || format === "YMD") [y, m, d] = [a, b, c];
    else if (format === "DMY") [d, m, y] = [a, b, year(c)];
    else [m, d, y] = [a, b, year(c)];
  } else return null;

  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return m >= 1 && isISODate(iso) ? iso : null;
}

/** Looks at numeric dates to tell DD/MM from MM/DD; null when every date is ambiguous. */
export function detectDateFormat(samples: string[]): DateFormat | null {
  let dmy = false;
  let mdy = false;
  for (const s of samples) {
    const m = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/.exec(s.trim());
    if (!m) continue;
    if (m[1].length === 4) return "YMD";
    if (Number(m[1]) > 12) dmy = true;
    if (Number(m[2]) > 12) mdy = true;
  }
  if (dmy && !mdy) return "DMY";
  if (mdy && !dmy) return "MDY";
  return null;
}

/** "1,25,000.50", "(12.00)", "45.00 Dr", "₹ 300 CR", "-9.99" → signed minor units. */
export function parseStatementAmount(raw: string, currency: string): bigint | null {
  let s = raw.trim();
  if (s === "" || s === "-" || s === "--") return null;
  let sign = 1n;
  const marker = /\b(dr|cr|debit|credit)\.?$/i.exec(s);
  if (marker) {
    if (/^d/i.test(marker[1])) sign = -1n;
    s = s.slice(0, marker.index).trim();
  }
  const minor = parseAmount(s, currency);
  return minor === null ? null : minor * sign;
}

export type StatementRow = {
  date: ISODate;
  description: string;
  /** Signed minor units: negative = money out. */
  amount: bigint;
  /** 1-based line in the file's data rows, for error messages. */
  line: number;
};

export type ParsedStatement = { rows: StatementRow[]; skipped: number; headers: string[] };

/** Applies a mapping to raw CSV rows. Rows without a valid date or amount (totals, footers) are skipped. */
export function applyMapping(raw: string[][], mapping: Mapping, currency: string): ParsedStatement {
  const at = headerRow(raw, mapping);
  if (at === -1) throw new Error("The file doesn't have the expected columns.");
  const headers = raw[at];
  const index = (name?: string) => (name ? headers.findIndex((h) => norm(h) === norm(name)) : -1);
  const col = {
    date: index(mapping.date),
    description: index(mapping.description),
    amount: index(mapping.amount),
    debit: index(mapping.debit),
    credit: index(mapping.credit),
    // Kotak has two "Dr / Cr" columns; the first belongs to the amount.
    drcr: index(mapping.drcr),
  };
  const rows: StatementRow[] = [];
  let skipped = 0;
  raw.slice(at + 1).forEach((cells, i) => {
    const date = parseStatementDate(cells[col.date] ?? "", mapping.dateFormat);
    let amount: bigint | null = null;
    if (col.amount !== -1) {
      amount = parseStatementAmount(cells[col.amount] ?? "", currency);
      if (amount !== null && col.drcr !== -1) {
        const abs = amount < 0n ? -amount : amount;
        amount = /^d/i.test((cells[col.drcr] ?? "").trim()) ? -abs : abs;
      } else if (amount !== null && mapping.positiveIsSpending) amount = -amount;
    } else {
      const debit = parseStatementAmount(cells[col.debit] ?? "", currency);
      const credit = parseStatementAmount(cells[col.credit] ?? "", currency);
      const out = debit === null ? 0n : debit < 0n ? -debit : debit;
      const into = credit === null ? 0n : credit < 0n ? -credit : credit;
      amount = debit === null && credit === null ? null : into - out;
    }
    if (!date || amount === null || amount === 0n) {
      skipped++;
      return;
    }
    rows.push({
      date,
      description: (cells[col.description] ?? "").replace(/\s+/g, " ").trim(),
      amount,
      line: i + 1,
    });
  });
  return { rows, skipped, headers };
}

/** Best guess at a mapping for a file no built-in profile recognises. */
export function guessMapping(
  raw: string[][],
  currency: string,
): { mapping: Mapping; headers: string[] } | null {
  const at = raw.findIndex(
    (row) => row.some((c) => /date/i.test(c)) && row.filter((c) => c !== "").length >= 3,
  );
  if (at === -1) return null;
  const headers = raw[at];
  const find = (...patterns: RegExp[]) => {
    for (const p of patterns) {
      const hit = headers.find((h) => p.test(h));
      if (hit) return hit;
    }
    return undefined;
  };
  const date = find(/^(trans|txn|tran|posting|post)?\.?\s*date$/i, /date/i);
  const description = find(/desc|narration|particular|remark|details|payee|memo|merchant|name/i);
  if (!date || !description) return null;
  const debit = find(/debit|withdraw|^dr$|paid out|money out/i);
  const credit = find(/credit|deposit|^cr$|paid in|money in/i);
  const amount = find(/^amount/i, /amount|value/i);
  if (!amount && !(debit && credit)) return null;
  const dateIndex = headers.indexOf(date);
  const format =
    detectDateFormat(raw.slice(at + 1, at + 60).map((r) => r[dateIndex] ?? "")) ??
    (currency === "INR" ? "DMY" : "MDY");
  return {
    headers,
    mapping:
      debit && credit
        ? { date, description, debit, credit, dateFormat: format }
        : { date, description, amount, dateFormat: format },
  };
}

export function parseCsvStatement(text: string, currency: string, mapping?: Mapping) {
  const raw = parseCsv(text);
  const profile = mapping ? null : detectProfile(raw);
  const guessed = mapping || profile ? null : guessMapping(raw, currency);
  const used = mapping ?? profile?.mapping ?? guessed?.mapping;
  if (!used) return { profile: null, mapping: null, parsed: null, raw };
  return { profile, mapping: used, parsed: applyMapping(raw, used, currency), raw };
}

// ── OFX / QFX ───────────────────────────────────────────────────────────────

/** Reads `<STMTTRN>` entries from OFX/QFX (both the SGML and XML flavours). */
export function parseOfx(text: string, currency: string): ParsedStatement {
  const rows: StatementRow[] = [];
  let skipped = 0;
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  blocks.forEach((block, i) => {
    const body = block.split(/<\/STMTTRN>/i)[0];
    const tag = (name: string) =>
      new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(body)?.[1].trim() ?? "";
    const posted = tag("DTPOSTED");
    const date = `${posted.slice(0, 4)}-${posted.slice(4, 6)}-${posted.slice(6, 8)}`;
    const amount = parseAmount(tag("TRNAMT"), currency);
    if (!isISODate(date) || amount === null || amount === 0n) {
      skipped++;
      return;
    }
    const description = [tag("NAME"), tag("MEMO")]
      .filter(Boolean)
      .join(" ")
      .replace(/&amp;/g, "&")
      .replace(/\s+/g, " ");
    rows.push({ date, description, amount, line: i + 1 });
  });
  return { rows, skipped, headers: [] };
}

// ── PDF text (experimental) ─────────────────────────────────────────────────

/**
 * Best-effort: each text line that starts with a date and ends with an amount becomes a row.
 * The sign can't be known reliably from a PDF, so money out is assumed unless the line says CR/credit.
 */
export function parsePdfLines(
  lines: string[],
  currency: string,
  format: DateFormat,
): ParsedStatement {
  const rows: StatementRow[] = [];
  let skipped = 0;
  const pattern =
    /^(\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}[\s-][A-Za-z]{3}[\s-]\d{2,4})\s+(.+?)\s+(-?\(?[₹$]?\s?[\d,]+\.\d{2}\)?)(\s*(?:cr|dr|credit|debit)\.?)?(?:\s+-?[\d,]+\.\d{2}(?:\s*(?:cr|dr))?)?$/i;
  lines.forEach((line, i) => {
    const m = pattern.exec(line.replace(/\s+/g, " ").trim());
    if (!m) return;
    const date = parseStatementDate(m[1], format);
    const magnitude = parseStatementAmount(m[3], currency);
    if (!date || magnitude === null || magnitude === 0n) {
      skipped++;
      return;
    }
    const abs = magnitude < 0n ? -magnitude : magnitude;
    const credit =
      /cr|credit/i.test(m[4] ?? "") ||
      /\b(refund|salary|payroll|deposit|interest credit)\b/i.test(m[2]);
    rows.push({ date, description: m[2].trim(), amount: credit ? abs : -abs, line: i + 1 });
  });
  return { rows, skipped, headers: [] };
}

// ── Duplicates & identity ───────────────────────────────────────────────────

const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4);

/** Loose text similarity: one contains the other, or they share a word of 4+ letters. */
export function similarText(a: string, b: string): boolean {
  const x = norm(a);
  const y = norm(b);
  if (x === "" || y === "") return true;
  if (x.includes(y) || y.includes(x)) return true;
  const set = new Set(tokens(a));
  return tokens(b).some((t) => set.has(t));
}

export type Existing = { date: ISODate; amount: bigint; text: string };

/** A row is a likely duplicate when the amount matches, the date is within 2 days and the text is similar. */
export function isDuplicate(
  row: Pick<StatementRow, "date" | "amount" | "description">,
  existing: Existing[],
): boolean {
  return existing.some(
    (e) =>
      e.amount === row.amount &&
      Math.abs(diffDays(e.date, row.date)) <= 2 &&
      similarText(e.text, row.description),
  );
}

/**
 * Stable identity for each row of a file: same date + amount + text always gives the same key, and the
 * n-th identical row gets suffix n — so re-importing the same statement is recognised line by line,
 * while two genuine identical purchases on one day both survive.
 */
export function rowKeys(rows: Pick<StatementRow, "date" | "amount" | "description">[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const base = `${r.date}|${r.amount}|${norm(r.description)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}

/** "UPI-SWIGGY-swiggy@icici-…" → something short enough to be a payee. */
export function payeeFromDescription(description: string): string {
  const cleaned = description
    .replace(/^(upi|neft|imps|rtgs|pos|ach|atm|nach|ecs|bil|billpay|mmt|inb)[\s\-/:]+/i, "")
    .replace(
      /\b(debit card purchase|card purchase|purchase authorized on \d{2}\/\d{2}|pos purchase|recurring payment)\b/gi,
      "",
    )
    .replace(/[\-/]\S*@\S+/g, " ") // UPI handles
    .replace(/\b[A-Z0-9]*\d{6,}[A-Z0-9]*\b/g, " ") // reference numbers
    .replace(/[\-/*_#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || description).slice(0, 60);
}
