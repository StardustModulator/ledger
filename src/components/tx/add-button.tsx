"use client";

import { Plus } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useAddTransaction } from "./add-transaction";

export function AddButton({
  label = "Add",
  accountId,
  ...props
}: { label?: string; accountId?: string } & ButtonProps) {
  const openAdd = useAddTransaction();
  return (
    <Button {...props} onClick={() => openAdd({ accountId })}>
      <Plus /> {label}
    </Button>
  );
}
