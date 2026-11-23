"use server";

import { revalidatePath } from "next/cache";
import type { Mapping } from "@/lib/statement";
import { guard } from "@/server/action";
import { requireSessionForAction } from "@/server/auth/session";
import {
  commitImport,
  previewImport,
  saveImportProfile,
  undoImport,
  type ImportRow,
} from "@/server/data/import";

export async function previewImportAction(accountId: string, rows: ImportRow[]) {
  return guard(async () => {
    await requireSessionForAction();
    return { preview: await previewImport(accountId, rows) };
  });
}

export async function commitImportAction(args: {
  accountId: string;
  rows: ImportRow[];
  selected: number[];
  source: "csv" | "pdf" | "ofx";
  profileId: string | null;
  fileSha256: string;
}) {
  return guard(async () => {
    await requireSessionForAction();
    const result = await commitImport(args);
    revalidatePath("/", "layout");
    return result;
  });
}

export async function undoImportAction(batchId: string) {
  return guard(async () => {
    await requireSessionForAction();
    const count = await undoImport(batchId);
    revalidatePath("/", "layout");
    return { count };
  });
}

export async function saveImportProfileAction(bankName: string, mapping: Mapping) {
  return guard(async () => {
    await requireSessionForAction();
    await saveImportProfile(bankName, mapping);
    revalidatePath("/import");
  });
}
