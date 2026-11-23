"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as RadixDialog } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAddTransaction } from "@/components/tx/add-transaction";
import { cn } from "@/lib/cn";
import { useLedgerData } from "./ledger-data";

type Command = { id: string; label: string; hint?: string; keywords?: string; run: () => void };

const PAGES: [string, string, string][] = [
  ["/", "Today", "g d"],
  ["/transactions", "Transactions", "g t"],
  ["/budget", "Budget", "g b"],
  ["/reports", "Reports", "g r"],
  ["/accounts", "Accounts", "g a"],
  ["/recurring", "Recurring & bills", ""],
  ["/goals", "Goals", ""],
  ["/f1", "F-1 Hub", "g f"],
  ["/import", "Import a statement", ""],
  ["/settings", "Settings", "g s"],
  ["/settings/security", "Security settings", ""],
  ["/settings/data", "Data & backups", ""],
];

/**
 * ⌘K / Ctrl+K: jump anywhere, open an account, add a transaction or search.
 * Also provides the "g then letter" shortcuts (g t = transactions, g b = budget…).
 */
export function CommandPalette() {
  const router = useRouter();
  const openAdd = useAddTransaction();
  const { accounts } = useLedgerData();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const pendingG = useRef(0);

  const commands = useMemo<Command[]>(() => {
    const go = (href: string) => () => router.push(href);
    const base: Command[] = [
      {
        id: "add",
        label: "Add transaction",
        hint: "n",
        keywords: "new expense income",
        run: () => openAdd(),
      },
      {
        id: "transfer",
        label: "Add transfer",
        keywords: "move money",
        run: () => openAdd({ kind: "transfer" }),
      },
      ...PAGES.map(([href, label, hint]) => ({
        id: href,
        label: `Go to ${label}`,
        hint,
        run: go(href),
      })),
      ...accounts.map((a) => ({
        id: `account-${a.id}`,
        label: `Open ${a.name}`,
        keywords: `account ${a.currency} ${a.aliases.join(" ")}`,
        run: go(`/accounts/${a.id}`),
      })),
    ];
    const q = query.trim().toLowerCase();
    const matches = q
      ? base.filter((c) => `${c.label} ${c.keywords ?? ""}`.toLowerCase().includes(q))
      : base;
    return q
      ? [
          ...matches,
          {
            id: "search",
            label: `Search transactions for “${query.trim()}”`,
            run: go(`/transactions?q=${encodeURIComponent(query.trim())}`),
          },
        ]
      : matches;
  }, [accounts, openAdd, query, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuery("");
        setActive(0);
        setOpen((o) => !o);
        return;
      }
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === "g") {
        pendingG.current = Date.now();
        return;
      }
      if (Date.now() - pendingG.current < 1200) {
        pendingG.current = 0;
        const target = PAGES.find(([, , hint]) => hint === `g ${e.key}`);
        if (target) {
          e.preventDefault();
          router.push(target[0]);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    setOpen(false);
    command.run();
  };
  const current = Math.min(active, Math.max(0, commands.length - 1));

  return (
    <RadixDialog.Root open={open} onOpenChange={setOpen}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <RadixDialog.Content
          aria-describedby={undefined}
          className="rounded-sheet border-border bg-surface shadow-card fixed top-[12vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden border"
        >
          <RadixDialog.Title className="sr-only">Command palette</RadixDialog.Title>
          <div className="border-border flex items-center gap-3 border-b px-4">
            <Search className="text-muted size-4" aria-hidden />
            <input
              role="combobox"
              aria-expanded="true"
              aria-controls="command-list"
              aria-activedescendant={
                commands[current] ? `command-${commands[current].id}` : undefined
              }
              aria-label="Type a command or search"
              placeholder="Jump to… or search transactions"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((current + 1) % Math.max(1, commands.length));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((current - 1 + commands.length) % Math.max(1, commands.length));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  choose(commands[current]);
                }
              }}
              className="placeholder:text-muted/70 h-12 flex-1 bg-transparent text-base outline-none"
            />
          </div>
          <ul
            id="command-list"
            role="listbox"
            aria-label="Commands"
            className="max-h-[50vh] overflow-y-auto p-2"
          >
            {commands.map((c, i) => (
              <li
                key={c.id}
                id={`command-${c.id}`}
                role="option"
                aria-selected={i === current}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(c)}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm",
                  i === current ? "bg-elevated text-text" : "text-muted",
                )}
              >
                <span className="truncate">{c.label}</span>
                {c.hint && (
                  <kbd className="num bg-border shrink-0 rounded px-1.5 py-0.5 text-[11px]">
                    {c.hint}
                  </kbd>
                )}
              </li>
            ))}
          </ul>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
