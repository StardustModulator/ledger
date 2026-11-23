"use client";

import { Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/cn";

const QUICK: { label: string; token: string }[] = [
  { label: "Uncategorised", token: "is:uncategorized" },
  { label: "This month", token: "date:month" },
  { label: "Last month", token: "date:lastmonth" },
  { label: "Pending", token: "status:pending" },
  { label: "Income", token: "is:income" },
  { label: "Transfers", token: "is:transfer" },
  { label: "INR", token: "currency:inr" },
  { label: "USD", token: "currency:usd" },
];

/** Search box + one-tap filter chips. The query lives in the URL (?q=) so it can be bookmarked. */
export function SearchBar() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const current = params.get("q") ?? "";
  const [value, setValue] = useState(current);
  // When the URL changes from outside (back button, a link), follow it — unless the user is mid-typing.
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    if (value === seen) setValue(current);
  }
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const apply = (q: string) => {
    setValue(q);
    startTransition(() => {
      const next = new URLSearchParams(params);
      if (q.trim()) next.set("q", q.trim());
      else next.delete("q");
      next.delete("n");
      router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
    });
  };

  // "/" focuses the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "/" || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tokens = value.split(/\s+/).filter(Boolean);
  const toggle = (token: string) =>
    apply(
      tokens.includes(token)
        ? tokens.filter((t) => t !== token).join(" ")
        : [...tokens, token].join(" "),
    );

  return (
    <div className="mb-4">
      <form
        role="search"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          apply(value);
        }}
      >
        <Search
          className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          ref={input}
          type="search"
          enterKeyHint="search"
          aria-label="Search transactions"
          placeholder="Search — try  chai >20  or  category:groceries"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => value !== current && apply(value)}
          className={cn(
            "pr-10 pl-9 [&::-webkit-search-cancel-button]:hidden",
            pending && "opacity-70",
          )}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => apply("")}
            className="text-muted hover:bg-elevated hover:text-text absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-full"
          >
            <X className="size-4" />
          </button>
        )}
      </form>
      <div className="-mx-4 mt-3 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 pb-1">
        {QUICK.map((chip) => {
          const active = tokens.includes(chip.token);
          return (
            <button
              key={chip.token}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(chip.token)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-accent bg-accent/15 text-accent-text"
                  : "border-border text-muted hover:text-text",
              )}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
