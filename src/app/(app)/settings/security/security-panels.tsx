"use client";

import { Fingerprint, KeyRound, LifeBuoy, Monitor, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useReauth } from "@/components/app/reauth";
import { FormError } from "@/components/auth/auth-frame";
import { RecoveryCodesList } from "@/components/auth/recovery-codes";
import { TotpEnrol } from "@/components/auth/totp-enrol";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { authErrorMessage, authPost } from "@/lib/auth-client";
import { guessDeviceName, passkeyRegister } from "@/lib/passkey-client";
import {
  removePasskey,
  removeTotp,
  renamePasskey,
  revokeOtherSessionsAction,
  revokeSessionAction,
  setIdleTimeout,
  setPreference,
} from "./actions";

type Result = { ok: boolean; error?: string };

const ERRORS = new Set([
  "invalid",
  "too_many_attempts",
  "expired",
  "network",
  "reauth_required",
  "not_verified",
]);
const message = (r: Result) =>
  r.error && !ERRORS.has(r.error) && r.error !== "failed"
    ? r.error === "already_registered"
      ? "This device already has a passkey for Ledger."
      : r.error
    : authErrorMessage({ error: r.error ?? "failed" });

/** Runs a sensitive action with the re-auth prompt, tracks busy/error state and refreshes data. */
function useSensitive() {
  const { withReauth } = useReauth();
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (action: () => Promise<Result>, onOk?: () => void) =>
    startTransition(async () => {
      setError(null);
      const res = await withReauth(action);
      if (res.ok) {
        onOk?.();
        router.refresh();
      } else if (res.error !== "cancelled" && res.error !== "reauth_required") {
        setError(message(res));
      }
    });

  return { busy, error, run };
}

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
        new Date(iso),
      )
    : "never";

export type PasskeyView = {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export function PasskeysPanel({ passkeys }: { passkeys: PasskeyView[] }) {
  const { busy, error, run } = useSensitive();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(guessDeviceName);
  const [renaming, setRenaming] = useState<PasskeyView | null>(null);
  const [newName, setNewName] = useState("");

  return (
    <Card>
      <ul className="divide-border divide-y">
        {passkeys.length === 0 && (
          <li className="text-muted p-4 text-sm">No passkeys yet. Add one to unlock with a tap.</li>
        )}
        {passkeys.map((p) => (
          <li key={p.id} className="flex items-center gap-3 p-4">
            <Fingerprint className="text-accent-text size-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{p.name}</p>
              <p className="text-muted text-xs">
                Added {when(p.createdAt)} · last used {when(p.lastUsedAt)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Rename ${p.name}`}
              onClick={() => {
                setRenaming(p);
                setNewName(p.name);
              }}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${p.name}`}
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Remove the passkey “${p.name}”?`))
                  run(() => removePasskey(p.id));
              }}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <div className="border-border border-t p-4">
        <Button variant="secondary" onClick={() => setAdding(true)}>
          Add a passkey
        </Button>
        <FormError message={error} />
      </div>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent
          title="Add a passkey"
          description="Do this on the device you want to unlock with."
        >
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(
                () => passkeyRegister(name),
                () => setAdding(false),
              );
            }}
          >
            <Label htmlFor="new-passkey-name">Name for this device</Label>
            <Input
              id="new-passkey-name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" size="lg" disabled={busy}>
              <Fingerprint /> Create passkey
            </Button>
            <FormError message={error} />
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={renaming !== null} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent title="Rename passkey">
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (renaming)
                run(
                  () => renamePasskey(renaming.id, newName),
                  () => setRenaming(null),
                );
            }}
          >
            <Label htmlFor="rename-passkey">Name</Label>
            <Input
              id="rename-passkey"
              value={newName}
              maxLength={60}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Button type="submit" disabled={busy || newName.trim().length === 0}>
              Save
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function TotpPanel({ enabled }: { enabled: boolean }) {
  const { withReauth } = useReauth();
  const { busy, error, run } = useSensitive();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  // Enrolment endpoints need a fresh identity check; ask before showing the QR dialog.
  async function begin() {
    setGateError(null);
    const res = await withReauth(async () => {
      const r = await authPost("reauth-check");
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    });
    if (res.ok) setOpen(true);
    else if (res.error !== "reauth_required")
      setGateError(authErrorMessage({ error: res.error ?? "" }));
  }

  return (
    <Card className="flex flex-wrap items-center gap-3 p-4">
      <KeyRound className="text-accent-text size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">Authenticator app</p>
        <p className="text-muted text-xs">
          {enabled ? "On — 6-digit codes work as a backup way in." : "Off"}
        </p>
      </div>
      <Button variant="secondary" size="sm" onClick={begin}>
        {enabled ? "Replace" : "Set up"}
      </Button>
      {enabled && (
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Turn off authenticator codes?")) run(removeTotp);
          }}
        >
          Turn off
        </Button>
      )}
      <div className="basis-full empty:hidden">
        {(error || gateError) && <FormError message={error ?? gateError} />}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title="Authenticator app"
          description="Scan with 2FAS, Aegis, Google Authenticator or 1Password. The old code stops working once you confirm."
        >
          <TotpEnrol
            startLabel="Show QR code"
            onDone={() => {
              setOpen(false);
              router.refresh();
            }}
          />
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function RecoveryPanel({ remaining }: { remaining: number }) {
  const { busy, error, run } = useSensitive();
  const [codes, setCodes] = useState<string[] | null>(null);

  return (
    <Card className="flex flex-wrap items-center gap-3 p-4">
      <LifeBuoy className="text-accent-text size-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">Recovery codes</p>
        <p className={`text-xs ${remaining <= 3 ? "text-warning" : "text-muted"}`}>
          {remaining} of 10 unused
        </p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => {
          if (!window.confirm("Create 10 new codes? The old ones stop working immediately."))
            return;
          run(async () => {
            const res = await authPost<{ codes: string[] }>("recovery-generate");
            if (res.ok) setCodes(res.codes);
            return res;
          });
        }}
      >
        Regenerate
      </Button>
      <div className="basis-full empty:hidden">{error && <FormError message={error} />}</div>
      <Dialog open={codes !== null} onOpenChange={(o) => !o && setCodes(null)}>
        <DialogContent
          title="Your new recovery codes"
          description="Shown once. Save them in your password manager or print them."
        >
          {codes && <RecoveryCodesList codes={codes} />}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export type SessionView = {
  id: string;
  current: boolean;
  method: string;
  device: string;
  createdAt: string;
  lastSeenAt: string;
};

export function SessionsPanel({ sessions }: { sessions: SessionView[] }) {
  const { busy, error, run } = useSensitive();
  return (
    <Card>
      <ul className="divide-border divide-y">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 p-4">
            <Monitor className="text-accent-text size-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">
                {s.device}
                {s.current && (
                  <span className="bg-positive/15 text-positive ml-2 rounded-full px-2 py-0.5 text-xs">
                    this device
                  </span>
                )}
              </p>
              <p className="text-muted text-xs">
                Signed in {when(s.createdAt)} with {s.method} · active {when(s.lastSeenAt)}
              </p>
            </div>
            {!s.current && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => run(() => revokeSessionAction(s.id))}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
      {sessions.length > 1 && (
        <div className="border-border border-t p-4">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => run(revokeOtherSessionsAction)}
          >
            Sign out all other devices
          </Button>
        </div>
      )}
      {error && (
        <div className="px-4 pb-3">
          <FormError message={error} />
        </div>
      )}
    </Card>
  );
}

export function PreferencesPanel({
  theme,
  privacy,
  idleMinutes,
}: {
  theme: "dark" | "light";
  privacy: boolean;
  idleMinutes: number;
}) {
  const { busy, run } = useSensitive();
  const row = "flex items-center justify-between gap-4 p-4";
  const select = "h-10 rounded-lg border border-border bg-bg px-3 text-sm";
  return (
    <Card className="divide-border divide-y">
      <div className={row}>
        <Label htmlFor="pref-theme" className="text-text">
          Appearance
        </Label>
        <select
          id="pref-theme"
          className={select}
          value={theme}
          disabled={busy}
          onChange={(e) => run(() => setPreference("theme", e.target.value))}
        >
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
      </div>
      <div className={row}>
        <div>
          <Label htmlFor="pref-privacy" className="text-text">
            Privacy mode
          </Label>
          <p className="text-muted text-xs">Blur every amount until you tap it.</p>
        </div>
        <input
          id="pref-privacy"
          type="checkbox"
          role="switch"
          className="size-5 accent-(--accent)"
          checked={privacy}
          disabled={busy}
          onChange={(e) => run(() => setPreference("privacy", e.target.checked ? "on" : "off"))}
        />
      </div>
      <div className={row}>
        <div>
          <Label htmlFor="pref-idle" className="text-text">
            Auto-lock
          </Label>
          <p className="text-muted text-xs">Lock after this long without activity.</p>
        </div>
        <select
          id="pref-idle"
          className={select}
          value={idleMinutes}
          disabled={busy}
          onChange={(e) => run(() => setIdleTimeout(Number(e.target.value)))}
        >
          {[5, 10, 15, 30, 60].map((m) => (
            <option key={m} value={m}>
              {m} minutes
            </option>
          ))}
        </select>
      </div>
    </Card>
  );
}
