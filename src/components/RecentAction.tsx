"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useState, useTransition } from "react";

import { undoCallAction, undoSkipAction } from "@/app/(app)/leads/[id]/actions";

import { CALL_UNDONE_EVENT } from "./Outbox";

/**
 * The undo bar. Whatever was just recorded (a call or a skip) is announced
 * here, with an Undo button and Ctrl/⌘+Z. It lives in the app layout, so it
 * stays on screen after "Save & next" has already moved to the next lead,
 * and undoing takes you back to the lead it was on.
 */

export interface RecentEntry {
  kind: "call" | "skip";
  id: string;
  leadId: string;
  leadName: string;
  /** What was recorded, e.g. "No answer" or "Skipped: Closed right now". */
  label: string;
}

type Phase = { state: "shown" } | { state: "undoing" } | { state: "undone" } | { state: "error"; message: string };

const VISIBLE_MS = 12_000;

const RecentActionContext = createContext<(entry: RecentEntry) => void>(() => {});

/** Announce something the user just recorded, so they can take it back. */
export const useAnnounce = () => useContext(RecentActionContext);

export function RecentActionProvider({ children }: { children: React.ReactNode }) {
  const [entry, setEntry] = useState<RecentEntry | null>(null);
  const [phase, setPhase] = useState<Phase>({ state: "shown" });
  const [paused, setPaused] = useState(false);
  const [, startTransition] = useTransition();
  const router = useRouter();
  const pathname = usePathname();

  const announce = useCallback((next: RecentEntry) => {
    setEntry(next);
    setPhase({ state: "shown" });
  }, []);

  const dismiss = useCallback(() => setEntry(null), []);

  function undo() {
    if (!entry || phase.state !== "shown") return;
    const current = entry;
    setPhase({ state: "undoing" });
    startTransition(async () => {
      const result = current.kind === "call" ? await undoCallAction({ callId: current.id }) : await undoSkipAction({ skipId: current.id });
      if (!result.ok) {
        setPhase({ state: "error", message: result.message });
        return;
      }
      setPhase({ state: "undone" });
      if (current.kind === "call") window.dispatchEvent(new CustomEvent(CALL_UNDONE_EVENT, { detail: { leadId: current.leadId } }));
      // Back to the lead it was on, so the right outcome can be logged straight away.
      if (pathname !== `/leads/${current.leadId}`) router.push(`/leads/${current.leadId}`);
    });
  }
  const onUndoShortcut = useEffectEvent(() => undo());

  // Hide after a while, unless the pointer or focus is on the bar. Undo stays available in the call panel and history.
  useEffect(() => {
    if (!entry || paused || phase.state === "undoing") return;
    const timer = setTimeout(dismiss, phase.state === "shown" ? VISIBLE_MS : 6_000);
    return () => clearTimeout(timer);
  }, [entry, paused, phase, dismiss]);

  useEffect(() => {
    if (!entry) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        onUndoShortcut();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [entry]);

  const elsewhere = entry && pathname !== `/leads/${entry.leadId}`;

  return (
    <RecentActionContext.Provider value={announce}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--call-bar-h,0px))] z-50 transition-[bottom] lg:bottom-4 flex justify-center px-4" aria-live="polite" role="status">
        {entry && (
          <div
            className="pointer-events-auto flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            data-testid="undo-bar"
          >
            <span className="min-w-0 flex-1">
              {phase.state === "undone" ? (
                <>
                  Undone: <strong>{entry.label}</strong> on {entry.leadName} was taken back.
                </>
              ) : phase.state === "error" ? (
                <span className="text-amber-200">{phase.message}</span>
              ) : (
                <>
                  <span aria-hidden>✓ </span>
                  {entry.kind === "call" ? "Saved" : "Recorded"} <strong>{entry.label}</strong>
                  <span className="text-slate-300"> · {entry.leadName}</span>
                </>
              )}
            </span>
            {(phase.state === "shown" || phase.state === "undoing") && (
              <button
                type="button"
                onClick={undo}
                disabled={phase.state === "undoing"}
                className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70"
              >
                {phase.state === "undoing" ? "Undoing…" : "Undo"}
                <kbd className="ml-2 hidden text-xs font-normal text-slate-500 sm:inline">Ctrl+Z</kbd>
              </button>
            )}
            {elsewhere && phase.state !== "undone" && (
              <Link href={`/leads/${entry.leadId}`} className="font-medium text-slate-200 underline hover:text-white">
                Open lead
              </Link>
            )}
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss"
              className="rounded px-1.5 text-slate-300 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
            >
              ×
            </button>
          </div>
        )}
      </div>
    </RecentActionContext.Provider>
  );
}
