"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import FormMessage from "@/components/ui/FormMessage";
import { buttonPrimary, input, label } from "@/components/ui/styles";
import { OUTCOME_GROUPS, OUTCOME_LABEL, PIPELINE_LABEL, type CallOutcome, type PipelineStatus } from "@/lib/workflow";

import { correctCallAction, undoCallAction, undoSkipAction } from "./actions";

const link = "text-xs font-medium text-slate-600 underline hover:text-slate-900 disabled:opacity-60";

/** Undo on a history entry: the same action as the undo bar, for when the bar has gone. */
export function UndoEntryButton({ kind, id }: { kind: "call" | "skip"; id: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className={link}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = kind === "call" ? await undoCallAction({ callId: id }) : await undoSkipAction({ skipId: id });
            if (!result.ok) setError(result.message);
          })
        }
      >
        {pending ? "Undoing…" : "Undo"}
      </button>
      {error && <span className="block text-xs text-red-700">{error}</span>}
    </>
  );
}

const REASONS = ["Tapped the wrong outcome", "Misheard or misread the call", "Spoke to them again later"];

/**
 * Fix the recorded outcome of an earlier call. The original stays in the
 * history (shown as "corrected from"), and the lead's status is left as it
 * is: changing it is a separate, deliberate step.
 */
export function CorrectCallForm({ callId, outcome, status }: { callId: string; outcome: CallOutcome; status: PipelineStatus }) {
  const router = useRouter();
  const selectId = useId();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState<CallOutcome | "">("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button type="button" className={link} onClick={() => setOpen(true)}>
        Correct outcome
      </button>
    );
  }

  return (
    <form
      className="mt-2 flex w-full flex-col gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!next || pending) return;
        startTransition(async () => {
          setError(null);
          const result = await correctCallAction({ callId, outcome: next, reason: reason.trim() || undefined });
          if (!result.ok) {
            setError(result.message);
            if (result.code === "conflict") router.refresh();
            return;
          }
          setOpen(false);
        });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={selectId} className={label}>
          It was actually…
        </label>
        <select id={selectId} className={input} value={next} onChange={(e) => setNext(e.target.value as CallOutcome)} autoFocus>
          <option value="">Choose the right outcome</option>
          {OUTCOME_GROUPS.map((g) => (
            <optgroup key={g.key} label={g.label}>
              {g.outcomes
                .filter((o) => o !== outcome)
                .map((o) => (
                  <option key={o} value={o}>
                    {OUTCOME_LABEL[o]}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={reasonId} className={label}>
          Why <span className="font-normal text-slate-500">(optional)</span>
        </label>
        <input id={reasonId} className={input} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} list={`${reasonId}-list`} />
        <datalist id={`${reasonId}-list`}>
          {REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </div>
      <p className="text-xs text-slate-600">
        The lead stays {PIPELINE_LABEL[status].toLowerCase()}. If that&apos;s wrong too, change the status separately.
      </p>
      <FormMessage error={error} />
      <div className="flex gap-2">
        <button type="submit" className={buttonPrimary} disabled={!next || pending}>
          {pending ? "Saving…" : "Save correction"}
        </button>
        <button type="button" className="px-2 text-sm font-medium text-slate-600 hover:text-slate-900" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
