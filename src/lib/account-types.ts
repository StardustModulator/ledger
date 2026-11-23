export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  checking: "Checking",
  savings: "Savings",
  credit_card: "Credit card",
  cash: "Cash",
  wallet: "Wallet / UPI",
  forex_card: "Forex card",
  investment: "Investment / FD",
  loan: "Loan",
  asset: "Asset",
  liability: "Other liability",
};

export const isDebtType = (type: string) =>
  type === "credit_card" || type === "loan" || type === "liability";
export const COUNTRY_LABELS: Record<string, string> = { IN: "India", US: "United States" };
