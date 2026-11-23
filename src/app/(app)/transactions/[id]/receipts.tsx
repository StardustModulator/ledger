"use client";

import { Camera, FileText, Trash2 } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { MAX_UPLOAD_BYTES } from "@/lib/file-type";
import { deleteReceiptAction } from "../actions";

export type ReceiptItem = { id: string; mime: string; hasThumb: boolean };

/** Shrinks a photo in the browser (longest side 2000 px, JPEG) so uploads stay small on mobile data. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file; // the server will decide whether it can read it
  }
}

export function Receipts({
  transactionId,
  items,
}: {
  transactionId: string;
  items: ReceiptItem[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const body = await shrink(file);
      if (body.size > MAX_UPLOAD_BYTES) return setError("That file is too large (4 MB at most).");
      const form = new FormData();
      form.set("transactionId", transactionId);
      form.set("file", body, "receipt");
      const res = await fetch("/api/receipts", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setError(data.error ?? "The upload failed. Please try again.");
      toast("Receipt attached");
      router.refresh();
    } catch {
      setError("The upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 && (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {items.map((r) => (
            <li key={r.id} className="group relative">
              <a
                href={`/api/receipts/${r.id}`}
                target="_blank"
                rel="noreferrer"
                aria-label={r.mime === "application/pdf" ? "Download PDF receipt" : "Open receipt"}
                className="border-border bg-elevated block aspect-square overflow-hidden rounded-xl border"
              >
                {r.hasThumb ? (
                  <Image
                    src={`/api/receipts/${r.id}?thumb=1`}
                    alt="Receipt"
                    width={240}
                    height={240}
                    unoptimized
                    className="size-full object-cover"
                  />
                ) : (
                  <span className="text-muted grid size-full place-items-center">
                    <FileText className="size-8" aria-hidden />
                  </span>
                )}
              </a>
              <button
                type="button"
                aria-label="Remove receipt"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm("Remove this receipt?")) return;
                  startTransition(async () => {
                    const res = await deleteReceiptAction(r.id);
                    if (!res.ok) return toast(res.error, { tone: "error" });
                    toast("Receipt removed");
                    router.refresh();
                  });
                }}
                className="bg-bg/80 text-muted hover:text-negative absolute top-1 right-1 grid size-8 place-items-center rounded-full"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf"
        capture="environment"
        className="sr-only"
        aria-label="Receipt photo or PDF"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        <Camera /> {busy ? "Uploading…" : "Add receipt"}
      </Button>
      <p className="text-muted text-xs">
        Photos lose their location data and are encrypted before they are stored.
      </p>
      <FormError message={error} />
    </div>
  );
}
