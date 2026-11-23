"use client";

import { Check, Fingerprint } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { authErrorMessage, authPost } from "@/lib/auth-client";
import { guessDeviceName, passkeyRegister } from "@/lib/passkey-client";
import { AuthFrame, FormError } from "./auth-frame";
import { RecoveryCodesList } from "./recovery-codes";
import { TotpEnrol } from "./totp-enrol";

type Step = "token" | "passkey" | "totp" | "recovery" | "profile";
const ORDER: Step[] = ["token", "passkey", "totp", "recovery", "profile"];

const COPY: Record<Step, { title: string; subtitle: string }> = {
  token: {
    title: "Set up Ledger",
    subtitle:
      "Enter the one-time setup token to begin. This screen disappears for good once setup is done.",
  },
  passkey: {
    title: "Create a passkey",
    subtitle:
      "A passkey lets you unlock with Face ID, fingerprint or your device PIN. Nothing to remember, nothing to phish.",
  },
  totp: {
    title: "Add an authenticator app",
    subtitle:
      "Your backup way in. Scan the QR code with 2FAS, Aegis, Google Authenticator or 1Password.",
  },
  recovery: {
    title: "Save your recovery codes",
    subtitle:
      "If you lose both your passkey and your authenticator app, these are the only way back in. They are shown once.",
  },
  profile: {
    title: "Almost done",
    subtitle: "A few preferences. You can change all of them later in Settings.",
  },
};

export function SetupWizard() {
  const [step, setStep] = useState<Step>("token");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [token, setToken] = useState("");
  const [deviceName, setDeviceName] = useState(guessDeviceName);
  const [hasPasskey, setHasPasskey] = useState(false);
  const [hasTotp, setHasTotp] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [baseCurrency, setBaseCurrency] = useState<"USD" | "INR">("USD");
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
  );

  const go = (next: Step) => {
    setError(null);
    setStep(next);
  };

  async function run<T>(fn: () => Promise<({ ok: true } & T) | { ok: false; error: string }>) {
    setBusy(true);
    setError(null);
    const res = await fn();
    setBusy(false);
    if (!res.ok && res.error !== "cancelled") setError(authErrorMessage(res));
    return res;
  }

  const { title, subtitle } = COPY[step];
  const index = ORDER.indexOf(step);

  return (
    <AuthFrame title={title} subtitle={subtitle}>
      <ol aria-label="Setup progress" className="-mt-2 mb-2 flex gap-1.5">
        {ORDER.map((s, i) => (
          <li
            key={s}
            aria-current={i === index ? "step" : undefined}
            className={`h-1 flex-1 rounded-full ${i <= index ? "bg-accent" : "bg-border"}`}
          >
            <span className="sr-only">
              Step {i + 1} of {ORDER.length}
            </span>
          </li>
        ))}
      </ol>

      {step === "token" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await run(() => authPost("setup-start", { token }));
            if (res.ok) go("passkey");
          }}
        >
          <Label htmlFor="setup-token">Setup token</Label>
          <Input
            id="setup-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            disabled={busy}
          />
          <Button type="submit" size="lg" disabled={busy || token.length === 0}>
            Continue
          </Button>
        </form>
      )}

      {step === "passkey" && (
        <div className="flex flex-col gap-3">
          {hasPasskey ? (
            <p className="rounded-card border-border bg-surface flex items-center gap-2 border p-4 text-sm">
              <Check className="text-positive size-4" /> Passkey saved on this device.
            </p>
          ) : (
            <>
              <Label htmlFor="device-name">Name for this device</Label>
              <Input
                id="device-name"
                value={deviceName}
                maxLength={60}
                onChange={(e) => setDeviceName(e.target.value)}
                disabled={busy}
              />
              <Button
                size="lg"
                disabled={busy}
                onClick={async () => {
                  const res = await run(() => passkeyRegister(deviceName));
                  if (res.ok) setHasPasskey(true);
                }}
              >
                <Fingerprint /> Create passkey
              </Button>
            </>
          )}
          <Button variant={hasPasskey ? "primary" : "ghost"} size="lg" onClick={() => go("totp")}>
            {hasPasskey ? "Continue" : "Skip — use an authenticator app only"}
          </Button>
        </div>
      )}

      {step === "totp" &&
        (hasTotp ? (
          <div className="flex flex-col gap-3">
            <p className="rounded-card border-border bg-surface flex items-center gap-2 border p-4 text-sm">
              <Check className="text-positive size-4" /> Authenticator app connected.
            </p>
            <Button size="lg" onClick={() => go("recovery")}>
              Continue
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <TotpEnrol startLabel="Show QR code" onDone={() => setHasTotp(true)} />
            {hasPasskey && (
              <Button variant="ghost" onClick={() => go("recovery")}>
                Skip for now
              </Button>
            )}
          </div>
        ))}

      {step === "recovery" && (
        <div className="flex flex-col gap-4">
          {codes ? (
            <>
              <RecoveryCodesList codes={codes} />
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 accent-(--accent)"
                  checked={saved}
                  onChange={(e) => setSaved(e.target.checked)}
                />
                <span>I saved these codes in my password manager or printed them.</span>
              </label>
              <Button size="lg" disabled={!saved} onClick={() => go("profile")}>
                Continue
              </Button>
            </>
          ) : (
            <Button
              size="lg"
              disabled={busy}
              onClick={async () => {
                const res = await run(() => authPost<{ codes: string[] }>("recovery-generate"));
                if (res.ok) setCodes(res.codes);
              }}
            >
              Show my recovery codes
            </Button>
          )}
        </div>
      )}

      {step === "profile" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await run(() =>
              authPost("setup-complete", {
                savedRecoveryCodes: true,
                displayName,
                baseCurrency,
                timezone,
              }),
            );
            if (res.ok) window.location.replace("/");
          }}
        >
          <Label htmlFor="display-name">What should I call you?</Label>
          <Input
            id="display-name"
            autoComplete="given-name"
            maxLength={60}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <fieldset className="mt-2">
            <legend className="text-muted text-sm font-medium">Base currency</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(["USD", "INR"] as const).map((c) => (
                <label
                  key={c}
                  className="border-border has-checked:border-accent has-checked:bg-accent/15 has-focus-visible:ring-accent flex h-11 cursor-pointer items-center justify-center rounded-xl border text-sm font-medium has-focus-visible:ring-2"
                >
                  <input
                    type="radio"
                    name="baseCurrency"
                    value={c}
                    className="sr-only"
                    checked={baseCurrency === c}
                    onChange={() => setBaseCurrency(c)}
                  />
                  {c === "USD" ? "$ US dollar" : "₹ Indian rupee"}
                </label>
              ))}
            </div>
          </fieldset>
          <Label htmlFor="timezone" className="mt-2">
            Time zone
          </Label>
          <select
            id="timezone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="border-border bg-bg h-11 rounded-xl border px-3 text-base"
          >
            {[...new Set([timezone, "Asia/Kolkata", "America/New_York"])].map((tz) => (
              <option key={tz} value={tz}>
                {tz.replace("_", " ")}
              </option>
            ))}
          </select>
          <Button type="submit" size="lg" className="mt-2" disabled={busy}>
            Finish setup
          </Button>
        </form>
      )}

      <FormError message={error} />
    </AuthFrame>
  );
}
