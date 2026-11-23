"use client";

import { useEffect } from "react";
import { authPost } from "@/lib/auth-client";

const BLUR_AFTER_MS = 2 * 60_000;

export async function lockNow(unlockPath: string) {
  await authPost("logout");
  window.location.replace(`/${unlockPath}`);
}

/**
 * Inactivity guard: blurs amounts after two idle minutes and locks the app when the idle
 * timeout is reached (the server enforces the same timeout independently).
 */
export function AutoLock({ idleMinutes, unlockPath }: { idleMinutes: number; unlockPath: string }) {
  useEffect(() => {
    let last = Date.now();
    const root = document.documentElement;
    const lockAfterMs = idleMinutes * 60_000;

    const check = () => {
      const idle = Date.now() - last;
      if (idle >= lockAfterMs) void lockNow(unlockPath);
      else root.toggleAttribute("data-idle", idle >= BLUR_AFTER_MS);
    };
    const active = () => {
      last = Date.now();
      root.removeAttribute("data-idle");
    };
    const onVisible = () => document.visibilityState === "visible" && check();

    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, active, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(check, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, active));
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
      root.removeAttribute("data-idle");
    };
  }, [idleMinutes, unlockPath]);

  return null;
}
