"use client";

import { Archive, ArchiveRestore, Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import type { CategoryGroupView } from "@/server/data/categories";
import { addCategory, addGroup, editCategory, renameGroupAction } from "./actions";

type Editing =
  | { kind: "new-group" }
  | { kind: "group"; id: string; name: string }
  | { kind: "new-category"; groupId: string }
  | { kind: "category"; id: string; name: string; groupId: string };

export function CategoryEditor({ groups }: { groups: CategoryGroupView[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [name, setName] = useState("");
  const [groupId, setGroupId] = useState("");
  const [isIncome, setIsIncome] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (e: Editing) => {
    setError(null);
    setName("name" in e ? e.name : "");
    setGroupId("groupId" in e ? e.groupId : "");
    setIsIncome(false);
    setEditing(e);
  };

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, message: string) =>
    startTransition(async () => {
      const res = await action();
      if (!res.ok) return setError(res.error ?? "Something went wrong");
      setEditing(null);
      toast(message);
      router.refresh();
    });

  function submit() {
    if (!editing) return;
    if (editing.kind === "new-group") run(() => addGroup(name, isIncome), "Group added");
    else if (editing.kind === "group")
      run(() => renameGroupAction(editing.id, name), "Group renamed");
    else if (editing.kind === "new-category")
      run(() => addCategory(editing.groupId, name), "Category added");
    else run(() => editCategory(editing.id, { name, groupId }), "Category saved");
  }

  const titles: Record<Editing["kind"], string> = {
    "new-group": "New group",
    group: "Rename group",
    "new-category": "New category",
    category: "Edit category",
  };

  return (
    <>
      <div className="flex flex-col gap-4">
        {groups.map((g) => (
          <Card key={g.id} className="overflow-hidden">
            <div className="border-border bg-elevated/50 flex items-center gap-2 border-b py-1.5 pr-2 pl-4">
              <h2 className="flex-1 font-semibold">
                {g.name}
                {g.isIncome && (
                  <span className="text-positive ml-2 text-xs font-normal">income</span>
                )}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Rename group ${g.name}`}
                onClick={() => open({ kind: "group", id: g.id, name: g.name })}
              >
                <Pencil />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Add category to ${g.name}`}
                onClick={() => open({ kind: "new-category", groupId: g.id })}
              >
                <Plus />
              </Button>
            </div>
            <ul className="divide-border divide-y">
              {g.categories.length === 0 && (
                <li className="text-muted px-4 py-3 text-sm">No categories yet.</li>
              )}
              {g.categories.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-1 pr-2 pl-4">
                  <span
                    className={`flex-1 text-sm ${c.isArchived ? "text-muted line-through" : ""}`}
                  >
                    {c.name}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${c.name}`}
                    onClick={() =>
                      open({ kind: "category", id: c.id, name: c.name, groupId: g.id })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={pending}
                    aria-label={c.isArchived ? `Restore ${c.name}` : `Archive ${c.name}`}
                    onClick={() =>
                      run(
                        () => editCategory(c.id, { isArchived: !c.isArchived }),
                        c.isArchived ? "Category restored" : "Category archived",
                      )
                    }
                  >
                    {c.isArchived ? <ArchiveRestore /> : <Archive />}
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        ))}
        <Button variant="secondary" onClick={() => open({ kind: "new-group" })}>
          <Plus /> New group
        </Button>
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent title={editing ? titles[editing.kind] : ""}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Field label="Name" htmlFor="cat-name">
              <Input
                id="cat-name"
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            {editing?.kind === "category" && (
              <Field label="Group" htmlFor="cat-group">
                <Select id="cat-group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {editing?.kind === "new-group" && (
              <label className="flex items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-(--accent)"
                  checked={isIncome}
                  onChange={(e) => setIsIncome(e.target.checked)}
                />
                This group is for income
              </label>
            )}
            <FormError message={error} />
            <Button type="submit" size="lg" disabled={pending}>
              Save
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
