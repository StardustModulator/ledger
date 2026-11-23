"use client";

import { CloudOff, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { saveTransaction } from "@/app/(app)/transactions/actions";
import { toast } from "@/components/ui/toast";
import { toDecimalString } from "@/lib/money";
import { dequeue, readQueue, subscribeQueue } from "@/lib/offline-queue";
import { parseQuick } from "@/lib/quick-parse";
import { useLedgerData } from "./ledger-data";

const subscribeOnline = (l: () => void) => {
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};

/** Shows an offline banner and sends queued quick-adds as soon as the connection is back. */
export function OfflineSync() {
  const data = useLedgerData();
  const router = useRouter();
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const queued = useSyncExternalStore(
    subscribeQueue,
    () => readQueue().length,
    () => 0,
  );
  const busy = useRef(false);

  const flush = useCallback(async () => {
    if (busy.current || !navigator.onLine) return;
    busy.current = true;
    let sent = 0;
    try {
      for (const item of readQueue()) {
        let form = "form" in item ? item.form : null;
        if (!form && "text" in item) {
          const parsed = parseQuick(item.text, {
            accounts: data.accounts,
            categories: data.groups.flatMap((g) =>
              g.categories.map((c) => ({ ...c, isIncome: g.isIncome })),
            ),
            payees: data.payees,
            defaultAccountId: data.accounts[0]?.id,
            today: item.date,
          });
          if (!parsed.ok) {
            // Can't be understood automatically: keep the words as a note-less reminder and drop it.
            toast(`Couldn't read “${item.text}” — please add it by hand`, { tone: "error" });
            dequeue(item.id);
            continue;
          }
          const e = parsed.entry;
          form = {
            clientId: item.id,
            kind: e.kind,
            accountId: e.accountId,
            date: e.date,
            amount: toDecimalString(e.amount, e.currency),
            payee: e.payee,
            categoryId: e.categoryId ?? "",
          };
        }
        if (!form) continue;
        const res = await saveTransaction(form);
        if (!res.ok && res.error === "unauthenticated") break;
        // A validation error will never succeed on retry, so the item is dropped either way.
        if (!res.ok) toast(`A queued entry was rejected: ${res.error}`, { tone: "error" });
        else sent++;
        dequeue(item.id);
      }
    } catch {
      /* still offline or flaky: try again on the next "online" event */
    } finally {
      busy.current = false;
    }
    if (sent > 0) {
      toast(sent === 1 ? "1 offline entry synced" : `${sent} offline entries synced`);
      router.refresh();
    }
  }, [data, router]);

  useEffect(() => {
    if (online && queued > 0) void flush();
  }, [online, queued, flush]);

  if (online && queued === 0) return null;
  return (
    <div
      role="status"
      className="border-border bg-warning/15 text-warning sticky top-14 z-20 flex items-center justify-center gap-2 border-b px-4 py-2 text-sm lg:top-0"
    >
      {online ? (
        <RefreshCw className="size-4 animate-spin" aria-hidden />
      ) : (
        <CloudOff className="size-4" aria-hidden />
      )}
      {online
        ? `Syncing ${queued} offline ${queued === 1 ? "entry" : "entries"}…`
        : queued > 0
          ? `Offline — ${queued} ${queued === 1 ? "entry" : "entries"} waiting to sync`
          : "Offline — new entries are saved on this device and synced later"}
    </div>
  );
}
