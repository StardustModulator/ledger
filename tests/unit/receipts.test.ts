import "../helpers/next-mocks";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { Decrypter, generateIdentity, identityToRecipient } from "age-encryption";
import sharp from "sharp";
import { beforeEach, describe, expect, test } from "vitest";
import { getDb, schema } from "@/db";
import { parseCsv } from "@/lib/csv";
import { sniffFileKind } from "@/lib/file-type";
import { runAuthAction } from "@/server/auth/handlers";
import { REAUTH_WINDOW_MS } from "@/server/auth/session";
import { exportCsv, exportEverything } from "@/server/data/export";
import {
  deleteReceipt,
  listReceipts,
  readReceipt,
  saveReceipt,
  transactionsWithReceipts,
} from "@/server/data/receipts";
import { createTransaction, createTransfer, deleteTransactions } from "@/server/data/transactions";
import { account, categoryId, freshLedger } from "../helpers/fixtures";

const BLOB_DIR = ".data/test-blobs";
process.env.LOCAL_BLOB_DIR = BLOB_DIR;

/** A real JPEG carrying EXIF data (orientation + a GPS-like tag block). */
const photo = (width = 640, height = 480) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .withExif({
      IFD0: { Copyright: "SECRET-LOCATION-MARKER", ImageDescription: "17.3850N 78.4867E" },
    })
    .jpeg()
    .toBuffer();

let tx: string;
beforeEach(async () => {
  rmSync(BLOB_DIR, { recursive: true, force: true });
  await freshLedger();
  const chase = await account({ name: "Chase" });
  tx = await createTransaction({
    accountId: chase,
    date: "2027-01-15",
    amount: -6012n,
    payee: "Safeway",
    categoryId: await categoryId("Groceries"),
    notes: "weekly shop",
  });
});

describe("file type detection (by content, not by name)", () => {
  test("recognises the allowed types", async () => {
    expect(sniffFileKind(await photo())).toBe("jpeg");
    expect(
      sniffFileKind(
        await sharp(await photo())
          .png()
          .toBuffer(),
      ),
    ).toBe("png");
    expect(
      sniffFileKind(
        await sharp(await photo())
          .webp()
          .toBuffer(),
      ),
    ).toBe("webp");
    expect(sniffFileKind(Buffer.from("%PDF-1.7\n…"))).toBe("pdf");
    expect(sniffFileKind(Buffer.from([0, 0, 0, 0x18, ...Buffer.from("ftypheic")]))).toBe("heic");
  });
  test("rejects everything else", () => {
    for (const bad of [
      "<html><script>alert(1)</script>",
      "GIF89a",
      "MZ\x90\x00",
      "<svg onload=x>",
      "PK\x03\x04",
      "",
    ]) {
      expect(sniffFileKind(Buffer.from(bad, "latin1"))).toBeNull();
    }
  });
});

describe("receipts", () => {
  test("a photo is re-encoded without EXIF, thumbnailed, and encrypted at rest", async () => {
    const original = await photo(3000, 2000);
    expect(original.toString("latin1")).toContain("SECRET-LOCATION-MARKER");
    const id = await saveReceipt(tx, original);

    const stored = readdirSync(`${BLOB_DIR}/receipts`);
    expect(stored).toHaveLength(2); // main + thumbnail, random names
    for (const name of stored) {
      expect(name).toMatch(/^[A-Za-z0-9_-]{24}\.(bin|thumb)$/);
      const bytes = readFileSync(`${BLOB_DIR}/receipts/${name}`);
      expect(sniffFileKind(bytes)).toBeNull(); // ciphertext: not recognisable as an image
      expect(bytes.toString("latin1")).not.toContain("SECRET-LOCATION-MARKER");
    }

    const main = (await readReceipt(id, false))!;
    expect(main.mime).toBe("image/jpeg");
    expect(main.data.toString("latin1")).not.toContain("SECRET-LOCATION-MARKER");
    const meta = await sharp(main.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(Math.max(meta.width!, meta.height!)).toBe(2000); // downsized

    const thumb = (await readReceipt(id, true))!;
    expect(thumb.mime).toBe("image/webp");
    expect((await sharp(thumb.data).metadata()).width).toBe(240);

    expect(await listReceipts(tx)).toMatchObject([{ id, mime: "image/jpeg", hasThumb: true }]);
    expect(await transactionsWithReceipts([tx, "other"])).toEqual(new Set([tx]));
  });

  test("PDFs are stored as they are (encrypted), without a thumbnail", async () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
    const id = await saveReceipt(tx, pdf);
    const back = (await readReceipt(id, false))!;
    expect(back.mime).toBe("application/pdf");
    expect(back.data.equals(pdf)).toBe(true);
    expect(await readReceipt(id, true)).toBeNull();
    expect(
      readFileSync(`${BLOB_DIR}/receipts/${readdirSync(`${BLOB_DIR}/receipts`)[0]}`).includes(
        "%PDF",
      ),
    ).toBe(false);
  });

  test("wrong types, oversized and broken files are refused", async () => {
    await expect(
      saveReceipt(tx, Buffer.from("<html><script>alert(1)</script></html>")),
    ).rejects.toThrow("Only photos");
    await expect(saveReceipt(tx, Buffer.from("GIF89a....."))).rejects.toThrow("Only photos");
    await expect(saveReceipt(tx, Buffer.alloc(0))).rejects.toThrow("empty");
    await expect(
      saveReceipt(tx, Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(4 * 1024 * 1024)])),
    ).rejects.toThrow("too large");
    // Claims to be a JPEG (magic bytes) but isn't decodable.
    await expect(
      saveReceipt(
        tx,
        Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("not really a jpeg")]),
      ),
    ).rejects.toThrow("couldn't be read");
    await expect(saveReceipt("missing-transaction", await photo())).rejects.toThrow(
      "no longer exists",
    );
    expect(await listReceipts(tx)).toEqual([]);
  });

  test("deleting removes the row and both stored files", async () => {
    const id = await saveReceipt(tx, await photo());
    await deleteReceipt(id);
    expect(await listReceipts(tx)).toEqual([]);
    expect(readdirSync(`${BLOB_DIR}/receipts`)).toEqual([]);
    expect(await readReceipt(id, false)).toBeNull();
  });

  test("a receipt can't be decrypted with a different key", async () => {
    const id = await saveReceipt(tx, await photo());
    const key = process.env.APP_ENCRYPTION_KEY;
    try {
      process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 99).toString("base64");
      await expect(readReceipt(id, false)).rejects.toThrow();
    } finally {
      process.env.APP_ENCRYPTION_KEY = key;
    }
  });
});

describe("export", () => {
  test("JSON export is complete, readable and leaves out secrets and deleted entries", async () => {
    const db = await getDb();
    const [acct] = await db.select().from(schema.account);
    const gone = await createTransaction({
      accountId: acct.id,
      date: "2027-01-16",
      amount: -100n,
      payee: "Deleted one",
    });
    await deleteTransactions([gone]);
    await db.insert(schema.totpSecret).values({ secretEnc: "v1:x:y:z" });
    await db
      .insert(schema.session)
      .values({ tokenHash: "h".repeat(64), expiresAt: new Date(), authMethod: "totp" });

    type Row = Record<string, unknown>;
    const data = (await exportEverything()) as Record<string, Row[]> & Row;
    expect(data).toMatchObject({ format: "ledger-export", version: 1 });
    expect(data.accounts[0]).toMatchObject({ name: "Chase", currency: "USD", balance: "-6012" });
    expect(data.transactions).toHaveLength(1); // the deleted one is not exported
    expect(data.transactions[0]).toMatchObject({
      amount: "-6012",
      notes: "weekly shop",
      date: "2027-01-15",
    });
    expect(data.transactions[0].notesEnc).toBeUndefined();
    expect(data.transactionSplits).toHaveLength(1);
    expect(data.categories.length).toBeGreaterThan(40);
    const text = JSON.stringify(data);
    for (const secret of ["tokenHash", "secretEnc", "codeHash", "publicKey", "setupTokenHash"]) {
      expect(text).not.toContain(secret);
    }
    expect(() => JSON.parse(text)).not.toThrow();
  });

  test("transactions CSV: one row per split, transfers labelled, formulas neutralised", async () => {
    const db = await getDb();
    const [acct] = await db.select().from(schema.account);
    const savings = await account({ name: "Savings", type: "savings" });
    await createTransaction({
      accountId: acct.id,
      date: "2027-01-20",
      amount: -5300n,
      payee: "=HYPERLINK(evil)",
      splits: [
        { categoryId: await categoryId("Groceries"), amount: -3000n },
        { categoryId: await categoryId("Toiletries"), amount: -2300n, memo: "shampoo" },
      ],
    });
    await createTransfer({
      fromAccountId: acct.id,
      toAccountId: savings,
      date: "2027-01-21",
      amount: 10000n,
    });
    const rows = parseCsv(await exportCsv("transactions"));
    expect(rows[0]).toEqual([
      "Date",
      "Account",
      "Currency",
      "Amount",
      "Payee",
      "Group",
      "Category",
      "Note",
      "Split memo",
      "Tags",
      "Status",
      "Id",
    ]);
    const body = rows.slice(1).map((r) => r.slice(0, 9));
    expect(body).toEqual([
      ["2027-01-15", "Chase", "USD", "-60.12", "Safeway", "Food", "Groceries", "weekly shop", ""],
      ["2027-01-20", "Chase", "USD", "-30.00", "'=HYPERLINK(evil)", "Food", "Groceries", "", ""],
      [
        "2027-01-20",
        "Chase",
        "USD",
        "-23.00",
        "'=HYPERLINK(evil)",
        "Personal",
        "Toiletries",
        "",
        "shampoo",
      ],
      ["2027-01-21", "Chase", "USD", "-100.00", "", "Transfer", "", "", ""],
      ["2027-01-21", "Savings", "USD", "100.00", "", "Transfer", "", "", ""],
    ]);
    expect(parseCsv(await exportCsv("accounts"))[1].slice(0, 3)).toEqual([
      "Chase",
      "checking",
      "USD",
    ]);
    expect(parseCsv(await exportCsv("categories")).length).toBeGreaterThan(40);
  });

  test("an age-encrypted backup opens only with the matching private key", async () => {
    const { Encrypter } = await import("age-encryption");
    const identity = await generateIdentity();
    const encrypter = new Encrypter();
    encrypter.addRecipient(await identityToRecipient(identity));
    const sealed = await encrypter.encrypt(JSON.stringify(await exportEverything()));
    expect(Buffer.from(sealed).toString("latin1")).not.toContain("Safeway");

    const opener = new Decrypter();
    opener.addIdentity(identity);
    expect(JSON.parse(await opener.decrypt(sealed, "text")).transactions[0].notes).toBe(
      "weekly shop",
    );

    const stranger = new Decrypter();
    stranger.addIdentity(await generateIdentity());
    await expect(stranger.decrypt(sealed, "text")).rejects.toThrow();
  });

  test("the reauth window that guards exports is five minutes", () => {
    expect(REAUTH_WINDOW_MS).toBe(5 * 60_000);
    expect(typeof runAuthAction).toBe("function");
  });
});
