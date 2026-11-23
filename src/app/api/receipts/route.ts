import { UserError } from "@/server/action";
import { getSession } from "@/server/auth/session";
import { saveReceipt } from "@/server/data/receipts";
import { notFoundResponse } from "@/server/not-found-response";

export const dynamic = "force-dynamic";

/** Upload a receipt (multipart form: `transactionId`, `file`). Session required; origin checked by the proxy. */
export async function POST(request: Request) {
  if (!(await getSession())) return notFoundResponse();
  try {
    const form = await request.formData();
    const transactionId = form.get("transactionId");
    const file = form.get("file");
    if (typeof transactionId !== "string" || !(file instanceof File)) {
      return Response.json({ error: "Choose a file to attach." }, { status: 400 });
    }
    const id = await saveReceipt(transactionId, Buffer.from(await file.arrayBuffer()));
    return Response.json({ id });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 400 });
    return Response.json({ error: "The upload failed. Please try again." }, { status: 500 });
  }
}
