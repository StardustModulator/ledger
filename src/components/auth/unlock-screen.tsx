"use client";

import { Fingerprint, KeyRound, LifeBuoy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { authErrorMessage, authPost, type AuthResponse } from "@/lib/auth-client";
import { passkeySignIn } from "@/lib/passkey-client";
import { AuthFrame, FormError } from "./auth-frame";
import { CodeInput } from "./code-input";

type Mode = "passkey" | "totp" | "recovery";

export function UnlockScreen() {
  const [mode, setMode] = useState<Mode>("passkey");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");

  async function finish(run: () => Promise<AuthResponse>) {
    setBusy(true);
    setError(null);
    const result = await run();
    if (result.ok) {
      window.location.replace("/");
      return;
    }
    setBusy(false);
    setCode("");
    if (result.error !== "cancelled") setError(authErrorMessage(result));
  }

  const switchTo = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  return (
    <AuthFrame title="Ledger" subtitle="Unlock to continue.">
      {mode === "passkey" && (
        <Button size="lg" disabled={busy} onClick={() => finish(passkeySignIn)}>
          <Fingerprint /> Unlock with passkey
        </Button>
      )}

      {mode === "totp" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void finish(() => authPost("totp", { code }));
          }}
        >
          <Label htmlFor="code">Code from your authenticator app</Label>
          <CodeInput
            value={code}
            onChange={setCode}
            disabled={busy}
            onComplete={(v) => finish(() => authPost("totp", { code: v }))}
          />
          <Button type="submit" size="lg" disabled={busy || code.length !== 6}>
            Unlock
          </Button>
        </form>
      )}

      {mode === "recovery" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void finish(() => authPost("recovery", { code: recovery }));
          }}
        >
          <Label htmlFor="recovery">Recovery code</Label>
          <Input
            id="recovery"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXXX-XXXXX"
            value={recovery}
            disabled={busy}
            onChange={(e) => setRecovery(e.target.value)}
            className="num text-center tracking-widest"
          />
          <p className="text-muted text-xs">Each recovery code works once.</p>
          <Button type="submit" size="lg" disabled={busy || recovery.trim().length < 10}>
            Unlock
          </Button>
        </form>
      )}

      <FormError message={error} />

      <div className="flex flex-col items-start gap-1">
        {mode !== "passkey" && (
          <Button variant="link" size="sm" className="px-0" onClick={() => switchTo("passkey")}>
            <Fingerprint /> Use a passkey
          </Button>
        )}
        {mode !== "totp" && (
          <Button variant="link" size="sm" className="px-0" onClick={() => switchTo("totp")}>
            <KeyRound /> Use authenticator code
          </Button>
        )}
        {mode !== "recovery" && (
          <Button variant="link" size="sm" className="px-0" onClick={() => switchTo("recovery")}>
            <LifeBuoy /> Use a recovery code
          </Button>
        )}
      </div>
    </AuthFrame>
  );
}
