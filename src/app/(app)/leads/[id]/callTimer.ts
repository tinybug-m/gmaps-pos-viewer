"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * One running call timer per browser tab, kept in sessionStorage so a reload
 * mid-call keeps counting. It starts when the caller taps the number (or
 * presses T) and its length is saved with the outcome.
 */

const KEY = "callTimer";
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Longer than this and the timer was almost certainly left running, so its length isn't saved. */
export const MAX_TIMED_CALL_SEC = 2 * 60 * 60;

export function startCallTimer(leadId: string) {
  sessionStorage.setItem(KEY, JSON.stringify({ leadId, startedAt: Date.now() }));
  emit();
}

export function clearCallTimer() {
  sessionStorage.removeItem(KEY);
  emit();
}

/** When this lead's call timer started, or null if it isn't running. */
export function useCallTimer(leadId: string): number | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem(KEY),
    () => null,
  );
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as { leadId?: unknown; startedAt?: unknown };
    return t.leadId === leadId && typeof t.startedAt === "number" ? t.startedAt : null;
  } catch {
    return null;
  }
}

/** Whole seconds since `startedAt`, ticking once a second while it's set. */
export function useElapsed(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** The call's length to save, or undefined when no timer ran or it was left running. */
export function timedSeconds(startedAt: number | null): number | undefined {
  if (startedAt === null) return undefined;
  const sec = Math.floor((Date.now() - startedAt) / 1000);
  return sec >= 0 && sec <= MAX_TIMED_CALL_SEC ? sec : undefined;
}

export function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, "0");
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
