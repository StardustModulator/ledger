"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { authErrorMessage, authPost } from "@/lib/auth-client";
import { FormError } from "./auth-frame";
import { CodeInput } from "./code-input";

type Pending = { secret: string; qr: string };

/** Shows a QR code for an authenticator app and confirms the first code. Used in setup and settings. */
export function TotpEnrol({ onDone, startLabel }: { onDone: () => void; startLabel: string }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const res = await authPost<Pending>("totp-start");
    setBusy(false);
    if (res.ok) setPending({ secret: res.secret, qr: res.qr });
    else setError(authErrorMessage(res));
  }

  async function confirm(value: string) {
    setBusy(true);
    setError(null);
    const res = await authPost("totp-confirm", { code: value });
    setBusy(false);
    if (res.ok) onDone();
    else {
      setCode("");
      setError(authErrorMessage(res));
    }
  }

  if (!pending) {
    return (
      <div className="flex flex-col gap-3">
        <Button size="lg" disabled={busy} onClick={start}>
          {startLabel}
        </Button>
        <FormError message={error} />
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void confirm(code);
      }}
    >
      <div className="rounded-card self-center bg-white p-3">
        <Image
          src={pending.qr}
          alt="QR code to scan with your authenticator app"
          width={220}
          height={220}
          unoptimized
        />
      </div>
      <details className="text-muted text-sm">
        <summary className="cursor-pointer">Can&apos;t scan? Enter the key by hand</summary>
        <code className="bg-elevated text-text mt-2 block rounded-lg p-3 font-mono text-xs break-all select-all">
          {pending.secret}
        </code>
      </details>
      <div className="flex flex-col gap-2">
        <Label htmlFor="totp-confirm">Enter the 6-digit code the app shows</Label>
        <CodeInput
          id="totp-confirm"
          value={code}
          onChange={setCode}
          disabled={busy}
          onComplete={confirm}
        />
      </div>
      <Button type="submit" size="lg" disabled={busy || code.length !== 6}>
        Confirm code
      </Button>
      <FormError message={error} />
    </form>
  );
}
