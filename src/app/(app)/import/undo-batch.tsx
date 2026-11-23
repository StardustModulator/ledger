"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { undoImportAction } from "./actions";

export function UndoBatch({ batchId }: { batchId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Remove every transaction this import created?")) return;
        startTransition(async () => {
          const res = await undoImportAction(batchId);
          if (!res.ok) return toast(res.error, { tone: "error" });
          toast(`Import undone — ${res.count} removed`);
          router.refresh();
        });
      }}
    >
      Undo
    </Button>
  );
}
