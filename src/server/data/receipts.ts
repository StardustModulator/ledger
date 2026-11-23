import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import { getDb, schema } from "@/db";
import { MAX_UPLOAD_BYTES, sniffFileKind } from "@/lib/file-type";
import { UserError } from "../action";
import { audit } from "../auth/audit";
import { deleteBlob, getBlob, putBlob } from "../blob";
import { decryptBytes, encryptBytes } from "../crypto";

const a = schema.attachment;

export type ReceiptView = {
  id: string;
  mime: string;
  size: number;
  hasThumb: boolean;
  createdAt: Date;
};

const randomPath = (suffix: string) => `receipts/${randomBytes(18).toString("base64url")}${suffix}`;

/**
 * Stores a receipt for a transaction:
 *  - the type is taken from the file's bytes (jpeg / png / webp / heic / pdf only), max 4 MB
 *  - images are re-encoded, which drops EXIF data including GPS location, and get a thumbnail
 *  - the result is encrypted (AES-256-GCM) before it goes to private storage under a random name
 */
export async function saveReceipt(transactionId: string, input: Buffer): Promise<string> {
  if (input.length === 0) throw new UserError("That file is empty.");
  if (input.length > MAX_UPLOAD_BYTES)
    throw new UserError("That file is too large (4 MB at most).");
  const kind = sniffFileKind(input);
  if (!kind) throw new UserError("Only photos (JPEG, PNG, WebP, HEIC) and PDFs can be attached.");
  const db = await getDb();
  const [tx] = await db
    .select({ id: schema.transaction.id })
    .from(schema.transaction)
    .where(eq(schema.transaction.id, transactionId));
  if (!tx) throw new UserError("That transaction no longer exists.");

  let body = input;
  let mime = "application/pdf";
  let thumb: Buffer | null = null;
  if (kind !== "pdf") {
    try {
      // rotate() bakes in the orientation; re-encoding without withMetadata() strips all EXIF.
      const image = sharp(input, { failOn: "error", limitInputPixels: 50_000_000 }).rotate();
      body = await image
        .clone()
        .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      thumb = await image
        .clone()
        .resize({ width: 240, height: 240, fit: "cover" })
        .webp({ quality: 70 })
        .toBuffer();
      mime = "image/jpeg";
    } catch {
      throw new UserError(
        kind === "heic"
          ? "This HEIC photo couldn't be read. Share it as JPEG (iPhone: Settings → Camera → Formats → Most Compatible)."
          : "That image couldn't be read.",
      );
    }
  }

  const main = encryptBytes(body);
  const blobPathname = randomPath(".bin");
  await putBlob(blobPathname, main.payload);
  let thumbPathname: string | null = null;
  if (thumb) {
    thumbPathname = randomPath(".thumb");
    await putBlob(thumbPathname, encryptBytes(thumb).payload);
  }
  const [row] = await db
    .insert(a)
    .values({
      transactionId,
      blobPathname,
      thumbPathname,
      mime,
      size: body.length,
      sha256: createHash("sha256").update(body).digest("hex"),
      encKeyVersion: main.keyVersion,
    })
    .returning({ id: a.id });
  await audit("receipt.added", { entity: "transaction", entityId: transactionId });
  return row.id;
}

export async function listReceipts(transactionId: string): Promise<ReceiptView[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(a)
    .where(eq(a.transactionId, transactionId))
    .orderBy(a.createdAt);
  return rows.map((r) => ({
    id: r.id,
    mime: r.mime,
    size: r.size,
    hasThumb: r.thumbPathname !== null,
    createdAt: r.createdAt,
  }));
}

/** Which of these transactions have at least one receipt. */
export async function transactionsWithReceipts(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const db = await getDb();
  const rows = await db
    .selectDistinct({ id: a.transactionId })
    .from(a)
    .where(inArray(a.transactionId, ids));
  return new Set(rows.map((r) => r.id).filter((id): id is string => id !== null));
}

/** Decrypted file contents, or null if it doesn't exist. */
export async function readReceipt(
  id: string,
  thumb: boolean,
): Promise<{ data: Buffer; mime: string } | null> {
  const db = await getDb();
  const [row] = await db.select().from(a).where(eq(a.id, id));
  if (!row) return null;
  const pathname = thumb ? row.thumbPathname : row.blobPathname;
  if (!pathname) return null;
  const encrypted = await getBlob(pathname);
  if (!encrypted) return null;
  return {
    data: decryptBytes(encrypted, row.encKeyVersion),
    mime: thumb ? "image/webp" : row.mime,
  };
}

export async function deleteReceipt(id: string): Promise<void> {
  const db = await getDb();
  const [row] = await db
    .delete(a)
    .where(and(eq(a.id, id)))
    .returning();
  if (!row) return;
  await deleteBlob(row.blobPathname);
  if (row.thumbPathname) await deleteBlob(row.thumbPathname);
  await audit("receipt.removed", {
    entity: "transaction",
    entityId: row.transactionId ?? undefined,
  });
}
