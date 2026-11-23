import { Card } from "@/components/ui/card";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div>
        <p className="text-muted text-sm">Ledger</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">Project scaffold is up.</h1>
      </div>
      <Card className="p-5">
        <p className="text-muted text-sm">Left to spend</p>
        <p className="num mt-1 text-4xl font-semibold">$0.00</p>
        <div className="mt-4 flex gap-2 text-xs">
          <span className="bg-inr/15 text-inr rounded-full px-2.5 py-1 font-medium">INR</span>
          <span className="bg-usd/15 text-usd rounded-full px-2.5 py-1 font-medium">USD</span>
        </div>
      </Card>
    </main>
  );
}
