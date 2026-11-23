"use client";

import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Friendly fallback when a screen fails to load. No technical details are shown. */
export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-card border-border flex flex-col items-center border px-6 py-12 text-center"
    >
      <h1 className="text-lg font-semibold">Something went wrong on this screen</h1>
      <p className="text-muted mt-1 max-w-xs text-sm">
        Your data is safe. This is usually a brief connection hiccup — try again.
      </p>
      <Button className="mt-5" onClick={reset}>
        <RotateCw /> Try again
      </Button>
    </div>
  );
}
