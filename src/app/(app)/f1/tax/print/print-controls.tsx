"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The app's navigation is hidden in print by the shell itself, so only the pack prints. */
export function PrintControls() {
  return (
    <Button onClick={() => window.print()}>
      <Printer /> Print or save as PDF
    </Button>
  );
}
