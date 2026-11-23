"use client";

import { Fingerprint } from "lucide-react";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { CodeInput } from "@/components/auth/code-input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { authErrorMessage, authPost, type AuthResponse } from "@/lib/auth-client";
import { passkeySignIn } from "@/lib/passkey-client";

type Result = { ok: boolean; error?: string };
type Ctx = {
  /** Runs `action`; if the server asks for a fresh identity check, prompts and retries once. */
  withReauth: <T extends Result>(action: () => Promise<T>) => Promise<T>;
};

const ReauthContext = createContext<Ctx | null>(null);

export function useReauth(): Ctx {
  const ctx = useContext(ReauthContext);
  if (!ctx) throw new Error("useReauth must be used inside <ReauthProvider>");
  return ctx;
}

export function ReauthProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const settle = useRef<((confirmed: boolean) => void) | null>(null);

  const prompt = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        settle.current = resolve;
        setError(null);
        setCode("");
        setOpen(true);
      }),
    [],
  );

  const withReauth = useCallback<Ctx["withReauth"]>(
    async (action) => {
      const first = await action();
      if (first.ok || first.error !== "reauth_required") return first;
      if (!(await prompt())) return first;
      return action();
    },
    [prompt],
  );

  function close(confirmed: boolean) {
    setOpen(false);
    settle.current?.(confirmed);
    settle.current = null;
  }

  async function attempt(run: () => Promise<AuthResponse>) {
    setBusy(true);
    setError(null);
    const res = await run();
    setBusy(false);
    if (res.ok) close(true);
    else if (res.error !== "cancelled") {
      setCode("");
      setError(authErrorMessage(res));
    }
  }

  return (
    <ReauthContext.Provider value={{ withReauth }}>
      {children}
      <Dialog open={open} onOpenChange={(next) => !next && close(false)}>
        <DialogContent
          title="Confirm it's you"
          description="This action is sensitive, so a quick check is needed."
        >
          <div className="flex flex-col gap-4">
            <Button size="lg" disabled={busy} onClick={() => attempt(passkeySignIn)}>
              <Fingerprint /> Use passkey
            </Button>
            <div className="text-muted flex items-center gap-3 text-xs">
              <span className="bg-border h-px flex-1" /> or authenticator code
              <span className="bg-border h-px flex-1" />
            </div>
            <CodeInput
              id="reauth-code"
              value={code}
              onChange={setCode}
              disabled={busy}
              onComplete={(v) => attempt(() => authPost("totp", { code: v }))}
            />
            <FormError message={error} />
          </div>
        </DialogContent>
      </Dialog>
    </ReauthContext.Provider>
  );
}
