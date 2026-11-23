"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { TransactionForm } from "@/components/tx/transaction-form";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import type { TxView } from "@/server/data/transactions";
import { deleteTransactionsAction } from "../actions";

export function DetailForm({ tx }: { tx: TxView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-3">
      <TransactionForm initial={tx} />
      <Button
        variant="danger"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await deleteTransactionsAction([tx.id]);
            if (!res.ok) return toast(res.error, { tone: "error" });
            toast(tx.isTransfer ? "Transfer deleted" : "Transaction deleted", {
              undoId: res.undoId,
            });
            router.push("/transactions");
          })
        }
      >
        <Trash2 /> Delete {tx.isTransfer ? "transfer" : "transaction"}
      </Button>
    </div>
  );
}
