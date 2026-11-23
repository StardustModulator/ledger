import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, normalize } from "node:path";

/**
 * Private file storage. Production: a private Vercel Blob store (authenticated by OIDC, or a
 * read-write token). Local development and tests: a folder under `.data/`.
 * Everything stored here is already encrypted by the app (see receipts.ts).
 */
const onVercelBlob = () =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL && process.env.BLOB_STORE_ID));

function localPath(pathname: string) {
  // Local development only; the ignore comments stop the bundler tracing the whole project.
  const root = join(
    /*turbopackIgnore: true*/ process.cwd(),
    process.env.LOCAL_BLOB_DIR ?? ".data/blobs",
  );
  const full = normalize(join(/*turbopackIgnore: true*/ root, pathname));
  if (!full.startsWith(root)) throw new Error("Invalid blob path");
  return full;
}

export async function putBlob(pathname: string, data: Buffer): Promise<void> {
  if (onVercelBlob()) {
    const { put } = await import("@vercel/blob");
    await put(pathname, data, {
      access: "private",
      addRandomSuffix: false,
      contentType: "application/octet-stream",
    });
    return;
  }
  const file = localPath(pathname);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, data);
}

export async function getBlob(pathname: string): Promise<Buffer | null> {
  if (onVercelBlob()) {
    const { get } = await import("@vercel/blob");
    const result = await get(pathname, { access: "private", useCache: false });
    if (!result?.stream) return null;
    return Buffer.from(await new Response(result.stream).arrayBuffer());
  }
  try {
    return await readFile(localPath(pathname));
  } catch {
    return null;
  }
}

export async function deleteBlob(pathname: string): Promise<void> {
  if (onVercelBlob()) {
    const { del } = await import("@vercel/blob");
    await del(pathname);
    return;
  }
  await rm(localPath(pathname), { force: true });
}
