"use client";

import { BellRing } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { FormError } from "@/components/auth/auth-frame";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { guessDeviceName } from "@/lib/passkey-client";
import { setReminderTimeAction, subscribeAction, unsubscribeAction } from "./actions";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(base64url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

const noSubscription = () => () => {};

export function ReminderSettings({
  reminderTime,
  vapidPublicKey,
  devices,
}: {
  reminderTime: string | null;
  vapidPublicKey: string | null;
  devices: { endpoint: string; deviceName: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(reminderTime ?? "21:00");
  const [thisEndpoint, setThisEndpoint] = useState<string | null>(null);
  const supported = useSyncExternalStore(
    noSubscription,
    () => "serviceWorker" in navigator && "PushManager" in window,
    () => true,
  );

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setThisEndpoint(sub?.endpoint ?? null))
      .catch(() => {});
  }, [supported]);

  const subscribedHere = thisEndpoint !== null && devices.some((d) => d.endpoint === thisEndpoint);

  function enable() {
    setError(null);
    startTransition(async () => {
      try {
        if (!vapidPublicKey)
          return setError("Push isn't configured on the server yet (VAPID keys).");
        if ((await Notification.requestPermission()) !== "granted") {
          return setError(
            "Notifications are blocked for this app in your browser or phone settings.",
          );
        }
        const registration = await navigator.serviceWorker.ready;
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(vapidPublicKey),
        });
        const saved = await subscribeAction(subscription.toJSON(), guessDeviceName());
        if (!saved.ok) return setError(saved.error);
        if (!reminderTime) await setReminderTimeAction(time);
        setThisEndpoint(subscription.endpoint);
        toast("Reminders are on for this device");
        router.refresh();
      } catch {
        setError(
          "Couldn't turn on notifications. On iPhone, install the app to your Home Screen first.",
        );
      }
    });
  }

  function disable() {
    startTransition(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await unsubscribeAction(subscription.endpoint);
        await subscription.unsubscribe();
      }
      setThisEndpoint(null);
      toast("Reminders are off for this device");
      router.refresh();
    });
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        <BellRing className="text-accent-text mt-0.5 size-5 shrink-0" aria-hidden />
        <p className="text-muted text-sm">
          One quiet notification a day, only if you haven&apos;t closed the day yet. It never shows
          amounts.
        </p>
      </div>
      <Field label="Remind me at" htmlFor="reminder-time" hint="In your profile's time zone.">
        <div className="flex gap-2">
          <Input
            id="reminder-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="num w-36"
          />
          <Button
            variant="secondary"
            disabled={pending || time === reminderTime}
            onClick={() =>
              startTransition(async () => {
                const res = await setReminderTimeAction(time);
                if (!res.ok) return setError(res.error);
                toast("Reminder time saved");
                router.refresh();
              })
            }
          >
            Save time
          </Button>
        </div>
      </Field>
      {!supported ? (
        <p className="text-warning text-sm">
          This browser can&apos;t receive push notifications. On iPhone, add Ledger to your Home
          Screen and open it from there.
        </p>
      ) : subscribedHere ? (
        <Button variant="danger" disabled={pending} onClick={disable}>
          Turn off on this device
        </Button>
      ) : (
        <Button disabled={pending} onClick={enable}>
          Turn on for this device
        </Button>
      )}
      {devices.length > 0 && (
        <p className="text-muted text-xs">
          On for: {devices.map((d) => d.deviceName || "a device").join(", ")}
          {reminderTime ? ` · daily at ${reminderTime}` : ""}
        </p>
      )}
      <FormError message={error} />
    </Card>
  );
}
