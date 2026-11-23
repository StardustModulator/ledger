"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

/** A money figure that counts up to its value when it changes (skipped for reduced motion). */
export function RollingMoney({
  minor,
  currency,
  className,
}: {
  minor: bigint;
  currency: string;
  className?: string;
}) {
  const target = Number(minor);
  const [shown, setShown] = useState(target);
  const from = useRef(target);

  useEffect(() => {
    const start = from.current;
    from.current = target;
    if (start === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return void setShown(target);
    }
    const began = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - began) / 450);
      const eased = 1 - (1 - p) ** 3;
      setShown(Math.round(start + (target - start) * eased));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return (
    <span className={cn("num", className)}>
      <span aria-hidden>{formatMoney(BigInt(shown), currency)}</span>
      <span className="sr-only">{formatMoney(minor, currency)}</span>
    </span>
  );
}
