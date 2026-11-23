import "../helpers/next-mocks";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import { parseCsvStatement } from "@/lib/statement";
import { getAccount } from "@/server/data/accounts";
import {
  commitImport,
  listImportBatches,
  previewImport,
  saveImportProfile,
  listImportProfiles,
  undoImport,
} from "@/server/data/import";
import { saveRule } from "@/server/data/rules";
import { createTransaction, listTransactions } from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

const SHA = "a".repeat(64);
const chaseRows = () =>
  parseCsvStatement(readFileSync("tests/fixtures/chase.csv", "utf8"), "USD").parsed!.rows.map(
    (r) => ({
      date: r.date,
      description: r.description,
      amount: r.amount.toString(),
    }),
  );

let chase: string;
beforeEach(async () => {
  await freshLedger();
  chase = await account({ name: "Chase", openingBalance: "1000" });
});

describe("statement import", () => {
  test("preview flags entries that were already logged by hand", async () => {
    await createTransaction({
      accountId: chase,
      date: "2027-01-14",
      amount: -6012n,
      payee: "Safeway",
    }); // a day earlier
    await createTransaction({
      accountId: chase,
      date: "2027-01-05",
      amount: -8640n,
      payee: "Rent",
    }); // same amount, other payee
    const preview = await previewImport(chase, chaseRows());
    expect(preview.map((p) => p.status)).toEqual(["duplicate", "new", "new"]);
  });

  test("commit creates cleared transactions, applies rules, keeps the bank text, updates the balance", async () => {
    await saveRule(null, {
      match: [{ field: "payee", op: "contains", value: "safeway" }],
      actions: { categoryId: await categoryId("Groceries"), payee: "Safeway" },
    });
    const { batchId, count } = await commitImport({
      accountId: chase,
      rows: chaseRows(),
      selected: [0, 1, 2],
      source: "csv",
      profileId: "chase",
      fileSha256: SHA,
    });
    expect(count).toBe(3);
    const items = (await listTransactions()).items;
    expect(items.map((t) => [t.date, t.amount, t.payee, t.status])).toEqual([
      ["2027-01-15", -6012n, "Safeway", "cleared"],
      ["2027-01-08", 48000n, "JOHNS HOPKINS UNIV PAYROLL PPD ID:", "cleared"],
      ["2027-01-05", -8640n, "BGE ONLINE PMT", "cleared"],
    ]);
    expect(items[0].splits[0].categoryName).toBe("Groceries");
    expect(items[0].notes).toBe("SAFEWAY #1234 BALTIMORE MD");
    expect(items.every((t) => t.importBatchId === batchId)).toBe(true);
    expect((await getAccount(chase))!.balance).toBe(100000n - 6012n + 48000n - 8640n);
    expect((await listImportBatches())[0]).toMatchObject({
      rowCount: 3,
      source: "csv",
      profileId: "chase",
    });
  });

  test("importing the same file again marks every line as already imported", async () => {
    await commitImport({
      accountId: chase,
      rows: chaseRows(),
      selected: [0, 1, 2],
      source: "csv",
      fileSha256: SHA,
    });
    expect((await previewImport(chase, chaseRows())).map((p) => p.status)).toEqual([
      "imported",
      "imported",
      "imported",
    ]);
    // …but the same statement in another account is new there.
    const other = await account({ name: "Other" });
    expect((await previewImport(other, chaseRows())).every((p) => p.status === "new")).toBe(true);
  });

  test("only the selected rows are imported", async () => {
    await commitImport({
      accountId: chase,
      rows: chaseRows(),
      selected: [1, 1, 99, -1],
      source: "csv",
      fileSha256: SHA,
    });
    expect((await listTransactions()).items.map((t) => t.amount)).toEqual([48000n]);
    expect((await previewImport(chase, chaseRows())).map((p) => p.status)).toEqual([
      "new",
      "imported",
      "new",
    ]);
  });

  test("two identical purchases on one day are both kept", async () => {
    const rows = [
      { date: "2027-01-05", description: "COFFEE SHOP", amount: "-400" },
      { date: "2027-01-05", description: "COFFEE SHOP", amount: "-400" },
    ];
    await commitImport({
      accountId: chase,
      rows,
      selected: [0, 1],
      source: "csv",
      fileSha256: SHA,
    });
    expect((await listTransactions()).items).toHaveLength(2);
    expect((await previewImport(chase, rows)).map((p) => p.status)).toEqual([
      "imported",
      "imported",
    ]);
  });

  test("undo removes the whole batch once, and the lines can then be imported again", async () => {
    const { batchId } = await commitImport({
      accountId: chase,
      rows: chaseRows(),
      selected: [0, 1, 2],
      source: "csv",
      fileSha256: SHA,
    });
    expect(await undoImport(batchId)).toBe(3);
    expect((await listTransactions()).items).toHaveLength(0);
    expect((await getAccount(chase))!.balance).toBe(100000n);
    await expect(undoImport(batchId)).rejects.toThrow("already undone");
    expect((await previewImport(chase, chaseRows())).every((p) => p.status === "new")).toBe(true);
  });

  test("bad input is refused before anything is written", async () => {
    await expect(
      commitImport({
        accountId: chase,
        rows: chaseRows(),
        selected: [],
        source: "csv",
        fileSha256: SHA,
      }),
    ).rejects.toThrow("at least one row");
    await expect(
      commitImport({ accountId: chase, rows: [], selected: [0], source: "csv", fileSha256: SHA }),
    ).rejects.toThrow("nothing to import");
    await expect(
      commitImport({
        accountId: chase,
        rows: [{ date: "2027-13-45", description: "x", amount: "-1" }],
        selected: [0],
        source: "csv",
        fileSha256: SHA,
      }),
    ).rejects.toThrow();
    await expect(
      commitImport({
        accountId: chase,
        rows: chaseRows(),
        selected: [0],
        source: "csv",
        fileSha256: "nope",
      }),
    ).rejects.toThrow();
    await expect(
      commitImport({
        accountId: "missing",
        rows: chaseRows(),
        selected: [0],
        source: "csv",
        fileSha256: SHA,
      }),
    ).rejects.toThrow();
    expect((await listTransactions()).items).toHaveLength(0);
    expect(await listImportBatches()).toHaveLength(0); // the failed batch rolled back
  });

  test("custom layouts can be saved per bank", async () => {
    const mapping = {
      date: "Booking Date",
      description: "Payee",
      amount: "Amount",
      dateFormat: "DMY" as const,
    };
    await saveImportProfile("My Credit Union", mapping);
    await saveImportProfile("My Credit Union", { ...mapping, dateFormat: "MDY" });
    expect(await listImportProfiles()).toMatchObject([
      { bankName: "My Credit Union", mapping: { dateFormat: "MDY" } },
    ]);
  });
});
