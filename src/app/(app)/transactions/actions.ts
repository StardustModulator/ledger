"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { todayIn } from "@/lib/dates";
import { storedRate } from "@/lib/fx-entry";
import { parseAmount } from "@/lib/money";
import { guard, UserError } from "@/server/action";
import { requireFreshAuth, requireSessionForAction } from "@/server/auth/session";
import { getAccount } from "@/server/data/accounts";
import { completeCheckin } from "@/server/data/checkin";
import { deleteReceipt } from "@/server/data/receipts";
import { reconcile } from "@/server/data/reconcile";
import {
  bulkCategorize,
  bulkSetStatus,
  createTransaction,
  createTransfer,
  deleteTransactions,
  findByImportHash,
  snapshotCreated,
  undo,
  updateTransaction,
  updateTransfer,
  type SplitInput,
  type TxInput,
} from "@/server/data/transactions";

const status = z.enum(["pending", "cleared", "reconciled"]);
const ids = z.array(z.string().min(1)).min(1).max(500);

const txForm = z.object({
  id: z.string().optional(),
  /** Set by the offline queue so a retried save can never create a duplicate. */
  clientId: z
    .string()
    .regex(/^[A-Za-z0-9-]{8,64}$/)
    .optional(),
  kind: z.enum(["expense", "income"]),
  accountId: z.string().min(1, "Choose an account"),
  date: z.string(),
  amount: z.string(),
  payee: z.string().max(80).default(""),
  /** "" = uncategorised. */
  categoryId: z.string().default(""),
  notes: z.string().max(500).default(""),
  tags: z.string().max(200).default(""),
  status: status.default("cleared"),
  /** Optional manual exchange rate, as typed (see lib/fx-entry). "" = use the daily rate. */
  fxRate: z.string().max(20).optional(),
  splits: z
    .array(
      z.object({
        categoryId: z.string(),
        amount: z.string(),
        memo: z.string().max(100).default(""),
      }),
    )
    .max(20)
    .default([]),
});
export type TxForm = z.input<typeof txForm>;

const transferForm = z.object({
  groupId: z.string().optional(),
  fromAccountId: z.string().min(1, "Choose the account the money leaves"),
  toAccountId: z.string().min(1, "Choose the account the money arrives in"),
  date: z.string(),
  amount: z.string(),
  receivedAmount: z.string().default(""),
  notes: z.string().max(500).default(""),
  status: status.default("cleared"),
});
export type TransferForm = z.input<typeof transferForm>;

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new UserError(result.error.issues[0].message);
  return result.data;
}

function positive(text: string, currency: string, what = "amount"): bigint {
  const minor = parseAmount(text, currency);
  if (minor === null) throw new UserError(`That ${what} doesn't look right.`);
  if (minor <= 0n) throw new UserError(`Enter an ${what} greater than zero.`);
  return minor;
}

function refresh() {
  revalidatePath("/", "layout");
}

export async function saveTransaction(form: TxForm) {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    const f = parsed(txForm, form);
    const account = await getAccount(f.accountId);
    if (!account) throw new UserError("That account no longer exists.");
    let fxRate: string | null | undefined;
    if (f.fxRate !== undefined) {
      fxRate = null;
      if (f.fxRate.trim() !== "" && account.currency !== user.baseCurrency) {
        fxRate = storedRate(f.fxRate, account.currency, user.baseCurrency);
        if (fxRate === null) throw new UserError("That exchange rate doesn't look right.");
      }
    }
    const sign = f.kind === "expense" ? -1n : 1n;
    const amount = sign * positive(f.amount, account.currency);
    const splits: SplitInput[] = f.splits.map((s) => ({
      categoryId: s.categoryId || null,
      amount: sign * positive(s.amount, account.currency, "split amount"),
      memo: s.memo,
    }));
    const input: TxInput = {
      accountId: f.accountId,
      date: f.date,
      amount,
      payee: f.payee,
      notes: f.notes,
      status: f.status,
      tags: f.tags.split(/[,\s]+/).filter(Boolean),
      categoryId: f.categoryId || null,
      splits: splits.length > 1 ? splits : undefined,
      fxRate,
      fxQuote: fxRate ? user.baseCurrency : null,
    };
    if (f.id) {
      const undoId: string | undefined = await updateTransaction(f.id, input);
      refresh();
      return { id: f.id, undoId };
    }
    if (f.clientId) {
      const existing = await findByImportHash(`qa:${f.clientId}`);
      if (existing) return { id: existing, undoId: undefined as string | undefined };
      input.importHash = `qa:${f.clientId}`;
    }
    const id = await createTransaction(input);
    const undoId: string | undefined = await snapshotCreated([id]);
    refresh();
    return { id, undoId };
  });
}

export async function checkinAction() {
  return guard(async () => {
    const { user } = await requireSessionForAction();
    const result = await completeCheckin(todayIn(user.timezone));
    refresh();
    return result;
  });
}

export async function saveTransfer(form: TransferForm) {
  return guard(async () => {
    await requireSessionForAction();
    const f = parsed(transferForm, form);
    const [from, to] = await Promise.all([getAccount(f.fromAccountId), getAccount(f.toAccountId)]);
    if (!from || !to) throw new UserError("That account no longer exists.");
    const input = {
      fromAccountId: from.id,
      toAccountId: to.id,
      date: f.date,
      amount: positive(f.amount, from.currency),
      receivedAmount:
        from.currency === to.currency
          ? null
          : positive(f.receivedAmount, to.currency, "amount received"),
      notes: f.notes,
      status: f.status,
    };
    if (f.groupId) {
      const undoId = await updateTransfer(f.groupId, input);
      refresh();
      return { undoId };
    }
    const { ids: created } = await createTransfer(input);
    const undoId = await snapshotCreated(created);
    refresh();
    return { undoId };
  });
}

export async function deleteTransactionsAction(transactionIds: string[]) {
  return guard(async () => {
    await requireSessionForAction();
    const undoId = await deleteTransactions(parsed(ids, transactionIds));
    refresh();
    return { undoId };
  });
}

export async function categorizeAction(transactionIds: string[], categoryId: string) {
  return guard(async () => {
    await requireSessionForAction();
    const result = await bulkCategorize(parsed(ids, transactionIds), categoryId || null);
    refresh();
    return result;
  });
}

export async function setStatusAction(transactionIds: string[], newStatus: string) {
  return guard(async () => {
    await requireSessionForAction();
    const result = await bulkSetStatus(parsed(ids, transactionIds), parsed(status, newStatus));
    refresh();
    return result;
  });
}

export async function undoAction(undoId: string) {
  return guard(async () => {
    await requireSessionForAction();
    await undo(z.string().min(1).parse(undoId));
    refresh();
  });
}

export async function reconcileAction(
  accountId: string,
  statementDate: string,
  statementBalance: string,
) {
  return guard(async () => {
    await requireSessionForAction();
    const account = await getAccount(accountId);
    if (!account) throw new UserError("That account no longer exists.");
    const balance = parseAmount(statementBalance, account.currency);
    if (balance === null) throw new UserError("That balance doesn't look right.");
    const result = await reconcile(accountId, statementDate, balance);
    refresh();
    return {
      matched: result.matched,
      difference: result.difference.toString(),
      cleared: result.cleared.toString(),
      updated: result.matched ? result.updated : 0,
    };
  });
}

export async function deleteReceiptAction(id: string) {
  return guard(async () => {
    await requireSessionForAction();
    await deleteReceipt(z.string().min(1).parse(id));
    refresh();
  });
}

/** Lets the client check (and prompt for) a fresh identity check before starting a download. */
export async function exportGateAction() {
  return guard(async () => {
    await requireFreshAuth();
  });
}
