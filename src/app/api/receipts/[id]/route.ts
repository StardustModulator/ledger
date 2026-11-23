import { getSession } from "@/server/auth/session";
import { readReceipt } from "@/server/data/receipts";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";

/** Streams a decrypted receipt to the signed-in owner. Never rendered as a page. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return notFoundResponse();
  const { id } = await ctx.params;
  const thumb = new URL(request.url).searchParams.get("thumb") === "1";
  const receipt = await readReceipt(id, thumb);
  if (!receipt) return notFoundResponse();
  const extension =
    receipt.mime === "application/pdf" ? "pdf" : receipt.mime === "image/webp" ? "webp" : "jpg";
  return new Response(new Uint8Array(receipt.data), {
    headers: {
      "Content-Type": receipt.mime,
      "Content-Length": String(receipt.data.length),
      // PDFs download; images may be shown inline but only as images (sandboxed, no scripts).
      "Content-Disposition": `${receipt.mime === "application/pdf" ? "attachment" : "inline"}; filename="receipt-${id.slice(-6)}.${extension}"`,
      "Content-Security-Policy":
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
