"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

import { sendLeadEmailAction } from "@/app/(app)/leads/[id]/actions";
import type { OutreachDraft } from "@/lib/email/outreach";

/**
 * Emails sent straight from the call panel wait here for a few seconds
 * before they go, with an Undo, instead of a review step. It lives in the
 * app layout, so "Save & next" can move on while the email is still
 * counting down. Closing the tab during the countdown asks first, because
 * the email would not be sent.
 */

export interface QueuedEmail {
  leadId: string;
  leadName: string;
  to: string[];
  draft: OutreachDraft;
}

type Job = QueuedEmail & {
  requestId: string;
  sendAt: number;
  state: { kind: "waiting" } | { kind: "sending" } | { kind: "sent"; delivered: boolean } | { kind: "failed"; message: string } | { kind: "cancelled" };
};

export const SEND_DELAY_MS = 10_000;
/** Fired by the undo bar when a call is taken back; a queued email for that lead is cancelled with it. */
export const CALL_UNDONE_EVENT = "lead:call-undone";

const OutboxContext = createContext<(email: QueuedEmail) => void>(() => {});

/** Queue an email to send after a short countdown with Undo. */
export const useQueueEmail = () => useContext(OutboxContext);

export function OutboxProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const pathname = usePathname();
  const started = useRef(new Set<string>());

  const update = useCallback((requestId: string, state: Job["state"]) => {
    setJobs((js) => js.map((j) => (j.requestId === requestId ? { ...j, state } : j)));
  }, []);
  const remove = useCallback((requestId: string) => setJobs((js) => js.filter((j) => j.requestId !== requestId)), []);

  const queue = useCallback((email: QueuedEmail) => {
    const t = Date.now();
    setNow(t);
    setJobs((js) => [...js, { ...email, requestId: crypto.randomUUID(), sendAt: t + SEND_DELAY_MS, state: { kind: "waiting" } }]);
  }, []);

  const send = useCallback(
    (job: Job) => {
      if (started.current.has(job.requestId)) return;
      started.current.add(job.requestId);
      update(job.requestId, { kind: "sending" });
      sendLeadEmailAction({ leadId: job.leadId, requestId: job.requestId, to: job.to, ...job.draft })
        .then((result) => {
          if (result.ok) {
            update(job.requestId, { kind: "sent", delivered: result.delivered });
            setTimeout(() => remove(job.requestId), 5_000);
          } else update(job.requestId, { kind: "failed", message: result.message });
        })
        .catch(() => update(job.requestId, { kind: "failed", message: "The email couldn't be sent. Open the lead and try again." }));
    },
    [update, remove],
  );

  const waiting = jobs.filter((j) => j.state.kind === "waiting");

  // One ticking clock for the countdowns; each job is sent when its time comes.
  useEffect(() => {
    if (waiting.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [waiting.length]);
  useEffect(() => {
    for (const j of waiting) if (j.sendAt <= now) send(j);
  }, [now, waiting, send]);

  // Leaving the app during a countdown would drop the email.
  useEffect(() => {
    if (waiting.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [waiting.length]);

  // Undoing the call also takes back the email it queued.
  useEffect(() => {
    const onUndone = (e: Event) => {
      const leadId = (e as CustomEvent<{ leadId: string }>).detail?.leadId;
      setJobs((js) => js.map((j) => (j.leadId === leadId && j.state.kind === "waiting" ? { ...j, state: { kind: "cancelled" } } : j)));
      setTimeout(() => setJobs((js) => js.filter((j) => j.leadId !== leadId || j.state.kind !== "cancelled")), 5_000);
    };
    window.addEventListener(CALL_UNDONE_EVENT, onUndone);
    return () => window.removeEventListener(CALL_UNDONE_EVENT, onUndone);
  }, []);

  function cancel(requestId: string) {
    setJobs((js) => js.map((j) => (j.requestId === requestId && j.state.kind === "waiting" ? { ...j, state: { kind: "cancelled" } } : j)));
    setTimeout(() => remove(requestId), 5_000);
  }

  return (
    <OutboxContext.Provider value={queue}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+var(--call-bar-h,0px))] z-50 flex flex-col items-center gap-2 px-4 lg:bottom-20"
        aria-live="polite"
        role="status"
      >
        {jobs.map((j) => {
          const recipients = j.to.length === 1 ? j.to[0] : `${j.to.length} addresses`;
          const seconds = Math.max(0, Math.ceil((j.sendAt - now) / 1000));
          return (
            <div
              key={j.requestId}
              className="pointer-events-auto flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-indigo-950 px-4 py-3 text-sm text-white shadow-lg"
              data-testid="outbox-bar"
            >
              <span className="min-w-0 flex-1">
                {j.state.kind === "waiting" && (
                  <>
                    Emailing <strong>{j.leadName}</strong> ({recipients}) in <span className="tabular-nums">{seconds}s</span>
                  </>
                )}
                {j.state.kind === "sending" && <>Sending email to {j.leadName}…</>}
                {j.state.kind === "sent" &&
                  (j.state.delivered ? (
                    <>✓ Email sent to {j.leadName} ({recipients})</>
                  ) : (
                    <>✓ Email recorded for {j.leadName} (development mode: not actually sent)</>
                  ))}
                {j.state.kind === "failed" && <span className="text-amber-200">Email to {j.leadName} not sent: {j.state.message}</span>}
                {j.state.kind === "cancelled" && <>Email to {j.leadName} cancelled.</>}
              </span>
              {j.state.kind === "waiting" && (
                <>
                  <button
                    type="button"
                    onClick={() => cancel(j.requestId)}
                    className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-indigo-950 hover:bg-indigo-50"
                  >
                    Undo
                  </button>
                  <button type="button" onClick={() => send(j)} className="font-medium text-indigo-200 underline hover:text-white">
                    Send now
                  </button>
                </>
              )}
              {j.state.kind === "failed" && pathname !== `/leads/${j.leadId}` && (
                <Link href={`/leads/${j.leadId}`} className="font-medium text-indigo-200 underline hover:text-white">
                  Open lead
                </Link>
              )}
              {j.state.kind !== "waiting" && j.state.kind !== "sending" && (
                <button type="button" onClick={() => remove(j.requestId)} aria-label="Dismiss" className="rounded px-1.5 text-indigo-200 hover:text-white">
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
    </OutboxContext.Provider>
  );
}
