"use client";

import { createContext, useContext } from "react";

export type LedgerData = {
  accounts: { id: string; name: string; currency: string; type: string; aliases: string[] }[];
  /** Most likely payees right now (by time of day), for one-tap chips. */
  suggestions: { payee: string; categoryId: string | null; accountId: string }[];
  groups: {
    id: string;
    name: string;
    isIncome: boolean;
    categories: { id: string; name: string }[];
  }[];
  payees: { name: string; defaultCategoryId: string | null }[];
  tags: string[];
  /** Today's date in the user's time zone. */
  today: string;
  baseCurrency: string;
};

const Ctx = createContext<LedgerData | null>(null);

/** Reference data every form needs (accounts, categories, payees), loaded once in the app layout. */
export function LedgerDataProvider({
  value,
  children,
}: {
  value: LedgerData;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLedgerData(): LedgerData {
  const value = useContext(Ctx);
  if (!value) throw new Error("useLedgerData must be used inside <LedgerDataProvider>");
  return value;
}
