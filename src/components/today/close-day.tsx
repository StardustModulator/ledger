"use client";

import { Check, Flame } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { checkinAction } from "@/app/(app)/transactions/actions";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";

const PIECES = Array.from({ length: 16 }, (_, i) => i);
const COLORS = ["var(--accent)", "var(--positive)", "var(--warning)", "var(--usd)", "var(--inr)"];

/** A small, quiet burst. The global reduced-motion rule turns it into a no-op. */
function Confetti() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-visible">
      {PIECES.map((i) => (
        <span
          key={i}
          className="absolute top-1/2 left-1/2 size-1.5 animate-[confetti_900ms_ease-out_forwards] rounded-sm"
          style={
            {
              background: COLORS[i % COLORS.length],
              "--dx": `${Math.cos((i / PIECES.length) * Math.PI * 2) * (60 + (i % 4) * 18)}px`,
              "--dy": `${Math.sin((i / PIECES.length) * Math.PI * 2) * (40 + (i % 3) * 16) - 30}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </span>
  );
}

export function StreakPill({ streak }: { streak: number }) {
  if (streak === 0) return null;
  return (
    <span className="bg-warning/15 text-warning inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold">
      <Flame className="size-4" aria-hidden />
      <span className="num">{streak}</span>
      <span className="sr-only">day streak</span>
    </span>
  );
}

/** "Nothing else today": closes the day and bumps the streak. */
export function CloseDay({ done, streak }: { done: boolean; streak: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [celebrate, setCelebrate] = useState(false);

  if (done && !celebrate) {
    return (
      <p className="border-border text-muted flex items-center justify-center gap-2 rounded-xl border py-3 text-sm">
        <Check className="text-positive size-4" /> Day closed · {streak}-day streak
      </p>
    );
  }
  return (
    <div className="relative">
      {celebrate && <Confetti />}
      <Button
        variant="secondary"
        size="lg"
        className="w-full"
        disabled={pending || celebrate}
        onClick={() =>
          startTransition(async () => {
            const res = await checkinAction();
            if (!res.ok) return toast(res.error, { tone: "error" });
            setCelebrate(true);
            toast(
              res.streak > 1
                ? `Day closed — ${res.streak} days in a row`
                : "Day closed. See you tomorrow",
            );
            router.refresh();
            window.setTimeout(() => setCelebrate(false), 1200);
          })
        }
      >
        <Check /> {celebrate ? "Done" : "Nothing else today"}
      </Button>
    </div>
  );
}
